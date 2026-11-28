const Kbr3dPreview = (() => {
    const SCALE = 16; // 1 block = 16 Blockbench units
    const projectStates = new Map();
    let rootGroup = null;

    function getProjectId(project) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        return p ? (p.uuid || '__default__') : '__none__';
    }

    function ensureRoot() {
        if (typeof THREE === 'undefined' || typeof Canvas === 'undefined' || !Canvas?.scene) return null;
        if (!rootGroup) {
            rootGroup = new THREE.Group();
            rootGroup.name = 'particlecue_kbr3d_space';
            rootGroup.no_export = true;
        }
        if (typeof Animator !== 'undefined' && Animator.open) {
            if (!rootGroup.parent) Canvas.scene.add(rootGroup);
        } else if (rootGroup.parent) {
            rootGroup.parent.remove(rootGroup);
        }
        return rootGroup;
    }

    function getProjectState(project, create = true) {
        const id = getProjectId(project);
        if (projectStates.has(id)) return projectStates.get(id);
        if (!create) return null;
        const st = {
            projectId: id,
            assets: new Map(),    // assetKey -> { meta, hash, modelVisuals: Map<ref, { geometry, texture, descriptor, isHardcodePlaceholder }> }
            instances: new Map()  // instanceKey -> { group, assetKey, lastTime, particleCount }
        };
        projectStates.set(id, st);
        return st;
    }

    function createTexture(srcUrl) {
        if (!srcUrl || typeof THREE === 'undefined') return null;
        const img = new Image();
        const tex = new THREE.Texture(img);
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
        img.onload = () => {
            tex.needsUpdate = true;
        };
        img.src = srcUrl;
        return tex;
    }

    function buildHardcodePlaceholderGeometry() {
        // Distinct faceted crystal wireframe+solid indicator for runtime-registered hardcode models
        return new THREE.IcosahedronGeometry(0.42, 0);
    }

    function buildFallbackCubeGeometry() {
        return new THREE.BoxGeometry(0.5, 0.5, 0.5);
    }

    function disposeAssetRecord(state, assetKey) {
        for (const [instKey, inst] of Array.from(state.instances.entries())) {
            if (inst.assetKey === assetKey) {
                disposeInstance(inst);
                state.instances.delete(instKey);
            }
        }
        const rec = state.assets.get(assetKey);
        if (!rec) return;
        for (const vis of rec.modelVisuals.values()) {
            try { if (vis.geometry) vis.geometry.dispose(); } catch (_err) {}
            try { if (vis.texture) vis.texture.dispose(); } catch (_err) {}
        }
        rec.modelVisuals.clear();
        state.assets.delete(assetKey);
    }

    function serializeEmbeddedModelsForHash(embeddedModels) {
        if (!embeddedModels || typeof embeddedModels !== 'object') return '';
        const keys = Object.keys(embeddedModels).sort();
        const out = [];
        for (const k of keys) {
            const entry = embeddedModels[k];
            const desc = entry?.descriptor || null;
            out.push([
                k,
                desc ? {
                    variant: desc.variant || '',
                    model_id: desc.model_id || '',
                    texture: desc.texture || '',
                    material: desc.material || '',
                    double_sided: Boolean(desc.double_sided)
                } : null,
                entry?.geometryJson || null
            ]);
        }
        return JSON.stringify(out);
    }

    function serializeEmbeddedTexturesForHash(embeddedTextures) {
        if (!embeddedTextures || typeof embeddedTextures !== 'object') return '';
        const keys = Object.keys(embeddedTextures).sort();
        return JSON.stringify(keys.map(k => [k, String(embeddedTextures[k] || '').length, String(embeddedTextures[k] || '').slice(0, 64)]));
    }

    function disposeInstance(inst) {
        if (!inst) return;
        if (inst.group) {
            inst.group.traverse(obj => {
                if (obj.material) {
                    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                    mats.forEach(m => { try { m.dispose(); } catch (_err) {} });
                }
            });
            if (inst.group.parent) inst.group.parent.remove(inst.group);
        }
    }

    function registerOrUpdateAsset(project, assetKey, rawText, assetInfo = {}) {
        const meta = KbrModelSchema.inspect(rawText, assetInfo.filePath || assetKey, assetInfo.extraRoots || []);
        if (!meta) return null;

        const state = getProjectState(project, true);
        const embeddedModels = assetInfo.embeddedModels || {};
        const embeddedTextures = assetInfo.embeddedTextures || {};
        const hash = Platform.sha256(
            meta.rawText
            + '|' + serializeEmbeddedModelsForHash(embeddedModels)
            + '|' + serializeEmbeddedTexturesForHash(embeddedTextures)
            + '|' + (assetInfo.textureDataUrl || '')
        );
        const existing = state.assets.get(assetKey);
        if (existing && existing.hash === hash && existing.filePath === (assetInfo.filePath || existing.filePath || '')) {
            return existing;
        }
        if (existing) disposeAssetRecord(state, assetKey);

        const modelVisuals = new Map();
        for (const dEntry of meta.descriptors) {
            let desc = dEntry.descriptor;
            let geomJson = null;

            // Embedded KBR descriptor takes precedence over stale disk descriptor on live edits
            const emb = embeddedModels[dEntry.ref];
            if (emb?.descriptor) {
                desc = KbrModelSchema.parseDescriptor(emb.descriptor);
            }
            if (emb?.geometryJson) {
                geomJson = KbrModelSchema.safeParseJson(emb.geometryJson);
            } else if (dEntry.geometryPath && Platform.fileExists(dEntry.geometryPath)) {
                geomJson = KbrModelSchema.safeParseJson(Platform.readTextFile(dEntry.geometryPath));
            }

            let geometry = null;
            let isHardcodePlaceholder = false;
            let isFormatMismatch = false;
            let mismatchReason = '';
            const activeVariant = desc?.variant || 'geckolib';

            if (activeVariant === 'hardcode') {
                geometry = buildHardcodePlaceholderGeometry();
                isHardcodePlaceholder = true;
            } else {
                const validation = typeof KbrModelSchema.validateModelJsonForVariant === 'function'
                    ? KbrModelSchema.validateModelJsonForVariant(geomJson, activeVariant)
                    : {ok: Boolean(geomJson), reason: geomJson ? '' : 'Missing model geometry JSON.'};
                if (!validation.ok) {
                    isFormatMismatch = true;
                    mismatchReason = validation.reason;
                } else if (geomJson) {
                    geometry = KbrModelSchema.buildGeometryFromModelJson(geomJson, activeVariant);
                    if (!geometry) {
                        isFormatMismatch = true;
                        mismatchReason = `Unable to build mesh for variant "${activeVariant}" from model JSON.`;
                    }
                }
            }
            if (!geometry) {
                geometry = buildFallbackCubeGeometry();
            }

            const texSrc = embeddedTextures[desc?.texture || dEntry.ref]
                || assetInfo.textureDataUrl
                || (dEntry.texturePath ? Platform.toFileUrl(dEntry.texturePath) : '');
            const texture = texSrc ? createTexture(texSrc) : null;

            modelVisuals.set(dEntry.ref, {
                ref: dEntry.ref,
                descriptor: desc || {variant: 'geometry', model_id: dEntry.ref, texture: '', material: 'solid', double_sided: false},
                geometry,
                texture,
                isHardcodePlaceholder,
                isFormatMismatch,
                mismatchReason
            });
        }

        if (!modelVisuals.size) {
            modelVisuals.set('__fallback__', {
                ref: '__fallback__',
                descriptor: {variant: 'geometry', model_id: '__fallback__', texture: '', material: 'solid', double_sided: false},
                geometry: buildFallbackCubeGeometry(),
                texture: assetInfo.textureDataUrl ? createTexture(assetInfo.textureDataUrl) : null,
                isHardcodePlaceholder: false,
                isFormatMismatch: false,
                mismatchReason: ''
            });
        }

        const record = {
            assetKey,
            filePath: assetInfo.filePath || '',
            meta,
            hash,
            modelVisuals
        };
        state.assets.set(assetKey, record);
        return record;
    }

    function hashSeed(seed) {
        let x = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
        x ^= x >>> 13;
        x = Math.imul(x, 0xc2b2ae35) >>> 0;
        return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
    }

    function evalSimpleMolang(expr, ctx, fallback = 0) {
        if (typeof expr === 'number') return Number.isFinite(expr) ? expr : fallback;
        if (typeof expr !== 'string') return fallback;
        const s = expr.trim();
        if (!s) return fallback;
        const num = Number(s);
        if (Number.isFinite(num)) return num;
        if (typeof Animator !== 'undefined' && Animator.MolangParser?.parse) {
            try {
                const v = Number(Animator.MolangParser.parse(s, ctx));
                if (Number.isFinite(v)) return v;
            } catch (_err) {}
        }
        return fallback;
    }

    function createMaterialForDescriptor(desc, texture, tintRgb, alpha, isHardcode) {
        const matType = desc?.material || 'solid';
        const doubleSided = Boolean(desc?.double_sided);
        const isTranslucent = matType === 'translucent';
        const isCutout = matType === 'cutout' || matType === 'cutout_mipped';
        const color = new THREE.Color(tintRgb[0], tintRgb[1], tintRgb[2]);

        const mat = new THREE.MeshStandardMaterial({
            color,
            map: texture || null,
            roughness: isHardcode ? 0.35 : 0.65,
            metalness: isHardcode ? 0.25 : 0.05,
            wireframe: false,
            transparent: isTranslucent || alpha < 0.99,
            opacity: Math.max(0.05, Math.min(1, alpha)),
            alphaTest: isCutout ? 0.5 : 0,
            depthWrite: !isTranslucent,
            side: doubleSided ? THREE.DoubleSide : THREE.FrontSide
        });
        return mat;
    }

    function selectFrameModelRef(appearance, ageSec, lifeSec, rand4) {
        const anim = appearance?.model_animation;
        const frames = Array.isArray(anim?.type_frames) ? anim.type_frames : [];
        if (!frames.length) return appearance?.model || '__fallback__';

        const frameCount = frames.length;
        let idx = 0;
        if (anim.stretch_to_lifetime) {
            const prog = Math.max(0, Math.min(0.999999, ageSec / Math.max(1e-4, lifeSec)));
            idx = Math.floor(prog * frameCount);
        } else {
            const fps = Math.max(0.01, Number(anim.frames_per_second) || 1);
            idx = Math.floor(Math.max(0, ageSec) * fps);
        }
        if (anim.loop) idx = ((idx % frameCount) + frameCount) % frameCount;
        else idx = Math.min(idx, frameCount - 1);

        const frameEntry = frames[idx];
        if (typeof frameEntry === 'string') return frameEntry;
        if (Array.isArray(frameEntry) && frameEntry.length) {
            const pick = frameEntry[Math.min(frameEntry.length - 1, Math.floor(rand4 * frameEntry.length))];
            return typeof pick === 'string' ? pick : (pick?.model_type || pick?.model || pick?.model_id || appearance.model || '__fallback__');
        }
        if (frameEntry && typeof frameEntry === 'object') {
            return frameEntry.model_type || frameEntry.model || frameEntry.model_id || appearance.model || '__fallback__';
        }
        return appearance?.model || '__fallback__';
    }

    function renderInstanceAtTime(project, instanceKey, assetKey, diffSec, locatorPose, _script) {
        const root = ensureRoot();
        const state = getProjectState(project, false);
        if (!root || !state) return 0;

        const prev = state.instances.get(instanceKey);
        if (prev) {
            disposeInstance(prev);
            state.instances.delete(instanceKey);
        }
        if (diffSec < 0) return 0;

        const record = state.assets.get(assetKey);
        if (!record) return 0;

        const comps = record.meta.json?.particle_effect?.components || {};
        const appearance = record.meta.appearance || {};
        const localSpaceComp = comps['minecraft:emitter_local_space'] || {};
        const localPos = Boolean(localSpaceComp.position);
        const localRot = Boolean(localSpaceComp.rotation);

        const rateSteady = comps['minecraft:emitter_rate_steady'];
        const rateInstant = comps['minecraft:emitter_rate_instant'];
        const lifeLoop = comps['minecraft:emitter_lifetime_looping'];
        const lifeOnce = comps['minecraft:emitter_lifetime_once'];
        const activeTime = Number(lifeLoop?.active_time ?? lifeOnce?.active_time ?? 2.0) || 2.0;
        const isLoop = Boolean(lifeLoop);
        const simTime = isLoop && activeTime > 0 ? (diffSec % activeTime) : Math.min(diffSec, activeTime + 2.0);

        const maxLife = Math.max(0.05, Number(comps['minecraft:particle_lifetime_expression']?.max_lifetime) || 1.2);
        const initSpeed = Number(comps['minecraft:particle_initial_speed'] ?? 2.0);
        const dyn = comps['minecraft:particle_motion_dynamic'] || {};
        const accel = Array.isArray(dyn.linear_acceleration) ? dyn.linear_acceleration.map(v => Number(v) || 0) : [0, 0, 0];
        const drag = Math.max(0, Number(dyn.linear_drag_coefficient) || 0);
        const rotAccel = Number(dyn.rotation_acceleration) || 0;
        const spinComp = comps['minecraft:particle_initial_spin'] || {};
        const initSpin = Number(spinComp.rotation) || 0;
        const spinRate = Number(spinComp.rotation_rate) || 0;
        const collision = comps['minecraft:particle_motion_collision'] || {};
        const collisionEnabled = Boolean(collision.enabled);
        const restitution = Number(collision.coefficient_of_restitution ?? 0.4);

        const sphere = comps['minecraft:emitter_shape_sphere'];
        const box = comps['minecraft:emitter_shape_box'];
        const radius = Number(sphere?.radius ?? 0.25);

        const tintRaw = comps['minecraft:particle_appearance_tinting']?.color;
        let tintRgb = [1, 1, 1];
        let tintAlpha = 1;
        if (Array.isArray(tintRaw) && tintRaw.length >= 3) {
            tintRgb = [Number(tintRaw[0]) || 1, Number(tintRaw[1]) || 1, Number(tintRaw[2]) || 1];
            tintAlpha = tintRaw.length >= 4 ? Number(tintRaw[3]) : 1;
        }

        const spawnTimes = [];
        if (rateInstant) {
            const cnt = Math.min(64, Math.max(1, Math.round(Number(rateInstant.num_particles) || 8)));
            for (let i = 0; i < cnt; i++) spawnTimes.push(0);
        } else {
            const rate = Math.max(1, Math.min(48, Number(rateSteady?.spawn_rate) || 12));
            const maxP = Math.min(64, Math.max(1, Number(rateSteady?.max_particles) || 48));
            const count = Math.min(maxP, Math.floor(Math.min(simTime, activeTime) * rate) + 1);
            for (let i = 0; i < count; i++) {
                const st = i / rate;
                if (simTime - st >= 0 && simTime - st <= maxLife) {
                    spawnTimes.push(st);
                }
            }
        }

        const group = new THREE.Group();
        group.name = `kbr3d_${instanceKey}`;
        group.scale.set(SCALE, SCALE, SCALE);
        if (locatorPose?.position) {
            group.position.copy(locatorPose.position);
        }
        if ((localPos && localRot) && locatorPose?.quaternion) {
            group.quaternion.copy(locatorPose.quaternion);
        }

        let liveCount = 0;
        const firstVisual = record.modelVisuals.values().next().value;

        for (let i = 0; i < spawnTimes.length; i++) {
            const age = simTime - spawnTimes[i];
            if (age < 0 || age > maxLife) continue;

            const r1 = hashSeed(i * 7919 + 11);
            const r2 = hashSeed(i * 7919 + 29);
            const r3 = hashSeed(i * 7919 + 53);
            const r4 = hashSeed(i * 7919 + 97);

            const theta = r1 * Math.PI * 2;
            const phi = Math.acos(2 * r2 - 1);
            const dirX = Math.sin(phi) * Math.cos(theta);
            const dirY = Math.cos(phi);
            const dirZ = Math.sin(phi) * Math.sin(theta);

            let ox = 0, oy = 0, oz = 0;
            if (box && Array.isArray(box.half_dimensions)) {
                ox = (r1 * 2 - 1) * (Number(box.half_dimensions[0]) || 0.5);
                oy = (r2 * 2 - 1) * (Number(box.half_dimensions[1]) || 0.5);
                oz = (r3 * 2 - 1) * (Number(box.half_dimensions[2]) || 0.5);
            } else {
                ox = dirX * radius * r3;
                oy = dirY * radius * r3;
                oz = dirZ * radius * r3;
            }

            const damp = drag > 0 ? (1 - Math.exp(-drag * age)) / Math.max(drag, 1e-4) : age;
            let px = ox + dirX * initSpeed * damp + 0.5 * accel[0] * age * age;
            let py = oy + dirY * initSpeed * damp + 0.5 * accel[1] * age * age;
            let pz = oz + dirZ * initSpeed * damp + 0.5 * accel[2] * age * age;
            if (collisionEnabled && py < 0) {
                py = Math.abs(py) * restitution;
            }

            const molangCtx = {
                'variable.particle_age': age,
                'variable.particle_lifetime': maxLife,
                'variable.particle_random_1': r1,
                'variable.particle_random_2': r2,
                'variable.particle_random_3': r3,
                'variable.particle_random_4': r4
            };
            const rawSize = Array.isArray(appearance.size) ? appearance.size : [0.5, 0.5, 0.5];
            const sx = Math.max(0.05, evalSimpleMolang(rawSize[0], molangCtx, 0.5));
            const sy = Math.max(0.05, evalSimpleMolang(rawSize[1] ?? rawSize[0], molangCtx, sx));
            const sz = Math.max(0.05, evalSimpleMolang(rawSize[2] ?? sx, molangCtx, sx));

            const modelRef = selectFrameModelRef(appearance, age, maxLife, r4);
            const vis = record.modelVisuals.get(modelRef) || firstVisual;
            if (!vis) continue;

            const mat = createMaterialForDescriptor(vis.descriptor, vis.texture, tintRgb, tintAlpha, vis.isHardcodePlaceholder);
            const mesh = new THREE.Mesh(vis.geometry, mat);
            mesh.position.set(px, py, pz);
            mesh.scale.set(sx, sy, sz);

            const spinRad = (initSpin + spinRate * age + 0.5 * rotAccel * age * age) * (Math.PI / 180);
            mesh.rotation.set(
                spinRad * 0.45 + r1 * 1.2,
                spinRad * 0.85 + r2 * 2.4,
                spinRad * 0.35
            );
            group.add(mesh);
            liveCount++;
        }

        root.add(group);
        state.instances.set(instanceKey, {group, assetKey, lastTime: diffSec, particleCount: liveCount});
        return liveCount;
    }

    function reconcileAnimationInstances(project, animUuid, touchedKeys) {
        const state = getProjectState(project, false);
        if (!state) return;
        const prefix = `${animUuid}::`;
        for (const [k, inst] of state.instances.entries()) {
            if (k.startsWith(prefix) && !touchedKeys.has(k)) {
                disposeInstance(inst);
                state.instances.delete(k);
            }
        }
    }

    function detachProjectVisuals(project) {
        const state = getProjectState(project, false);
        if (!state) return;
        for (const inst of state.instances.values()) {
            if (inst.group?.parent) inst.group.parent.remove(inst.group);
        }
    }

    function disposeProjectState(project) {
        const id = getProjectId(project);
        const state = projectStates.get(id);
        if (!state) return;
        for (const inst of state.instances.values()) disposeInstance(inst);
        state.instances.clear();
        for (const assetKey of Array.from(state.assets.keys())) {
            disposeAssetRecord(state, assetKey);
        }
        projectStates.delete(id);
    }

    function disposeAll() {
        for (const id of Array.from(projectStates.keys())) {
            disposeProjectState({uuid: id});
        }
        if (rootGroup) {
            if (rootGroup.parent) rootGroup.parent.remove(rootGroup);
            rootGroup = null;
        }
        if (typeof Canvas !== 'undefined' && Array.isArray(Canvas?.scene?.children)) {
            for (const child of Canvas.scene.children.slice()) {
                if (child && child.name === 'particlecue_kbr3d_space') {
                    Canvas.scene.remove(child);
                }
            }
        }
    }

    function getDiagnostics(project) {
        const state = getProjectState(project, false);
        let liveParticles = 0;
        let instanceCount = 0;
        let mismatchCount = 0;
        const assets = [];
        if (state) {
            instanceCount = state.instances.size;
            for (const inst of state.instances.values()) liveParticles += inst.particleCount || 0;
            for (const rec of state.assets.values()) {
                const variants = Array.from(rec.modelVisuals.values()).map(v => {
                    if (v.isFormatMismatch) mismatchCount++;
                    return {
                        ref: v.ref,
                        variant: v.descriptor.variant,
                        material: v.descriptor.material,
                        doubleSided: v.descriptor.double_sided,
                        hardcodePlaceholder: v.isHardcodePlaceholder,
                        isFormatMismatch: Boolean(v.isFormatMismatch),
                        mismatchReason: v.mismatchReason || '',
                        vertexCount: v.geometry?.attributes?.position?.count || 0
                    };
                });
                assets.push({
                    assetKey: rec.assetKey,
                    identifier: rec.meta.identifier,
                    modelCount: rec.modelVisuals.size,
                    variants
                });
            }
        }
        return {
            assetCount: assets.length,
            instanceCount,
            liveParticles,
            mismatchCount,
            totalTrackedProjects: projectStates.size,
            assets
        };
    }

    return {
        registerOrUpdateAsset,
        renderInstanceAtTime,
        reconcileAnimationInstances,
        detachProjectVisuals,
        disposeProjectState,
        disposeAll,
        getDiagnostics
    };
})();
