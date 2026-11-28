const EngineOverride = (() => {
    /**
     * Lossless importer/override editor for LumenFX assets exported from Unity Shuriken UPM
     * or Unreal Engine 5 Niagara exporter / offline compiler.
     *
     * Preserves all unknown fields, compiled VectorVM bytecode (`spawn_program` / `update_program`),
     * SPIR-V compute shaders (`gpu_program`), SimCache bindings (`sim_cache` / `.lfsc`), and `.lfvf` references.
     */
    function inspectExportedAsset(rawText, filePath) {
        const meta = LumenFxSchema.inspect(rawText, filePath);
        if (!meta) return null;
        const json = meta.json;
        const emitters = Array.isArray(json.emitters) ? json.emitters : [];
        const niagaraEmitters = Array.isArray(json.niagara?.emitters) ? json.niagara.emitters : [];

        const preservedCompiledBlobs = [];
        if (json.niagara) {
            if (json.niagara.system_spawn) preservedCompiledBlobs.push('niagara.system_spawn');
            if (json.niagara.system_update) preservedCompiledBlobs.push('niagara.system_update');
            niagaraEmitters.forEach((ne, i) => {
                if (ne.spawn_program) preservedCompiledBlobs.push(`niagara.emitters[${i}].spawn_program`);
                if (ne.update_program) preservedCompiledBlobs.push(`niagara.emitters[${i}].update_program`);
                if (ne.gpu_program) preservedCompiledBlobs.push(`niagara.emitters[${i}].gpu_program`);
                if (ne.sim_cache) preservedCompiledBlobs.push(`niagara.emitters[${i}].sim_cache (${ne.sim_cache})`);
            });
        }
        emitters.forEach((em, i) => {
            if (em.sim_cache) preservedCompiledBlobs.push(`emitters[${i}].sim_cache (${em.sim_cache})`);
            if (em.gpu_program) preservedCompiledBlobs.push(`emitters[${i}].gpu_program`);
            if (em.shape?.unity) preservedCompiledBlobs.push(`emitters[${i}].shape.unity`);
        });

        return {
            originKind: meta.originKind,
            emitterCount: emitters.length + niagaraEmitters.length,
            materialCount: meta.materialCount,
            preservedCompiledBlobs,
            dependencies: meta.dependencies,
            editableOverrides: extractEditableSummary(json)
        };
    }

    function extractEditableSummary(json) {
        const firstEm = Array.isArray(json.emitters) ? json.emitters[0] : null;
        const firstMatName = json.materials ? Object.keys(json.materials)[0] : '';
        const firstMat = firstMatName ? json.materials[firstMatName] : null;
        const scaleVal = firstEm && typeof firstEm.width === 'number' ? firstEm.width : 1.0;
        const rateVal = firstEm && typeof firstEm.rate === 'number' ? firstEm.rate : (json.niagara?.emitters?.[0]?.explicit_spawn_rate ?? 0);
        return {
            primaryEmitterName: firstEm?.name || json.niagara?.emitters?.[0]?.name || '',
            primaryMaterialName: firstMatName,
            width: scaleVal,
            rate: rateVal,
            localSpace: firstEm ? Boolean(firstEm.local_space) : Boolean(json.niagara?.emitters?.[0]?.local_space),
            blend: firstMat?.blend || 'alpha',
            emissiveScale: Number(firstMat?.emissive_scale ?? 1.0),
            bloomIntensity: Number(firstMat?.bloom_intensity ?? 0.0),
            offset: Array.isArray(firstEm?.shape?.unity?.position) ? firstEm.shape.unity.position.slice() : [0, 0, 0]
        };
    }

    function applyOverridesLossless(rawText, overrides = {}) {
        const parsed = LumenFxSchema.safeParseJson(rawText);
        if (!parsed || typeof parsed !== 'object') {
            throw new Error('Invalid LumenFX JSON document for override write-back');
        }
        // Deep clone preserves EVERY unknown field, compiled VectorVM bytecode, SPIR-V ref, and .lfsc reference untouched!
        const doc = JSON.parse(JSON.stringify(parsed));

        // 1. Scale / rate / local_space / offset overrides on emitters
        if (Array.isArray(doc.emitters) && doc.emitters.length) {
            const targetIdx = typeof overrides.emitterIndex === 'number' ? overrides.emitterIndex : 0;
            const em = doc.emitters[targetIdx] || doc.emitters[0];
            if (em) {
                if (typeof overrides.scaleMultiplier === 'number' && Number.isFinite(overrides.scaleMultiplier) && overrides.scaleMultiplier > 0) {
                    if (typeof em.width === 'number') em.width = Number((em.width * overrides.scaleMultiplier).toFixed(4));
                    else if (em.width && typeof em.width === 'object') {
                        if (typeof em.width.min === 'number') em.width.min = Number((em.width.min * overrides.scaleMultiplier).toFixed(4));
                        if (typeof em.width.max === 'number') em.width.max = Number((em.width.max * overrides.scaleMultiplier).toFixed(4));
                    }
                    if (typeof em.height === 'number') em.height = Number((em.height * overrides.scaleMultiplier).toFixed(4));
                    else if (em.height && typeof em.height === 'object') {
                        if (typeof em.height.min === 'number') em.height.min = Number((em.height.min * overrides.scaleMultiplier).toFixed(4));
                        if (typeof em.height.max === 'number') em.height.max = Number((em.height.max * overrides.scaleMultiplier).toFixed(4));
                    }
                }
                if (typeof overrides.rate === 'number' && Number.isFinite(overrides.rate) && overrides.rate >= 0) {
                    em.rate = overrides.rate;
                }
                if (typeof overrides.localSpace === 'boolean') {
                    em.local_space = overrides.localSpace;
                }
                if (Array.isArray(overrides.offset) && overrides.offset.length === 3) {
                    if (!em.shape) em.shape = {type: 'point'};
                    if (em.shape.unity) {
                        em.shape.unity.position = overrides.offset.map(Number);
                    } else {
                        em.shape.offset = overrides.offset.map(Number);
                    }
                }
                if (Array.isArray(overrides.colorTint) && overrides.colorTint.length === 4) {
                    em.start_color = overrides.colorTint.map(Number);
                }
            }
        }

        // 2. Niagara emitter-level safe parameter overrides (preserves spawn_program, update_program, gpu_program, sim_cache)
        if (doc.niagara && Array.isArray(doc.niagara.emitters) && doc.niagara.emitters.length) {
            const targetIdx = typeof overrides.emitterIndex === 'number' ? overrides.emitterIndex : 0;
            const ne = doc.niagara.emitters[targetIdx] || doc.niagara.emitters[0];
            if (ne) {
                if (typeof overrides.rate === 'number' && Number.isFinite(overrides.rate) && overrides.rate >= 0) {
                    ne.explicit_spawn_rate = overrides.rate;
                }
                if (typeof overrides.localSpace === 'boolean') {
                    ne.local_space = overrides.localSpace;
                }
            }
        }

        // 3. Material overrides (blend, emissive_scale, bloom_intensity, parameters)
        if (doc.materials && typeof doc.materials === 'object') {
            const matKey = overrides.materialName || Object.keys(doc.materials)[0];
            const mat = matKey && doc.materials[matKey];
            if (mat && typeof mat === 'object') {
                if (typeof overrides.blend === 'string' && overrides.blend) mat.blend = overrides.blend;
                if (typeof overrides.emissiveScale === 'number' && Number.isFinite(overrides.emissiveScale)) {
                    mat.emissive_scale = overrides.emissiveScale;
                }
                if (typeof overrides.bloomIntensity === 'number' && Number.isFinite(overrides.bloomIntensity)) {
                    mat.bloom_intensity = overrides.bloomIntensity;
                }
                if (Array.isArray(overrides.materialParameters) && overrides.materialParameters.length === 4) {
                    mat.parameters = overrides.materialParameters.map(Number);
                }
            }
        }

        return JSON.stringify(doc, null, 2);
    }

    return {
        inspectExportedAsset,
        applyOverridesLossless
    };
})();
