const ParticleCuePanel = (() => {
    let panel = null;
    let vm = null;
    const cleanups = [];

    // Persistent UI selection state across refreshes
    const uiState = {
        activeTab: 'effects', // 'effects' | 'emitters' | 'materials'
        selectedAssetId: '',
        selectedEmitterIdx: 0,
        selectedMaterialKey: '',
        openModules: {
            main: true,
            emission: true,
            shape: false,
            motion: false,
            curves: true,
            renderer: false,
            collision: false,
            matState: true,
            kilaComposer: true,
            attachments: false
        }
    };

    function formatBadge(fmt) {
        switch (fmt) {
            case 'lumenfx_json': return 'LumenFX';
            case 'photon_fx': return 'Photon';
            case 'kbr_3d_particle': return 'KBR 3D';
            case 'bedrock_snowstorm': return 'Snowstorm';
            default: return fmt || 'Particle';
        }
    }

    function formatIcon(fmt) {
        switch (fmt) {
            case 'lumenfx_json': return 'flare';
            case 'photon_fx': return 'blur_on';
            case 'kbr_3d_particle': return 'view_in_ar';
            case 'bedrock_snowstorm': return 'grain';
            default: return 'auto_awesome';
        }
    }

    function quatToEulerDeg(q) {
        if (!Array.isArray(q) || q.length < 4 || typeof THREE === 'undefined') return [0, 0, 0];
        const quat = new THREE.Quaternion(Number(q[0]) || 0, Number(q[1]) || 0, Number(q[2]) || 0, Number.isFinite(Number(q[3])) ? Number(q[3]) : 1).normalize();
        const e = new THREE.Euler().setFromQuaternion(quat, 'XYZ');
        const r2d = 180 / Math.PI;
        return [Number((e.x * r2d).toFixed(1)), Number((e.y * r2d).toFixed(1)), Number((e.z * r2d).toFixed(1))];
    }

    function eulerDegToQuat(deg) {
        if (typeof THREE === 'undefined') return [0, 0, 0, 1];
        const d2r = Math.PI / 180;
        const e = new THREE.Euler((Number(deg[0]) || 0) * d2r, (Number(deg[1]) || 0) * d2r, (Number(deg[2]) || 0) * d2r, 'XYZ');
        const q = new THREE.Quaternion().setFromEuler(e);
        return [Number(q.x.toFixed(5)), Number(q.y.toFixed(5)), Number(q.z.toFixed(5)), Number(q.w.toFixed(5))];
    }

    function scalarDisplay(val, fallback = 0) {
        if (typeof val === 'number' && Number.isFinite(val)) return val;
        if (val && typeof val === 'object') {
            if (typeof val.value === 'number') return val.value;
            if (typeof val.min === 'number' && typeof val.max === 'number') return Number(((val.min + val.max) * 0.5).toFixed(3));
            if (Array.isArray(val.keys) && val.keys.length) return Number(val.keys[0].v ?? val.keys[0][1] ?? fallback);
        }
        return fallback;
    }

    function buildSelectedEditorModel(project, state) {
        if (!state || !state.assets.size) return null;
        let rec = state.assets.get(uiState.selectedAssetId);
        if (!rec) {
            rec = Array.from(state.assets.values())[0];
            uiState.selectedAssetId = rec ? rec.id : '';
        }
        if (!rec) return null;

        const base = {
            id: rec.id,
            format: rec.format,
            formatLabel: formatBadge(rec.format),
            originKind: rec.originKind || '',
            identifier: rec.identifier || rec.fileName,
            fileName: rec.fileName,
            status: rec.status
        };

        if (rec.format === 'lumenfx_json') {
            const json = LumenFxSchema.safeParseJson(rec.rawText) || {format_version: 1, materials: {}, emitters: []};
            const emitters = Array.isArray(json.emitters) ? json.emitters : [];
            const materials = (json.materials && typeof json.materials === 'object') ? json.materials : {};
            const matKeys = Object.keys(materials);
            if (uiState.selectedEmitterIdx >= emitters.length) uiState.selectedEmitterIdx = Math.max(0, emitters.length - 1);
            if (!uiState.selectedMaterialKey || !materials[uiState.selectedMaterialKey]) {
                uiState.selectedMaterialKey = matKeys[0] || '';
            }
            const em = emitters[uiState.selectedEmitterIdx] || null;
            const mat = uiState.selectedMaterialKey ? materials[uiState.selectedMaterialKey] : null;
            const startCol = em
                ? LumenFxSchema.evalColorCurve(em.start_color !== undefined ? em.start_color : (Array.isArray(em.color) && typeof em.color[0] === 'number' ? em.color : [1, 1, 1, 1]), 0, 1)
                : [1, 1, 1, 1];
            const colorOverLifeSpec = em ? (em.color_over_life !== undefined ? em.color_over_life : em.color) : [[0, 1, 1, 1, 1], [1, 1, 1, 1, 0]];
            const kilaCfg = mat ? Object.assign(KilaMaterialCompiler.createDefaultKilaConfig(), mat._kila_config || {}) : KilaMaterialCompiler.createDefaultKilaConfig();

            return {
                ...base,
                emitterList: emitters.map((e, i) => ({
                    index: i,
                    name: e?.name || `emitter_${i}`,
                    renderer: String(e?.renderer || 'sprite').toLowerCase()
                })),
                selectedEmitterIdx: uiState.selectedEmitterIdx,
                emitter: em ? {
                    name: em.name || `emitter_${uiState.selectedEmitterIdx}`,
                    renderer: String(em.renderer || 'sprite').toLowerCase(),
                    material: em.material || matKeys[0] || '',
                    duration: numOr(em.duration, 2.0),
                    delay: numOr(em.delay, 0),
                    loop: em.loop !== false,
                    local_space: em.local_space !== false,
                    stretched_billboard: Boolean(em.stretched_billboard),
                    scale_size_with_owner: em.scale_size_with_owner !== false,
                    max_particles: numOr(em.max_particles, 64),
                    sort_order: numOr(em.sort_order, 0),
                    rate: scalarDisplay(em.rate, 0),
                    lifetime: scalarDisplay(em.lifetime, 1.0),
                    start_speed: scalarDisplay(em.start_speed, 0),
                    width: scalarDisplay(em.width, 0.25),
                    height: scalarDisplay(em.height, scalarDisplay(em.width, 0.25)),
                    rotation: scalarDisplay(em.rotation, 0),
                    angular_velocity: scalarDisplay(em.angular_velocity, 0),
                    startColorHex: KilaMaterialCompiler.rgb01ToHex(startCol),
                    startColorAlpha: Number((startCol[3] ?? 1).toFixed(2)),
                    bursts: Array.isArray(em.bursts) ? em.bursts.map(b => ({
                        time: numOr(b.time, 0),
                        min: numOr(b.min ?? b.count, 1),
                        max: numOr(b.max ?? b.count, 1),
                        cycles: numOr(b.cycles, 1),
                        interval: numOr(b.interval, 1)
                    })) : [],
                    shapeType: String(em.shape?.type || 'point').toLowerCase(),
                    shapeRadius: numOr(em.shape?.radius, 0.5),
                    shapeAngle: numOr(em.shape?.angle, 25),
                    shapeSurface: Boolean(em.shape?.surface),
                    shapeSize: Array.isArray(em.shape?.size) ? [numOr(em.shape.size[0], 0.5), numOr(em.shape.size[1], 0.5), numOr(em.shape.size[2], 0.5)] : [0.5, 0.5, 0.5],
                    unityPos: Array.isArray(em.shape?.unity?.position) ? [numOr(em.shape.unity.position[0], 0), numOr(em.shape.unity.position[1], 0), numOr(em.shape.unity.position[2], 0)] : [0, 0, 0],
                    unityRotDeg: quatToEulerDeg(em.shape?.unity?.rotation),
                    velMin: Array.isArray(em.velocity_min) ? [numOr(em.velocity_min[0], 0), numOr(em.velocity_min[1], 0), numOr(em.velocity_min[2], 0)] : [0, 0, 0],
                    velMax: Array.isArray(em.velocity_max) ? [numOr(em.velocity_max[0], 0), numOr(em.velocity_max[1], 0), numOr(em.velocity_max[2], 0)] : [0, 0, 0],
                    accel: Array.isArray(em.acceleration) ? [numOr(em.acceleration[0], 0), numOr(em.acceleration[1], 0), numOr(em.acceleration[2], 0)] : [0, 0, 0],
                    drag: scalarDisplay(em.drag, 0),
                    noiseStr: Array.isArray(em.noise_strength) ? [numOr(em.noise_strength[0], 0), numOr(em.noise_strength[1], 0), numOr(em.noise_strength[2], 0)] : [0, 0, 0],
                    noiseFreq: numOr(em.noise_frequency, 1.0),
                    sizeCurvePath: ParticleCueCurveEditor.buildMiniSvgPath(em.size_over_life, 100, 22, 1),
                    colorGradientCss: ParticleCueGradientEditor.buildCssGradient(colorOverLifeSpec),
                    atlasCols: numOr(em.atlas_columns, 1),
                    atlasRows: numOr(em.atlas_rows, 1),
                    meshAsset: em.mesh?.entries?.[0]?.asset || '',
                    beamLength: numOr(em.beam_length, 3.0),
                    beamSegments: numOr(em.beam_segments, 10),
                    beamNoise: numOr(em.beam_noise, 0.08),
                    movementThreshold: numOr(em.movement_threshold, 8.0),
                    collisionEnabled: Boolean(em.collision?.enabled),
                    collisionBounce: numOr(em.collision?.bounce, 0.5),
                    collisionDampen: numOr(em.collision?.dampen, 0.1),
                    collisionLifeLoss: numOr(em.collision?.lifetime_loss, 0)
                } : null,
                materialKeys: matKeys,
                selectedMaterialKey: uiState.selectedMaterialKey,
                material: mat ? {
                    key: uiState.selectedMaterialKey,
                    blend: String(mat.blend || 'alpha').toLowerCase(),
                    fragment_shader: String(mat.fragment_shader || 'lumenfx:core/effect'),
                    hasInlineGlsl: Boolean(mat.custom_glsl_fragment && String(mat.custom_glsl_fragment).trim()),
                    hasKilaGraph: Boolean(mat._kilagraph && Array.isArray(mat._kilagraph.nodes)),
                    depth_test: mat.depth_test !== false,
                    depth_write: Boolean(mat.depth_write),
                    cull: Boolean(mat.cull),
                    hdr: Boolean(mat.hdr),
                    emissive_scale: numOr(mat.emissive_scale, 1.0),
                    bloom_intensity: numOr(mat.bloom_intensity, 0.35),
                    soft_particles: Boolean(mat.soft_particles),
                    soft_fade_distance: numOr(mat.soft_fade_distance, 0.5),
                    sampler0: mat.textures?.Sampler0 || (mat.textures ? Object.values(mat.textures)[0] : '') || '',
                    kila: kilaCfg
                } : null,
                lights: Array.isArray(json.lights) ? json.lights.map((l, idx) => ({
                    idx,
                    pos: Array.isArray(l.position) ? l.position : [0, 1, 0],
                    colorHex: KilaMaterialCompiler.rgb01ToHex(l.color || [1, 0.9, 0.6]),
                    radius: numOr(l.radius, 6.0),
                    intensity: numOr(l.intensity, 0.8)
                })) : [],
                volumes: Array.isArray(json.volumes) ? json.volumes.map((v, idx) => ({
                    idx,
                    pos: Array.isArray(v.position) ? v.position : [0, 1, 0],
                    size: Array.isArray(v.size) ? v.size : [2, 2, 2],
                    colorHex: KilaMaterialCompiler.rgb01ToHex(v.color || [0.4, 0.8, 1]),
                    density: numOr(v.density, 0.14)
                })) : [],
                decals: Array.isArray(json.decals) ? json.decals.map((d, idx) => ({
                    idx,
                    pos: Array.isArray(d.position) ? d.position : [0, 0.02, 0],
                    size: Array.isArray(d.size) ? d.size : [2, 0.1, 2],
                    texture: d.texture || ''
                })) : []
            };
        }

        if (rec.format === 'bedrock_snowstorm') {
            const params = SnowstormEditor.extractEditableParams(rec.rawText) || {};
            return {
                ...base,
                snowstorm: params,
                snowstormMaterials: SnowstormEditor.MATERIALS,
                snowstormFacingModes: SnowstormEditor.FACING_MODES
            };
        }

        if (rec.format === 'photon_fx') {
            const meta = PhotonFxAdapter.inspect(rec.rawText, rec.fileName);
            const objects = meta?.objects || [];
            if (uiState.selectedEmitterIdx >= objects.length) uiState.selectedEmitterIdx = Math.max(0, objects.length - 1);
            const cur = objects[uiState.selectedEmitterIdx] || null;
            return {
                ...base,
                photonObjects: objects.map((o, i) => ({index: i, name: o.name || `obj_${i}`, type: o.type || 'particle'})),
                selectedEmitterIdx: uiState.selectedEmitterIdx,
                photonObj: cur ? {
                    name: cur.name || 'emitter',
                    type: cur.type || 'particle',
                    durationSec: numOr(cur.durationSec, 3.0),
                    lifeSec: numOr(cur.lifeSec, 1.5),
                    emissionRatePerSec: numOr(cur.emissionRatePerSec, 20),
                    startSpeed: numOr(cur.startSpeed, 1.5),
                    startSize: numOr(cur.startSize, 0.25),
                    looping: cur.looping !== false,
                    localSpace: Boolean(cur.localSpace),
                    blend: cur.blend || 'alpha',
                    texture: cur.texture || '',
                    colorHex: KilaMaterialCompiler.rgb01ToHex(cur.color || [1, 1, 1, 1]),
                    subEmitters: Array.isArray(cur.subEmitters) ? cur.subEmitters : []
                } : null
            };
        }

        if (rec.format === 'kbr_3d_particle') {
            const json = LumenFxSchema.safeParseJson(rec.rawText) || {};
            const comps = json.particle_effect?.components || {};
            const steady = comps['minecraft:emitter_rate_steady'] || {};
            const life = comps['minecraft:particle_lifetime_expression'] || {};
            const dyn = comps['minecraft:particle_motion_dynamic'] || {};
            const firstModelKey = Object.keys(rec.embeddedModels || {})[0] || '';
            const firstModel = firstModelKey ? rec.embeddedModels[firstModelKey] : null;
            const desc = firstModel?.descriptor || null;
            const kbrDiag = typeof Kbr3dPreview !== 'undefined' ? Kbr3dPreview.getDiagnostics(project) : null;
            const kbrAssetDiag = kbrDiag?.assets?.find(a => a.assetKey === rec.id) || null;
            const firstDiagVariant = kbrAssetDiag?.variants?.[0] || null;
            return {
                ...base,
                kbr: {
                    identifier: json.particle_effect?.description?.identifier || rec.identifier,
                    spawnRate: numOr(steady.spawn_rate, 12),
                    maxParticles: numOr(steady.max_particles, 48),
                    maxLifetime: numOr(life.max_lifetime, 1.5),
                    initialSpeed: numOr(comps['minecraft:particle_initial_speed'], 1.5),
                    gravity: Array.isArray(dyn.linear_acceleration) ? numOr(dyn.linear_acceleration[1], -4) : -4,
                    drag: numOr(dyn.linear_drag_coefficient, 0.2),
                    modelKey: firstModelKey,
                    variant: desc?.variant || 'geckolib',
                    material: desc?.material || 'cutout',
                    doubleSided: Boolean(desc?.double_sided),
                    texture: desc?.texture || rec.textureRef || '',
                    mismatchReason: firstDiagVariant?.mismatchReason || ''
                }
            };
        }

        return base;
    }

    function numOr(v, fb) {
        const n = Number(v);
        return Number.isFinite(n) ? n : fb;
    }

    function buildViewModel() {
        const project = typeof Project !== 'undefined' ? Project : null;
        const animCueStatus = typeof AnimCueBridge !== 'undefined' ? AnimCueBridge.getStatus() : {available: false, participantCount: 0};
        const palStatus = typeof PalBridge !== 'undefined' ? PalBridge.getStatus() : {available: false, isPalRig: false, detectedRigPreset: 'none'};
        const lfxDiag = (project && typeof LumenFxPreview !== 'undefined') ? LumenFxPreview.getDiagnostics(project) : {liveParticles: 0, compiledShaderCount: 0};

        if (!project) {
            return {
                hasProject: false,
                activeTab: uiState.activeTab,
                openModules: Object.assign({}, uiState.openModules),
                mode: 'linked',
                enhancedPreview: SnowstormPreview.isEnhancedEnabled(),
                animCueStatus,
                palStatus,
                liveParticles: 0,
                compiledShaders: 0,
                totalBindings: 0,
                missingCount: 0,
                embeddedCount: 0,
                resolvedCount: 0,
                selectedAssetId: '',
                items: [],
                editor: null
            };
        }

        const state = KeyframeStore.getState(project, false);
        const report = AssetResolver.scanProject(project, {notify: false});
        const items = report.items.map(item => {
            const bm = state?.bindingMeta?.get(item.bindingKey);
            const roleLabel = bm?.participantRole && bm.participantRole !== 'primary' ? `${bm.participantRole}::` : '';
            return {
                bindingKey: item.bindingKey,
                assetId: item.assetId || '',
                animationName: item.animationName,
                timeNum: Number(item.time) || 0,
                time: item.time.toFixed(2),
                effect: item.effect || item.identifier || '-',
                locator: `${roleLabel}${item.locator || '-'}`,
                format: item.format,
                formatLabel: formatBadge(item.format),
                formatIcon: formatIcon(item.format),
                status: item.status,
                fileName: Platform.basename(item.file || '') || item.file || '-',
                textureOk: item.status !== 'missing' ? Boolean(item.textureResolved) : false
            };
        });

        const editor = buildSelectedEditorModel(project, state);

        return {
            hasProject: true,
            activeTab: uiState.activeTab,
            openModules: Object.assign({}, uiState.openModules),
            mode: state?.mode || 'linked',
            enhancedPreview: SnowstormPreview.isEnhancedEnabled(),
            animCueStatus,
            palStatus,
            liveParticles: lfxDiag.liveParticles || 0,
            compiledShaders: lfxDiag.compiledShaderCount || 0,
            totalBindings: report.totalBindings,
            missingCount: report.missingCount,
            embeddedCount: report.embeddedCount,
            resolvedCount: report.resolvedCount,
            selectedAssetId: uiState.selectedAssetId,
            items,
            editor
        };
    }

    function refresh() {
        if (!vm) return;
        vm.state = buildViewModel();
    }

    function mutateLumenFxJson(mutator) {
        if (typeof Project === 'undefined' || !Project || !uiState.selectedAssetId) return;
        const rec = KeyframeStore.getAssetById(Project, uiState.selectedAssetId);
        if (!rec || rec.format !== 'lumenfx_json') return;
        const json = LumenFxSchema.safeParseJson(rec.rawText) || {format_version: 1, materials: {}, emitters: []};
        mutator(json, rec);
        KeyframeStore.updateAssetContent(Project, rec.id, JSON.stringify(json, null, 2));
        if (typeof Animator !== 'undefined' && Animator.open) Animator.preview();
        refresh();
    }

    function openNewMenu(event) {
        const anchor = event?.currentTarget instanceof HTMLElement ? event.currentTarget : event;
        new Menu([
            {name: 'LumenFX — Sprite Burst', icon: 'flare', click: () => quickCreate('lumenfx_sprite')},
            {name: 'LumenFX — Ribbon Stream', icon: 'gesture', click: () => quickCreate('lumenfx_ribbon')},
            {name: 'LumenFX — Energy Beam', icon: 'bolt', click: () => quickCreate('lumenfx_beam')},
            {name: 'LumenFX — 3D Mesh Crystal', icon: 'diamond', click: () => quickCreate('lumenfx_mesh')},
            '_',
            {name: 'Snowstorm / Bedrock Particle', icon: 'grain', click: () => quickCreate('snowstorm')},
            {name: 'Photon .fx (GZIP NBT)', icon: 'blur_on', click: () => quickCreate('photon_fx')},
            {name: 'KBR 3D Particle (GeckoLib)', icon: 'view_in_ar', click: () => quickCreate('kbr_geckolib')},
            '_',
            {name: Locale.t('dialog_new_title') + '...', icon: 'tune', click: () => ParticleCueDialogs.openNewEffectDialog()}
        ]).open(anchor);
    }

    function quickCreate(preset) {
        if (!ParticleCueDialogs.ready()) return;
        if (!Animation.selected && !Animation.all.length) {
            Modes.options.animate.select();
            const anim = new Animation({name: 'particle_preview', length: 6.0, loop: 'loop'}).add(true);
            anim.select();
        } else if (!Animation.selected) {
            Animation.all[0].select();
        }
        const stamp = Math.floor(Date.now() % 10000);
        const effId = `particlecue:${preset}_${stamp}`;
        let rawText = '';
        let fileName = `${preset}_${stamp}.json`;
        let embeddedModels = {};
        if (preset === 'snowstorm') {
            rawText = SnowstormEditor.createPreset({identifier: effId});
            fileName = `${preset}_${stamp}.particle.json`;
        } else if (preset.startsWith('lumenfx_')) {
            const map = {lumenfx_sprite: 'sprite_burst', lumenfx_ribbon: 'ribbon_stream', lumenfx_beam: 'beam_arc', lumenfx_mesh: 'mesh_crystal'};
            rawText = JSON.stringify(LumenFxSchema.createPreset(map[preset], effId), null, 2);
        } else if (preset === 'photon_fx') {
            const nbt = PhotonFxAdapter.createPresetNbt({name: `photon_${stamp}`});
            rawText = PhotonFxAdapter.encodeBinaryString(PhotonFxAdapter.writeNbt(nbt, true));
            fileName = `photon_${stamp}.fx`;
        } else if (preset.startsWith('kbr_')) {
            const bundle = KbrModelSchema.createPreset({namespace: 'particlecue', id: `kbr_${stamp}`, variant: 'geckolib'});
            rawText = JSON.stringify(bundle.particleDefinition, null, 2);
            embeddedModels = {[bundle.modelDescriptorId]: {descriptor: bundle.modelDescriptor, geometryJson: bundle.geometryJson}};
        }
        const created = KeyframeStore.createAndBindEffect(Project, {rawText, fileName, effectName: effId, embeddedModels});
        uiState.selectedAssetId = created.record.id;
        uiState.activeTab = 'emitters';
        refresh();
        Blockbench.showQuickMessage(`Created ${effId}`, 2500);
    }

    function openImportMenu(event) {
        const anchor = event?.currentTarget instanceof HTMLElement ? event.currentTarget : event;
        new Menu([
            {name: Locale.t('menu_import_effect'), icon: 'file_open', click: () => ParticleCueDialogs.openImportParticleFileDialog()},
            {name: Locale.t('menu_import_zip'), icon: 'unarchive', click: () => ParticleCueDialogs.openImportZipDialog()}
        ]).open(anchor);
    }

    function openShareMenu(event) {
        const anchor = event?.currentTarget instanceof HTMLElement ? event.currentTarget : event;
        new Menu([
            {name: Locale.t('menu_export_zip'), icon: 'archive', click: () => ParticleCueDialogs.openExportZipDialog()},
            {name: Locale.t('menu_save_embedded'), icon: 'inventory_2', click: () => ParticleCueDialogs.openSaveSelfContainedDialog()},
            '_',
            {name: Locale.t('menu_inspect_assets'), icon: 'code', click: () => ParticleCueDialogs.openAssetInspectorDialog()},
            {name: Locale.t('menu_export_pal_emote'), icon: 'directions_run', click: () => ParticleCueDialogs.openExportPalEmoteDialog()},
            '_',
            {name: Locale.t('menu_rescan'), icon: 'refresh', click: () => {
                if (typeof Project !== 'undefined' && Project) {
                    AssetResolver.scanProject(Project, {notify: true});
                    if (typeof Animator !== 'undefined' && Animator.open) Animator.preview();
                    refresh();
                }
            }}
        ]).open(anchor);
    }

    function openAddEmitterMenu(event) {
        const anchor = event?.currentTarget instanceof HTMLElement ? event.currentTarget : event;
        const addType = (renderer) => {
            mutateLumenFxJson((json) => {
                if (!Array.isArray(json.emitters)) json.emitters = [];
                if (!json.materials || !Object.keys(json.materials).length) {
                    json.materials = {default_mat: {fragment_shader: 'lumenfx:core/effect', blend: 'additive', hdr: true, emissive_scale: 1.4}};
                }
                const matKey = Object.keys(json.materials)[0];
                const idx = json.emitters.length;
                json.emitters.push({
                    name: `${renderer}_${idx}`,
                    renderer,
                    material: matKey,
                    local_space: true,
                    duration: 3.0,
                    loop: true,
                    max_particles: renderer === 'beam' ? 1 : 64,
                    rate: renderer === 'beam' ? 0 : 20,
                    lifetime: 1.2,
                    width: renderer === 'beam' ? 0.35 : 0.28,
                    height: renderer === 'beam' ? 3.0 : 0.28,
                    start_speed: renderer === 'beam' ? 0 : 1.8,
                    shape: {type: 'sphere', radius: 0.25},
                    size_over_life: {keys: [{t: 0, v: 0.6}, {t: 0.3, v: 1.0}, {t: 1, v: 0.0}]},
                    color_over_life: [[0, 1, 0.95, 0.7, 1], [0.5, 0.25, 0.9, 1, 0.9], [1, 0.2, 0.3, 0.9, 0]]
                });
                uiState.selectedEmitterIdx = json.emitters.length - 1;
            });
        };
        new Menu([
            {name: 'Sprite Emitter', icon: 'grain', click: () => addType('sprite')},
            {name: 'Ribbon / Trail Emitter', icon: 'gesture', click: () => addType('ribbon')},
            {name: 'Energy Beam Emitter', icon: 'bolt', click: () => addType('beam')},
            {name: '3D Mesh Emitter', icon: 'view_in_ar', click: () => addType('mesh')}
        ]).open(anchor);
    }

    function openShaderGraphForActiveMaterial() {
        if (typeof Project === 'undefined' || !Project) return;
        const state = KeyframeStore.getState(Project, false);
        const rec = state?.assets.get(uiState.selectedAssetId) || Array.from(state?.assets.values() || []).find(a => a.format === 'lumenfx_json');
        if (!rec || rec.format !== 'lumenfx_json') {
            Blockbench.showQuickMessage('Select or create a LumenFX effect first to open KilaGraph Shader Editor.', 3000);
            return;
        }
        uiState.selectedAssetId = rec.id;
        const json = LumenFxSchema.safeParseJson(rec.rawText) || {format_version: 1, materials: {}, emitters: []};
        if (!json.materials || !Object.keys(json.materials).length) {
            json.materials = {custom_shader: {blend: 'additive', hdr: true, emissive_scale: 1.3}};
        }
        const matKey = (uiState.selectedMaterialKey && json.materials[uiState.selectedMaterialKey])
            ? uiState.selectedMaterialKey
            : Object.keys(json.materials)[0];
        uiState.selectedMaterialKey = matKey;
        const mat = json.materials[matKey];

        ParticleCueShaderGraphEditor.open({
            title: `KilaGraph — ${rec.identifier} / ${matKey}`,
            materialName: matKey,
            graph: mat._kilagraph || null,
            onApply({graph, glsl}) {
                mutateLumenFxJson((doc) => {
                    if (!doc.materials) doc.materials = {};
                    if (!doc.materials[matKey]) doc.materials[matKey] = {blend: 'additive', hdr: true};
                    doc.materials[matKey]._kilagraph = graph;
                    doc.materials[matKey].custom_glsl_fragment = glsl;
                    doc.materials[matKey].fragment_shader = `particlecue:kilagraph/${matKey}`;
                });
            }
        });
    }

    function register() {
        ParticleCueStyles.install();
        if (typeof Panels !== 'undefined' && Panels.particlecue_studio && typeof Panels.particlecue_studio.delete === 'function') {
            try { Panels.particlecue_studio.delete(); } catch (_err) {}
        }
        panel = new Panel('particlecue_studio', {
            id: 'particlecue_studio',
            name: Locale.t('panel_title'),
            icon: 'auto_awesome',
            growable: true,
            resizable: true,
            default_position: {
                slot: 'right_bar',
                float_position: [0, 0],
                float_size: [306, 490],
                height: 430
            },
            insert_after: 'pal_bend_player_panel',
            component: {
                data() {
                    return {
                        state: buildViewModel()
                    };
                },
                mounted() {
                    vm = this;
                },
                beforeDestroy() {
                    if (vm === this) vm = null;
                },
                methods: {
                    t(k, v) { return Locale.t(k, v); },
                    setTab(tab) {
                        uiState.activeTab = tab;
                        refresh();
                    },
                    toggleMod(key) {
                        uiState.openModules[key] = !uiState.openModules[key];
                        refresh();
                    },
                    openNew: (ev) => openNewMenu(ev),
                    openImport: (ev) => openImportMenu(ev),
                    openShare: (ev) => openShareMenu(ev),
                    openRelink: () => ParticleCueDialogs.openRelinkDialog(),
                    openShaderGraph: () => openShaderGraphForActiveMaterial(),
                    openRawInspector: () => ParticleCueDialogs.openAssetInspectorDialog(),
                    onRescan() {
                        if (typeof Project !== 'undefined' && Project) {
                            AssetResolver.scanProject(Project, {notify: true});
                            if (typeof Animator !== 'undefined' && Animator.open) Animator.preview();
                            refresh();
                        }
                    },
                    onTogglePreview() {
                        SnowstormPreview.setEnhancedEnabled(!SnowstormPreview.isEnhancedEnabled());
                        refresh();
                    },
                    selectEffectItem(item, jumpTab) {
                        if (item.assetId) {
                            uiState.selectedAssetId = item.assetId;
                            uiState.selectedEmitterIdx = 0;
                            uiState.selectedMaterialKey = '';
                        }
                        if (typeof Timeline !== 'undefined' && Number.isFinite(item.timeNum)) {
                            Timeline.setTime(item.timeNum + 0.6);
                            if (typeof Animator !== 'undefined' && Animator.open) Animator.preview();
                        }
                        if (jumpTab) uiState.activeTab = jumpTab;
                        refresh();
                    },
                    openEffectContextMenu(item, event) {
                        const anchor = event?.type === 'contextmenu' ? event : (event?.currentTarget instanceof HTMLElement ? event.currentTarget : event);
                        new Menu([
                            {name: Locale.t('panel_ctx_edit_emitters'), icon: 'tune', click: () => this.selectEffectItem(item, 'emitters')},
                            {name: Locale.t('panel_ctx_edit_materials'), icon: 'auto_fix_high', click: () => this.selectEffectItem(item, 'materials')},
                            {name: Locale.t('panel_ctx_open_kilagraph'), icon: 'account_tree', click: () => { this.selectEffectItem(item); openShaderGraphForActiveMaterial(); }},
                            '_',
                            {name: Locale.t('panel_ctx_edit_keyframe'), icon: 'schedule', click: () => ParticleCueDialogs.openKeyframeBindingDialog(item.bindingKey)},
                            {name: Locale.t('panel_ctx_raw_json'), icon: 'code', click: () => ParticleCueDialogs.openAssetInspectorDialog()},
                            {name: Locale.t('dialog_inspect_export_particle'), icon: 'file_download', click: () => {
                                if (!item.assetId) return;
                                const cur = KeyframeStore.getAssetById(Project, item.assetId);
                                if (!cur) return;
                                const isFx = cur.format === 'photon_fx';
                                Blockbench.export({
                                    type: isFx ? 'Photon FX' : 'Particle JSON',
                                    extensions: [isFx ? 'fx' : 'json'],
                                    name: cur.fileName.replace(/\.(json|fx)$/i, ''),
                                    custom_writer: (_c, outPath) => {
                                        SelfContainedProject.exportSingleEmbeddedAsset(Project, cur.id, outPath);
                                        Blockbench.showQuickMessage(`Exported ${outPath}`, 3000);
                                    }
                                });
                            }}
                        ]).open(anchor);
                    },

                    // ---- LumenFX Emitter Mutations ----
                    selectEmitter(idx) { uiState.selectedEmitterIdx = idx; refresh(); },
                    openAddEmitter: (ev) => openAddEmitterMenu(ev),
                    duplicateEmitter() {
                        mutateLumenFxJson((json) => {
                            if (!Array.isArray(json.emitters) || !json.emitters[uiState.selectedEmitterIdx]) return;
                            const copy = JSON.parse(JSON.stringify(json.emitters[uiState.selectedEmitterIdx]));
                            copy.name = `${copy.name || 'emitter'}_copy`;
                            json.emitters.push(copy);
                            uiState.selectedEmitterIdx = json.emitters.length - 1;
                        });
                    },
                    deleteEmitter() {
                        mutateLumenFxJson((json) => {
                            if (!Array.isArray(json.emitters) || json.emitters.length <= 1) return;
                            json.emitters.splice(uiState.selectedEmitterIdx, 1);
                            uiState.selectedEmitterIdx = Math.max(0, uiState.selectedEmitterIdx - 1);
                        });
                    },
                    setEmField(field, rawVal, asNum = false) {
                        mutateLumenFxJson((json) => {
                            const em = json.emitters?.[uiState.selectedEmitterIdx];
                            if (!em) return;
                            em[field] = asNum ? (Number(rawVal) || 0) : rawVal;
                        });
                    },
                    setEmStartColor(hex, alpha) {
                        mutateLumenFxJson((json) => {
                            const em = json.emitters?.[uiState.selectedEmitterIdx];
                            if (!em) return;
                            const rgb = KilaMaterialCompiler.hexToRgb01(hex);
                            const a = Math.max(0, Math.min(1, Number(alpha ?? 1)));
                            em.start_color = [Number(rgb[0].toFixed(3)), Number(rgb[1].toFixed(3)), Number(rgb[2].toFixed(3)), Number(a.toFixed(3))];
                        });
                    },
                    addBurst() {
                        mutateLumenFxJson((json) => {
                            const em = json.emitters?.[uiState.selectedEmitterIdx];
                            if (!em) return;
                            if (!Array.isArray(em.bursts)) em.bursts = [];
                            em.bursts.push({time: 0, min: 8, max: 12, cycles: 1, interval: 1});
                        });
                    },
                    setBurstField(bi, field, rawVal) {
                        mutateLumenFxJson((json) => {
                            const b = json.emitters?.[uiState.selectedEmitterIdx]?.bursts?.[bi];
                            if (!b) return;
                            b[field] = Number(rawVal) || 0;
                        });
                    },
                    removeBurst(bi) {
                        mutateLumenFxJson((json) => {
                            const list = json.emitters?.[uiState.selectedEmitterIdx]?.bursts;
                            if (Array.isArray(list)) list.splice(bi, 1);
                        });
                    },
                    setShapeField(field, rawVal, asNum = false) {
                        mutateLumenFxJson((json) => {
                            const em = json.emitters?.[uiState.selectedEmitterIdx];
                            if (!em) return;
                            if (!em.shape || typeof em.shape !== 'object') em.shape = {type: 'point'};
                            em.shape[field] = asNum ? (Number(rawVal) || 0) : rawVal;
                        });
                    },
                    setShapeVec(pathKey, axis, rawVal) {
                        mutateLumenFxJson((json) => {
                            const em = json.emitters?.[uiState.selectedEmitterIdx];
                            if (!em) return;
                            if (!em.shape) em.shape = {type: 'point'};
                            if (pathKey === 'size') {
                                if (!Array.isArray(em.shape.size)) em.shape.size = [0.5, 0.5, 0.5];
                                em.shape.size[axis] = Number(rawVal) || 0;
                            } else if (pathKey === 'unityPos') {
                                if (!em.shape.unity) em.shape.unity = {position: [0, 0, 0], rotation: [0, 0, 0, 1]};
                                if (!Array.isArray(em.shape.unity.position)) em.shape.unity.position = [0, 0, 0];
                                em.shape.unity.position[axis] = Number(rawVal) || 0;
                            } else if (pathKey === 'unityRot') {
                                if (!em.shape.unity) em.shape.unity = {position: [0, 0, 0], rotation: [0, 0, 0, 1]};
                                const cur = quatToEulerDeg(em.shape.unity.rotation);
                                cur[axis] = Number(rawVal) || 0;
                                em.shape.unity.rotation = eulerDegToQuat(cur);
                            }
                        });
                    },
                    setEmVec(field, axis, rawVal) {
                        mutateLumenFxJson((json) => {
                            const em = json.emitters?.[uiState.selectedEmitterIdx];
                            if (!em) return;
                            if (!Array.isArray(em[field])) em[field] = [0, 0, 0];
                            em[field][axis] = Number(rawVal) || 0;
                        });
                    },
                    setCollisionField(field, rawVal, isBool = false) {
                        mutateLumenFxJson((json) => {
                            const em = json.emitters?.[uiState.selectedEmitterIdx];
                            if (!em) return;
                            if (!em.collision) em.collision = {enabled: false, bounce: 0.5, dampen: 0.1, lifetime_loss: 0};
                            em.collision[field] = isBool ? Boolean(rawVal) : (Number(rawVal) || 0);
                        });
                    },
                    setEmMeshAsset(assetRef) {
                        mutateLumenFxJson((json) => {
                            const em = json.emitters?.[uiState.selectedEmitterIdx];
                            if (!em) return;
                            if (!em.mesh) em.mesh = {entries: [{asset: ''}]};
                            if (!Array.isArray(em.mesh.entries) || !em.mesh.entries.length) em.mesh.entries = [{asset: ''}];
                            em.mesh.entries[0].asset = String(assetRef || '').trim();
                        });
                    },
                    editSizeCurve() {
                        const rec = KeyframeStore.getAssetById(Project, uiState.selectedAssetId);
                        const json = rec ? LumenFxSchema.safeParseJson(rec.rawText) : null;
                        const em = json?.emitters?.[uiState.selectedEmitterIdx];
                        if (!em) return;
                        ParticleCueCurveEditor.open({
                            title: `Size Over Life — ${em.name || 'Emitter'}`,
                            value: em.size_over_life,
                            fallback: 1,
                            min: 0,
                            max: 2,
                            onChange: (curve) => mutateLumenFxJson(d => { if (d.emitters?.[uiState.selectedEmitterIdx]) d.emitters[uiState.selectedEmitterIdx].size_over_life = curve; }),
                            onConfirm: (curve) => mutateLumenFxJson(d => { if (d.emitters?.[uiState.selectedEmitterIdx]) d.emitters[uiState.selectedEmitterIdx].size_over_life = curve; })
                        });
                    },
                    editVec3Curve(field, axisIdx, label) {
                        const rec = KeyframeStore.getAssetById(Project, uiState.selectedAssetId);
                        const json = rec ? LumenFxSchema.safeParseJson(rec.rawText) : null;
                        const em = json?.emitters?.[uiState.selectedEmitterIdx];
                        if (!em) return;
                        const cur = Array.isArray(em[field]) ? em[field][axisIdx] : 0;
                        const applyCurve = (curve) => mutateLumenFxJson(d => {
                            const target = d.emitters?.[uiState.selectedEmitterIdx];
                            if (!target) return;
                            if (!Array.isArray(target[field])) target[field] = [0, 0, 0];
                            target[field][axisIdx] = curve;
                        });
                        ParticleCueCurveEditor.open({
                            title: `${label} — ${em.name || 'Emitter'}`,
                            value: cur,
                            fallback: 0,
                            min: -3,
                            max: 3,
                            onChange: applyCurve,
                            onConfirm: applyCurve
                        });
                    },
                    editColorGradient() {
                        const rec = KeyframeStore.getAssetById(Project, uiState.selectedAssetId);
                        const json = rec ? LumenFxSchema.safeParseJson(rec.rawText) : null;
                        const em = json?.emitters?.[uiState.selectedEmitterIdx];
                        if (!em) return;
                        const cur = em.color_over_life !== undefined ? em.color_over_life : em.color;
                        const applyGrad = (stops) => mutateLumenFxJson(d => {
                            const target = d.emitters?.[uiState.selectedEmitterIdx];
                            if (!target) return;
                            target.color_over_life = stops;
                            delete target.color;
                        });
                        ParticleCueGradientEditor.open({
                            title: `Color Over Life — ${em.name || 'Emitter'}`,
                            value: cur,
                            onChange: applyGrad,
                            onConfirm: applyGrad
                        });
                    },

                    // ---- LumenFX Material & Kila Composer Mutations ----
                    selectMaterial(k) { uiState.selectedMaterialKey = k; refresh(); },
                    addMaterial() {
                        mutateLumenFxJson((json) => {
                            if (!json.materials) json.materials = {};
                            const k = `mat_${Object.keys(json.materials).length + 1}`;
                            json.materials[k] = {
                                fragment_shader: 'lumenfx:core/effect',
                                blend: 'additive',
                                depth_test: true,
                                depth_write: false,
                                cull: false,
                                hdr: true,
                                emissive_scale: 1.35,
                                bloom_intensity: 0.4
                            };
                            uiState.selectedMaterialKey = k;
                        });
                    },
                    deleteMaterial() {
                        mutateLumenFxJson((json) => {
                            const keys = Object.keys(json.materials || {});
                            if (keys.length <= 1 || !uiState.selectedMaterialKey) return;
                            delete json.materials[uiState.selectedMaterialKey];
                            uiState.selectedMaterialKey = Object.keys(json.materials)[0] || '';
                        });
                    },
                    setMatField(field, rawVal, kind = 'str') {
                        mutateLumenFxJson((json) => {
                            const mat = json.materials?.[uiState.selectedMaterialKey];
                            if (!mat) return;
                            if (kind === 'num') mat[field] = Number(rawVal) || 0;
                            else if (kind === 'bool') mat[field] = Boolean(rawVal);
                            else mat[field] = String(rawVal || '');
                        });
                    },
                    setMatSampler0(val) {
                        mutateLumenFxJson((json) => {
                            const mat = json.materials?.[uiState.selectedMaterialKey];
                            if (!mat) return;
                            const clean = String(val || '').trim();
                            if (!clean) {
                                if (mat.textures) delete mat.textures.Sampler0;
                            } else {
                                if (!mat.textures) mat.textures = {};
                                mat.textures.Sampler0 = clean;
                            }
                        });
                    },
                    browseMatTexture() {
                        if (typeof Project === 'undefined' || !Project || !uiState.selectedAssetId) return;
                        Blockbench.import({
                            type: 'PNG Texture',
                            extensions: ['png'],
                            readtype: 'image'
                        }, files => {
                            if (!files?.[0]) return;
                            const file = files[0];
                            const ref = `particlecue:textures/vfx/${Platform.sanitizeFilename(file.name || 'custom.png')}`;
                            const rec = KeyframeStore.getAssetById(Project, uiState.selectedAssetId);
                            if (rec) {
                                if (!rec.embeddedTextures) rec.embeddedTextures = {};
                                rec.embeddedTextures[ref] = file.content;
                            }
                            this.setMatSampler0(ref);
                        });
                    },
                    updateKilaModule(section, key, rawVal, kind = 'num') {
                        mutateLumenFxJson((json) => {
                            const mat = json.materials?.[uiState.selectedMaterialKey];
                            if (!mat) return;
                            const cfg = Object.assign(KilaMaterialCompiler.createDefaultKilaConfig(), mat._kila_config || {});
                            cfg.enabled = true;
                            if (section === 'root') {
                                cfg[key] = kind === 'bool' ? Boolean(rawVal) : (kind === 'num' ? (Number(rawVal) || 0) : rawVal);
                            } else {
                                if (!cfg[section]) cfg[section] = {};
                                cfg[section][key] = kind === 'bool' ? Boolean(rawVal) : (kind === 'num' ? (Number(rawVal) || 0) : rawVal);
                            }
                            mat._kila_config = cfg;
                            mat.custom_glsl_fragment = KilaMaterialCompiler.compileKilaMaterial(cfg);
                            mat.fragment_shader = `particlecue:kila/${uiState.selectedMaterialKey}`;
                        });
                    },
                    editKilaRamp() {
                        const rec = KeyframeStore.getAssetById(Project, uiState.selectedAssetId);
                        const json = rec ? LumenFxSchema.safeParseJson(rec.rawText) : null;
                        const mat = json?.materials?.[uiState.selectedMaterialKey];
                        if (!mat) return;
                        const cfg = Object.assign(KilaMaterialCompiler.createDefaultKilaConfig(), mat._kila_config || {});
                        const apply = (stops) => {
                            mutateLumenFxJson(d => {
                                const m = d.materials?.[uiState.selectedMaterialKey];
                                if (!m) return;
                                const c = Object.assign(KilaMaterialCompiler.createDefaultKilaConfig(), m._kila_config || {});
                                c.enabled = true;
                                c.ramp.enabled = true;
                                c.ramp.stops = stops;
                                m._kila_config = c;
                                m.custom_glsl_fragment = KilaMaterialCompiler.compileKilaMaterial(c);
                                m.fragment_shader = `particlecue:kila/${uiState.selectedMaterialKey}`;
                            });
                        };
                        ParticleCueGradientEditor.open({
                            title: `Kila Color Ramp — ${uiState.selectedMaterialKey}`,
                            value: cfg.ramp.stops,
                            onChange: apply,
                            onConfirm: apply
                        });
                    },
                    openGlslCodeEditor() {
                        const rec = KeyframeStore.getAssetById(Project, uiState.selectedAssetId);
                        const json = rec ? LumenFxSchema.safeParseJson(rec.rawText) : null;
                        const mat = json?.materials?.[uiState.selectedMaterialKey];
                        if (!mat) return;
                        ParticleCueDialogs.openGlslSourceDialog(uiState.selectedMaterialKey, mat.custom_glsl_fragment || '', (newSrc) => {
                            mutateLumenFxJson(d => {
                                const m = d.materials?.[uiState.selectedMaterialKey];
                                if (!m) return;
                                m.custom_glsl_fragment = newSrc;
                                if (newSrc.trim()) m.fragment_shader = `particlecue:custom/${uiState.selectedMaterialKey}`;
                            });
                        });
                    },

                    // ---- Scene Attachments (Lights / Volumes / Decals) ----
                    addLight() {
                        mutateLumenFxJson(json => {
                            if (!Array.isArray(json.lights)) json.lights = [];
                            json.lights.push({position: [0, 1.5, 0], color: [1, 0.72, 0.3], radius: 8.0, intensity: 0.85, type: 'point'});
                            uiState.openModules.attachments = true;
                        });
                    },
                    setLightField(idx, field, val) {
                        mutateLumenFxJson(json => {
                            const lt = json.lights?.[idx];
                            if (!lt) return;
                            if (field === 'color') lt.color = KilaMaterialCompiler.hexToRgb01(val);
                            else if (field.startsWith('pos')) {
                                if (!Array.isArray(lt.position)) lt.position = [0, 0, 0];
                                lt.position[Number(field.slice(3))] = Number(val) || 0;
                            } else lt[field] = Number(val) || 0;
                        });
                    },
                    removeAttachment(kind, idx) {
                        mutateLumenFxJson(json => {
                            if (Array.isArray(json[kind])) json[kind].splice(idx, 1);
                        });
                    },
                    addVolume() {
                        mutateLumenFxJson(json => {
                            if (!Array.isArray(json.volumes)) json.volumes = [];
                            json.volumes.push({position: [0, 1.5, 0], size: [3, 3, 3], color: [0.35, 0.82, 1.0], density: 0.14});
                            uiState.openModules.attachments = true;
                        });
                    },
                    setVolumeField(idx, field, val) {
                        mutateLumenFxJson(json => {
                            const v = json.volumes?.[idx];
                            if (!v) return;
                            if (field === 'color') v.color = KilaMaterialCompiler.hexToRgb01(val);
                            else v[field] = Number(val) || 0;
                        });
                    },
                    addDecal() {
                        mutateLumenFxJson(json => {
                            if (!Array.isArray(json.decals)) json.decals = [];
                            json.decals.push({position: [0, 0.03, 0], size: [2.5, 0.1, 2.5], color: [1, 1, 1, 0.8], texture: ''});
                            uiState.openModules.attachments = true;
                        });
                    },

                    // ---- Snowstorm / Photon / KBR Direct Visual Edits ----
                    setSnowstormEdit(patch) {
                        const rec = KeyframeStore.getAssetById(Project, uiState.selectedAssetId);
                        if (!rec || rec.format !== 'bedrock_snowstorm') return;
                        const updated = SnowstormEditor.applyEditsLossless(rec.rawText, patch);
                        KeyframeStore.updateAssetContent(Project, rec.id, updated);
                        if (typeof Animator !== 'undefined' && Animator.open) Animator.preview();
                        refresh();
                    },
                    setPhotonEdit(patch) {
                        const rec = KeyframeStore.getAssetById(Project, uiState.selectedAssetId);
                        if (!rec || rec.format !== 'photon_fx') return;
                        const out = PhotonFxAdapter.applyEditsLossless(rec.rawText, uiState.selectedEmitterIdx, patch);
                        KeyframeStore.updateAssetContent(Project, rec.id, out.encoded);
                        if (typeof Animator !== 'undefined' && Animator.open) Animator.preview();
                        refresh();
                    },
                    setKbrEdit(field, rawVal) {
                        const rec = KeyframeStore.getAssetById(Project, uiState.selectedAssetId);
                        if (!rec || rec.format !== 'kbr_3d_particle') return;
                        const json = LumenFxSchema.safeParseJson(rec.rawText);
                        if (!json?.particle_effect) return;
                        const comps = json.particle_effect.components || (json.particle_effect.components = {});
                        if (field === 'spawnRate' || field === 'maxParticles') {
                            if (!comps['minecraft:emitter_rate_steady']) comps['minecraft:emitter_rate_steady'] = {spawn_rate: 12, max_particles: 48};
                            comps['minecraft:emitter_rate_steady'][field === 'spawnRate' ? 'spawn_rate' : 'max_particles'] = Math.max(1, Number(rawVal) || 1);
                        } else if (field === 'maxLifetime') {
                            if (!comps['minecraft:particle_lifetime_expression']) comps['minecraft:particle_lifetime_expression'] = {};
                            comps['minecraft:particle_lifetime_expression'].max_lifetime = Math.max(0.05, Number(rawVal) || 1);
                        } else if (field === 'initialSpeed') {
                            comps['minecraft:particle_initial_speed'] = Number(rawVal) || 0;
                        } else if (field === 'gravity') {
                            if (!comps['minecraft:particle_motion_dynamic']) comps['minecraft:particle_motion_dynamic'] = {};
                            comps['minecraft:particle_motion_dynamic'].linear_acceleration = [0, Number(rawVal) || 0, 0];
                        } else if (field === 'drag') {
                            if (!comps['minecraft:particle_motion_dynamic']) comps['minecraft:particle_motion_dynamic'] = {};
                            comps['minecraft:particle_motion_dynamic'].linear_drag_coefficient = Math.max(0, Number(rawVal) || 0);
                        } else if (['variant', 'material', 'doubleSided', 'texture'].includes(field)) {
                            const mk = Object.keys(rec.embeddedModels || {})[0];
                            if (mk && rec.embeddedModels[mk]?.descriptor) {
                                const d = rec.embeddedModels[mk].descriptor;
                                if (field === 'doubleSided') d.double_sided = Boolean(rawVal);
                                else d[field] = rawVal;
                            }
                        }
                        KeyframeStore.updateAssetContent(Project, rec.id, JSON.stringify(json, null, 2));
                        if (typeof Animator !== 'undefined' && Animator.open) Animator.preview();
                        refresh();
                    }
                },
                template: `
                    <div class="pc-panel">
                        <!-- 34px AnimCue/PAL-aligned Action Bar -->
                        <div class="pc-bar">
                            <div class="pc-action-btn primary" :title="t('panel_btn_new')" @click="openNew($event)">
                                <i class="material-icons">add</i><span>{{ t('panel_tool_new') }}</span>
                            </div>
                            <div class="pc-tool" :title="t('panel_tool_import')" @click="openImport($event)">
                                <i class="material-icons">file_upload</i>
                            </div>
                            <div class="pc-tool" :title="t('panel_tool_kilagraph')" @click="openShaderGraph">
                                <i class="material-icons">account_tree</i>
                            </div>
                            <div class="pc-tool" :class="{warn: state.missingCount > 0}" :title="t('panel_btn_relink')" @click="openRelink">
                                <i class="material-icons">link</i>
                                <span v-if="state.missingCount > 0" class="pc-badge-dot">{{ state.missingCount }}</span>
                            </div>
                            <div class="pc-spacer"></div>
                            <div class="pc-tool" :title="t('panel_btn_rescan')" @click="onRescan">
                                <i class="material-icons">refresh</i>
                            </div>
                            <div class="pc-action-btn" :title="t('panel_tool_share')" @click="openShare($event)">
                                <i class="material-icons">ios_share</i><span>{{ t('panel_tool_share') }}</span>
                            </div>
                        </div>

                        <!-- 28px Segmented Tabs -->
                        <div class="pc-tabs" v-if="state.hasProject">
                            <div class="pc-tab" :class="{active: state.activeTab === 'effects'}" @click="setTab('effects')">
                                <i class="material-icons">layers</i><span>{{ t('tab_effects') }} ({{ state.totalBindings }})</span>
                            </div>
                            <div class="pc-tab" :class="{active: state.activeTab === 'emitters'}" @click="setTab('emitters')">
                                <i class="material-icons">tune</i><span>{{ t('tab_emitters') }}</span>
                            </div>
                            <div class="pc-tab" :class="{active: state.activeTab === 'materials'}" @click="setTab('materials')">
                                <i class="material-icons">auto_fix_high</i><span>{{ t('tab_materials') }}</span>
                            </div>
                        </div>

                        <!-- No Active Project -->
                        <div v-if="!state.hasProject" class="pc-body">
                            <div class="pc-empty-box">{{ t('panel_no_particles') }}</div>
                        </div>

                        <!-- TAB 1: Effects / Bindings Cards (AnimCue Studio Style) -->
                        <div v-else-if="state.activeTab === 'effects'" class="pc-body">
                            <div v-if="state.missingCount > 0" class="pc-card missing" @click="openRelink">
                                <div class="pc-avatar" style="background:rgba(248,113,113,0.2);color:#fca5a5;"><i class="material-icons">warning</i></div>
                                <div class="pc-info">
                                    <div class="pc-name" style="color:#fca5a5;">{{ t('panel_status_missing', {count: state.missingCount}) }}</div>
                                    <div class="pc-sub">{{ t('panel_missing_hint') }}</div>
                                </div>
                                <span class="pc-chip warn">{{ t('panel_btn_relink') }}</span>
                            </div>

                            <div class="pc-group-label">
                                <span>{{ t('panel_bindings_heading') }}</span>
                                <span>{{ state.items.length }}</span>
                            </div>

                            <div v-if="!state.items.length" class="pc-empty-box">
                                <div>{{ t('panel_no_particles') }}</div>
                                <div style="display:flex;gap:6px;margin-top:8px;justify-content:center;">
                                    <span class="pc-action-btn primary" @click="openNew($event)"><i class="material-icons">add</i>{{ t('panel_btn_new') }}</span>
                                    <span class="pc-action-btn" @click="openImport($event)"><i class="material-icons">file_upload</i>{{ t('panel_tool_import') }}</span>
                                </div>
                            </div>

                            <div v-for="item in state.items" :key="item.bindingKey"
                                 class="pc-card"
                                 :class="{selected: item.assetId && item.assetId === state.selectedAssetId, missing: item.status === 'missing'}"
                                 @click="selectEffectItem(item)"
                                 @dblclick="selectEffectItem(item, 'emitters')"
                                 @contextmenu.prevent="openEffectContextMenu(item, $event)">
                                <div class="pc-avatar"><i class="material-icons">{{ item.formatIcon }}</i></div>
                                <div class="pc-info">
                                    <div class="pc-name-line">
                                        <span class="pc-name">{{ item.effect }}</span>
                                        <span class="pc-chip accent">{{ item.formatLabel }}</span>
                                    </div>
                                    <div class="pc-sub">@ {{ item.time }}s · {{ item.locator }} · {{ item.fileName }}</div>
                                </div>
                                <div class="pc-row-btns" @click.stop>
                                    <div class="pc-row-btn" :title="t('panel_ctx_edit_emitters')" @click="selectEffectItem(item, 'emitters')">
                                        <i class="material-icons">tune</i>
                                    </div>
                                    <div class="pc-row-btn" :title="t('panel_ctx_more')" @click="openEffectContextMenu(item, $event)">
                                        <i class="material-icons">more_vert</i>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- TAB 2: Photon-Style Live Emitter & Module Inspector -->
                        <div v-else-if="state.activeTab === 'emitters'" class="pc-body">
                            <div v-if="!state.editor" class="pc-empty-box">
                                <div>{{ t('panel_select_effect_hint') }}</div>
                                <div style="margin-top:8px;">
                                    <span class="pc-action-btn primary" @click="openNew($event)"><i class="material-icons">add</i>{{ t('panel_btn_new') }}</span>
                                </div>
                            </div>

                            <!-- LUMENFX JSON (Native / Unity / Niagara) LIVE EDITOR -->
                            <template v-else-if="state.editor.format === 'lumenfx_json'">
                                <div class="pc-group-label">
                                    <span>{{ state.editor.identifier }}</span>
                                    <div style="display:flex;gap:3px;">
                                        <span class="pc-chip accent" v-if="state.editor.originKind">{{ state.editor.originKind }}</span>
                                        <span class="pc-chip">{{ state.editor.emitterList.length }} em</span>
                                    </div>
                                </div>

                                <!-- Emitter Hierarchy Pill Bar -->
                                <div class="pc-pill-strip">
                                    <span v-for="emItem in state.editor.emitterList" :key="emItem.index"
                                          class="pc-pill" :class="{active: emItem.index === state.editor.selectedEmitterIdx}"
                                          @click="selectEmitter(emItem.index)">
                                        {{ emItem.name }}
                                    </span>
                                    <span class="pc-tool" title="Add Emitter" @click="openAddEmitter($event)"><i class="material-icons">add</i></span>
                                    <span class="pc-tool" title="Duplicate Emitter" @click="duplicateEmitter"><i class="material-icons">content_copy</i></span>
                                    <span v-if="state.editor.emitterList.length > 1" class="pc-tool warn" title="Delete Emitter" @click="deleteEmitter"><i class="material-icons">delete_outline</i></span>
                                </div>

                                <template v-if="state.editor.emitter">
                                    <!-- Module 1: Main -->
                                    <div class="pc-mod">
                                        <div class="pc-mod-head" @click="toggleMod('main')">
                                            <i class="material-icons">{{ state.openModules.main ? 'expand_more' : 'chevron_right' }}</i>
                                            <span class="pc-mod-title">Main · 基础参数</span>
                                            <span class="pc-chip">{{ state.editor.emitter.renderer }}</span>
                                        </div>
                                        <div v-if="state.openModules.main" class="pc-mod-body">
                                            <div class="pc-grid-2">
                                                <div class="pc-field">
                                                    <span class="pc-label">Name</span>
                                                    <input class="pc-input" :value="state.editor.emitter.name" @change="setEmField('name', $event.target.value)" />
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Renderer</span>
                                                    <select class="pc-select" :value="state.editor.emitter.renderer" @change="setEmField('renderer', $event.target.value)">
                                                        <option value="sprite">Sprite</option>
                                                        <option value="ribbon">Ribbon</option>
                                                        <option value="beam">Beam</option>
                                                        <option value="mesh">3D Mesh</option>
                                                    </select>
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Material</span>
                                                    <select class="pc-select" :value="state.editor.emitter.material" @change="setEmField('material', $event.target.value)">
                                                        <option v-for="mk in state.editor.materialKeys" :key="mk" :value="mk">{{ mk }}</option>
                                                    </select>
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Max Particles</span>
                                                    <input class="pc-input" type="number" step="4" min="1" :value="state.editor.emitter.max_particles" @change="setEmField('max_particles', $event.target.value, true)" />
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Duration (s)</span>
                                                    <input class="pc-input" type="number" step="0.1" min="0.05" :value="state.editor.emitter.duration" @change="setEmField('duration', $event.target.value, true)" />
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Lifetime (s)</span>
                                                    <input class="pc-input" type="number" step="0.1" min="0.05" :value="state.editor.emitter.lifetime" @change="setEmField('lifetime', $event.target.value, true)" />
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Width</span>
                                                    <input class="pc-input" type="number" step="0.05" min="0.01" :value="state.editor.emitter.width" @change="setEmField('width', $event.target.value, true)" />
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Height</span>
                                                    <input class="pc-input" type="number" step="0.05" min="0.01" :value="state.editor.emitter.height" @change="setEmField('height', $event.target.value, true)" />
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Start Speed</span>
                                                    <input class="pc-input" type="number" step="0.2" :value="state.editor.emitter.start_speed" @change="setEmField('start_speed', $event.target.value, true)" />
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Spin (rad/s)</span>
                                                    <input class="pc-input" type="number" step="0.2" :value="state.editor.emitter.angular_velocity" @change="setEmField('angular_velocity', $event.target.value, true)" />
                                                </div>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Start Color & Alpha</span>
                                                <div class="pc-color-row">
                                                    <input class="pc-color-swatch" type="color" :value="state.editor.emitter.startColorHex" @input="setEmStartColor($event.target.value, state.editor.emitter.startColorAlpha)" />
                                                    <input class="pc-input" style="width:62px;" type="number" step="0.05" min="0" max="1" :value="state.editor.emitter.startColorAlpha" @change="setEmStartColor(state.editor.emitter.startColorHex, $event.target.value)" />
                                                    <span class="pc-label">Sort</span>
                                                    <input class="pc-input" style="width:48px;" type="number" step="1" :value="state.editor.emitter.sort_order" @change="setEmField('sort_order', $event.target.value, true)" />
                                                </div>
                                            </div>
                                            <div class="pc-grid-2">
                                                <label class="pc-check"><input type="checkbox" :checked="state.editor.emitter.loop" @change="setEmField('loop', $event.target.checked)" />Loop</label>
                                                <label class="pc-check"><input type="checkbox" :checked="state.editor.emitter.local_space" @change="setEmField('local_space', $event.target.checked)" />Local Space</label>
                                                <label class="pc-check"><input type="checkbox" :checked="state.editor.emitter.stretched_billboard" @change="setEmField('stretched_billboard', $event.target.checked)" />Stretched</label>
                                                <label class="pc-check"><input type="checkbox" :checked="state.editor.emitter.scale_size_with_owner" @change="setEmField('scale_size_with_owner', $event.target.checked)" />Scale w/ Owner</label>
                                            </div>
                                        </div>
                                    </div>

                                    <!-- Module 2: Emission & Bursts -->
                                    <div class="pc-mod">
                                        <div class="pc-mod-head" @click="toggleMod('emission')">
                                            <i class="material-icons">{{ state.openModules.emission ? 'expand_more' : 'chevron_right' }}</i>
                                            <span class="pc-mod-title">Emission · 发射率与爆发</span>
                                            <span class="pc-chip">{{ state.editor.emitter.rate }}/s · {{ state.editor.emitter.bursts.length }}B</span>
                                        </div>
                                        <div v-if="state.openModules.emission" class="pc-mod-body">
                                            <div class="pc-grid-2">
                                                <div class="pc-field">
                                                    <span class="pc-label">Rate Over Time (/s)</span>
                                                    <input class="pc-input" type="number" step="2" min="0" :value="state.editor.emitter.rate" @change="setEmField('rate', $event.target.value, true)" />
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Delay (s)</span>
                                                    <input class="pc-input" type="number" step="0.1" min="0" :value="state.editor.emitter.delay" @change="setEmField('delay', $event.target.value, true)" />
                                                </div>
                                            </div>
                                            <div class="pc-field-row">
                                                <span class="pc-label">Bursts (Time / Min / Max / Cycles)</span>
                                                <span class="pc-action-btn" style="height:20px;font-size:10.5px;" @click="addBurst">+ Burst</span>
                                            </div>
                                            <div v-for="(b, bi) in state.editor.emitter.bursts" :key="bi" class="pc-mini-row">
                                                <input class="pc-input" type="number" step="0.1" :value="b.time" @change="setBurstField(bi, 'time', $event.target.value)" title="Time (s)" />
                                                <input class="pc-input" type="number" step="1" :value="b.min" @change="setBurstField(bi, 'min', $event.target.value)" title="Min" />
                                                <input class="pc-input" type="number" step="1" :value="b.max" @change="setBurstField(bi, 'max', $event.target.value)" title="Max" />
                                                <input class="pc-input" type="number" step="1" :value="b.cycles" @change="setBurstField(bi, 'cycles', $event.target.value)" title="Cycles" />
                                                <span class="pc-row-btn" @click="removeBurst(bi)"><i class="material-icons">close</i></span>
                                            </div>
                                        </div>
                                    </div>

                                    <!-- Module 3: Size & Color Over Life (Interactive Curve & Gradient!) -->
                                    <div class="pc-mod">
                                        <div class="pc-mod-head" @click="toggleMod('curves')">
                                            <i class="material-icons">{{ state.openModules.curves ? 'expand_more' : 'chevron_right' }}</i>
                                            <span class="pc-mod-title">Lifetime · 大小曲线与颜色渐变</span>
                                        </div>
                                        <div v-if="state.openModules.curves" class="pc-mod-body">
                                            <div class="pc-field">
                                                <span class="pc-label">Size Over Life (Click to edit curve)</span>
                                                <div class="pc-curve-btn" @click="editSizeCurve">
                                                    <svg viewBox="0 0 100 22" preserveAspectRatio="none">
                                                        <path :d="state.editor.emitter.sizeCurvePath" fill="none" stroke="#38bdf8" stroke-width="1.8" />
                                                    </svg>
                                                    <i class="material-icons" style="font-size:14px;color:var(--color-subtle_text);">show_chart</i>
                                                </div>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Color Over Life (Click to edit gradient)</span>
                                                <div class="pc-grad-btn" @click="editColorGradient">
                                                    <div class="pc-grad-fill" :style="{background: state.editor.emitter.colorGradientCss}"></div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    <!-- Module 4: Shape & Unity Transform -->
                                    <div class="pc-mod">
                                        <div class="pc-mod-head" @click="toggleMod('shape')">
                                            <i class="material-icons">{{ state.openModules.shape ? 'expand_more' : 'chevron_right' }}</i>
                                            <span class="pc-mod-title">Shape · 发射形状与空间</span>
                                            <span class="pc-chip">{{ state.editor.emitter.shapeType }}</span>
                                        </div>
                                        <div v-if="state.openModules.shape" class="pc-mod-body">
                                            <div class="pc-grid-2">
                                                <div class="pc-field">
                                                    <span class="pc-label">Shape Type</span>
                                                    <select class="pc-select" :value="state.editor.emitter.shapeType" @change="setShapeField('type', $event.target.value)">
                                                        <option value="point">Point</option>
                                                        <option value="sphere">Sphere</option>
                                                        <option value="hemisphere">Hemisphere</option>
                                                        <option value="box">Box</option>
                                                        <option value="cone">Cone</option>
                                                        <option value="circle">Circle / Ring</option>
                                                        <option value="cylinder">Cylinder</option>
                                                    </select>
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Radius / Angle</span>
                                                    <div style="display:flex;gap:3px;">
                                                        <input class="pc-input" type="number" step="0.1" :value="state.editor.emitter.shapeRadius" @change="setShapeField('radius', $event.target.value, true)" title="Radius" />
                                                        <input class="pc-input" type="number" step="5" :value="state.editor.emitter.shapeAngle" @change="setShapeField('angle', $event.target.value, true)" title="Cone Angle" />
                                                    </div>
                                                </div>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Shape Size (X / Y / Z)</span>
                                                <div class="pc-vec3">
                                                    <input class="pc-input" type="number" step="0.1" :value="state.editor.emitter.shapeSize[0]" @change="setShapeVec('size', 0, $event.target.value)" />
                                                    <input class="pc-input" type="number" step="0.1" :value="state.editor.emitter.shapeSize[1]" @change="setShapeVec('size', 1, $event.target.value)" />
                                                    <input class="pc-input" type="number" step="0.1" :value="state.editor.emitter.shapeSize[2]" @change="setShapeVec('size', 2, $event.target.value)" />
                                                </div>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Emitter Offset (X / Y / Z)</span>
                                                <div class="pc-vec3">
                                                    <input class="pc-input" type="number" step="0.2" :value="state.editor.emitter.unityPos[0]" @change="setShapeVec('unityPos', 0, $event.target.value)" />
                                                    <input class="pc-input" type="number" step="0.2" :value="state.editor.emitter.unityPos[1]" @change="setShapeVec('unityPos', 1, $event.target.value)" />
                                                    <input class="pc-input" type="number" step="0.2" :value="state.editor.emitter.unityPos[2]" @change="setShapeVec('unityPos', 2, $event.target.value)" />
                                                </div>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Emitter Rotation Euler° (X / Y / Z)</span>
                                                <div class="pc-vec3">
                                                    <input class="pc-input" type="number" step="5" :value="state.editor.emitter.unityRotDeg[0]" @change="setShapeVec('unityRot', 0, $event.target.value)" />
                                                    <input class="pc-input" type="number" step="5" :value="state.editor.emitter.unityRotDeg[1]" @change="setShapeVec('unityRot', 1, $event.target.value)" />
                                                    <input class="pc-input" type="number" step="5" :value="state.editor.emitter.unityRotDeg[2]" @change="setShapeVec('unityRot', 2, $event.target.value)" />
                                                </div>
                                            </div>
                                            <label class="pc-check"><input type="checkbox" :checked="state.editor.emitter.shapeSurface" @change="setShapeField('surface', $event.target.checked)" />Emit From Shell Surface</label>
                                        </div>
                                    </div>

                                    <!-- Module 5: Velocity, Force, Drag & Noise -->
                                    <div class="pc-mod">
                                        <div class="pc-mod-head" @click="toggleMod('motion')">
                                            <i class="material-icons">{{ state.openModules.motion ? 'expand_more' : 'chevron_right' }}</i>
                                            <span class="pc-mod-title">Physics · 速度/重力/阻力/噪点</span>
                                        </div>
                                        <div v-if="state.openModules.motion" class="pc-mod-body">
                                            <div class="pc-field">
                                                <span class="pc-label">Acceleration / Gravity (X / Y / Z)</span>
                                                <div class="pc-vec3">
                                                    <input class="pc-input" type="number" step="0.5" :value="state.editor.emitter.accel[0]" @change="setEmVec('acceleration', 0, $event.target.value)" />
                                                    <input class="pc-input" type="number" step="0.5" :value="state.editor.emitter.accel[1]" @change="setEmVec('acceleration', 1, $event.target.value)" />
                                                    <input class="pc-input" type="number" step="0.5" :value="state.editor.emitter.accel[2]" @change="setEmVec('acceleration', 2, $event.target.value)" />
                                                </div>
                                            </div>
                                            <div class="pc-grid-2">
                                                <div class="pc-field">
                                                    <span class="pc-label">Drag</span>
                                                    <input class="pc-input" type="number" step="0.1" min="0" :value="state.editor.emitter.drag" @change="setEmField('drag', $event.target.value, true)" />
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Noise Freq</span>
                                                    <input class="pc-input" type="number" step="0.2" min="0" :value="state.editor.emitter.noiseFreq" @change="setEmField('noise_frequency', $event.target.value, true)" />
                                                </div>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Noise Turbulence (X / Y / Z)</span>
                                                <div class="pc-vec3">
                                                    <input class="pc-input" type="number" step="0.2" :value="state.editor.emitter.noiseStr[0]" @change="setEmVec('noise_strength', 0, $event.target.value)" />
                                                    <input class="pc-input" type="number" step="0.2" :value="state.editor.emitter.noiseStr[1]" @change="setEmVec('noise_strength', 1, $event.target.value)" />
                                                    <input class="pc-input" type="number" step="0.2" :value="state.editor.emitter.noiseStr[2]" @change="setEmVec('noise_strength', 2, $event.target.value)" />
                                                </div>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Velocity Over Life Curves</span>
                                                <div class="pc-vec3">
                                                    <span class="pc-action-btn" @click="editVec3Curve('velocity_over_life', 0, 'Vel X')">Vel X</span>
                                                    <span class="pc-action-btn" @click="editVec3Curve('velocity_over_life', 1, 'Vel Y')">Vel Y</span>
                                                    <span class="pc-action-btn" @click="editVec3Curve('velocity_over_life', 2, 'Vel Z')">Vel Z</span>
                                                </div>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Force Over Life Curves</span>
                                                <div class="pc-vec3">
                                                    <span class="pc-action-btn" @click="editVec3Curve('force_over_life', 0, 'Force X')">Frc X</span>
                                                    <span class="pc-action-btn" @click="editVec3Curve('force_over_life', 1, 'Force Y')">Frc Y</span>
                                                    <span class="pc-action-btn" @click="editVec3Curve('force_over_life', 2, 'Force Z')">Frc Z</span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    <!-- Module 6: Renderer Specifics & Collision -->
                                    <div class="pc-mod">
                                        <div class="pc-mod-head" @click="toggleMod('renderer')">
                                            <i class="material-icons">{{ state.openModules.renderer ? 'expand_more' : 'chevron_right' }}</i>
                                            <span class="pc-mod-title">Renderer & Collision · 图集/网格/碰撞</span>
                                        </div>
                                        <div v-if="state.openModules.renderer" class="pc-mod-body">
                                            <div v-if="state.editor.emitter.renderer === 'sprite'" class="pc-grid-2">
                                                <div class="pc-field">
                                                    <span class="pc-label">Atlas Cols</span>
                                                    <input class="pc-input" type="number" min="1" step="1" :value="state.editor.emitter.atlasCols" @change="setEmField('atlas_columns', $event.target.value, true)" />
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Atlas Rows</span>
                                                    <input class="pc-input" type="number" min="1" step="1" :value="state.editor.emitter.atlasRows" @change="setEmField('atlas_rows', $event.target.value, true)" />
                                                </div>
                                            </div>
                                            <div v-else-if="state.editor.emitter.renderer === 'mesh'" class="pc-field">
                                                <span class="pc-label">.lfmesh Asset Ref</span>
                                                <input class="pc-input" :value="state.editor.emitter.meshAsset" @change="setEmMeshAsset($event.target.value)" />
                                            </div>
                                            <div v-else-if="state.editor.emitter.renderer === 'beam'" class="pc-grid-2">
                                                <div class="pc-field">
                                                    <span class="pc-label">Beam Length</span>
                                                    <input class="pc-input" type="number" step="0.2" :value="state.editor.emitter.beamLength" @change="setEmField('beam_length', $event.target.value, true)" />
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Beam Noise</span>
                                                    <input class="pc-input" type="number" step="0.02" :value="state.editor.emitter.beamNoise" @change="setEmField('beam_noise', $event.target.value, true)" />
                                                </div>
                                            </div>
                                            <label class="pc-check"><input type="checkbox" :checked="state.editor.emitter.collisionEnabled" @change="setCollisionField('enabled', $event.target.checked, true)" />Ground / Block Collision</label>
                                            <div v-if="state.editor.emitter.collisionEnabled" class="pc-grid-2">
                                                <div class="pc-field">
                                                    <span class="pc-label">Bounce</span>
                                                    <input class="pc-input" type="number" step="0.05" min="0" max="1" :value="state.editor.emitter.collisionBounce" @change="setCollisionField('bounce', $event.target.value)" />
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Dampen</span>
                                                    <input class="pc-input" type="number" step="0.05" min="0" max="1" :value="state.editor.emitter.collisionDampen" @change="setCollisionField('dampen', $event.target.value)" />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </template>
                            </template>

                            <!-- SNOWSTORM / BEDROCK VISUAL EDITOR -->
                            <template v-else-if="state.editor.format === 'bedrock_snowstorm' && state.editor.snowstorm">
                                <div class="pc-group-label">
                                    <span>{{ state.editor.snowstorm.identifier }}</span>
                                    <span class="pc-chip accent">Snowstorm</span>
                                </div>
                                <div class="pc-mod">
                                    <div class="pc-mod-head"><i class="material-icons">grain</i><span class="pc-mod-title">Material & Billboard</span></div>
                                    <div class="pc-mod-body">
                                        <div class="pc-grid-2">
                                            <div class="pc-field">
                                                <span class="pc-label">Material</span>
                                                <select class="pc-select" :value="state.editor.snowstorm.material" @change="setSnowstormEdit({material: $event.target.value})">
                                                    <option v-for="m in state.editor.snowstormMaterials" :key="m" :value="m">{{ m }}</option>
                                                </select>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Facing Mode</span>
                                                <select class="pc-select" :value="state.editor.snowstorm.facingCameraMode" @change="setSnowstormEdit({facingCameraMode: $event.target.value})">
                                                    <option v-for="fm in state.editor.snowstormFacingModes" :key="fm" :value="fm">{{ fm }}</option>
                                                </select>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Spawn Rate</span>
                                                <input class="pc-input" type="number" step="2" :value="state.editor.snowstorm.spawnRate" @change="setSnowstormEdit({spawnRate: Number($event.target.value)})" />
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Max Particles</span>
                                                <input class="pc-input" type="number" step="4" :value="state.editor.snowstorm.maxParticles" @change="setSnowstormEdit({maxParticles: Number($event.target.value)})" />
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Active Time</span>
                                                <input class="pc-input" type="number" step="0.1" :value="state.editor.snowstorm.activeTime" @change="setSnowstormEdit({activeTime: Number($event.target.value)})" />
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Max Lifetime</span>
                                                <input class="pc-input" type="number" step="0.1" :value="state.editor.snowstorm.maxLifetime" @change="setSnowstormEdit({maxLifetime: Number($event.target.value)})" />
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Width</span>
                                                <input class="pc-input" type="number" step="0.05" :value="state.editor.snowstorm.size[0]" @change="setSnowstormEdit({size: [Number($event.target.value), state.editor.snowstorm.size[1]]})" />
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Height</span>
                                                <input class="pc-input" type="number" step="0.05" :value="state.editor.snowstorm.size[1]" @change="setSnowstormEdit({size: [state.editor.snowstorm.size[0], Number($event.target.value)]})" />
                                            </div>
                                        </div>
                                        <div class="pc-grid-2">
                                            <label class="pc-check"><input type="checkbox" :checked="state.editor.snowstorm.localPosition" @change="setSnowstormEdit({localPosition: $event.target.checked})" />Local Position</label>
                                            <label class="pc-check"><input type="checkbox" :checked="state.editor.snowstorm.localRotation" @change="setSnowstormEdit({localRotation: $event.target.checked})" />Local Rotation</label>
                                            <label class="pc-check"><input type="checkbox" :checked="state.editor.snowstorm.flipbookEnabled" @change="setSnowstormEdit({flipbookEnabled: $event.target.checked})" />Flipbook</label>
                                            <label class="pc-check" v-if="state.editor.snowstorm.flipbookEnabled"><input type="checkbox" :checked="state.editor.snowstorm.flipbookStretch" @change="setSnowstormEdit({flipbookStretch: $event.target.checked})" />Stretch Life</label>
                                        </div>
                                    </div>
                                </div>
                            </template>

                            <!-- PHOTON .FX LOSSLESS NBT VISUAL EDITOR -->
                            <template v-else-if="state.editor.format === 'photon_fx' && state.editor.photonObj">
                                <div class="pc-pill-strip">
                                    <span v-for="po in state.editor.photonObjects" :key="po.index"
                                          class="pc-pill" :class="{active: po.index === state.editor.selectedEmitterIdx}"
                                          @click="selectEmitter(po.index)">{{ po.name }}</span>
                                </div>
                                <div class="pc-mod">
                                    <div class="pc-mod-head"><i class="material-icons">blur_on</i><span class="pc-mod-title">Photon NBT Emitter (Lossless)</span></div>
                                    <div class="pc-mod-body">
                                        <div class="pc-grid-2">
                                            <div class="pc-field">
                                                <span class="pc-label">Name</span>
                                                <input class="pc-input" :value="state.editor.photonObj.name" @change="setPhotonEdit({name: $event.target.value})" />
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Blend</span>
                                                <select class="pc-select" :value="state.editor.photonObj.blend" @change="setPhotonEdit({blend: $event.target.value})">
                                                    <option value="alpha">Alpha</option>
                                                    <option value="additive">Additive</option>
                                                    <option value="opaque">Opaque</option>
                                                </select>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Rate (/s)</span>
                                                <input class="pc-input" type="number" step="2" :value="state.editor.photonObj.emissionRatePerSec" @change="setPhotonEdit({emissionRatePerSec: Number($event.target.value)})" />
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Life (s)</span>
                                                <input class="pc-input" type="number" step="0.1" :value="state.editor.photonObj.lifeSec" @change="setPhotonEdit({lifeSec: Number($event.target.value)})" />
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Start Speed</span>
                                                <input class="pc-input" type="number" step="0.2" :value="state.editor.photonObj.startSpeed" @change="setPhotonEdit({startSpeed: Number($event.target.value)})" />
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Start Size</span>
                                                <input class="pc-input" type="number" step="0.05" :value="state.editor.photonObj.startSize" @change="setPhotonEdit({startSize: Number($event.target.value)})" />
                                            </div>
                                        </div>
                                        <div class="pc-field">
                                            <span class="pc-label">Start Color</span>
                                            <input class="pc-color-swatch" type="color" :value="state.editor.photonObj.colorHex" @input="setPhotonEdit({color: [...KilaMaterialCompiler.hexToRgb01($event.target.value), 1]})" />
                                        </div>
                                        <div class="pc-grid-2">
                                            <label class="pc-check"><input type="checkbox" :checked="state.editor.photonObj.looping" @change="setPhotonEdit({looping: $event.target.checked})" />Looping</label>
                                            <label class="pc-check"><input type="checkbox" :checked="state.editor.photonObj.localSpace" @change="setPhotonEdit({localSpace: $event.target.checked})" />Local Space</label>
                                        </div>
                                    </div>
                                </div>
                            </template>

                            <!-- KBR 3D PARTICLE VISUAL EDITOR -->
                            <template v-else-if="state.editor.format === 'kbr_3d_particle' && state.editor.kbr">
                                <div class="pc-mod">
                                    <div class="pc-mod-head"><i class="material-icons">view_in_ar</i><span class="pc-mod-title">KBR 3D Model & Physics</span></div>
                                    <div class="pc-mod-body">
                                        <div class="pc-grid-2">
                                            <div class="pc-field">
                                                <span class="pc-label">Model Variant</span>
                                                <select class="pc-select" :value="state.editor.kbr.variant" @change="setKbrEdit('variant', $event.target.value)">
                                                    <option value="geckolib">GeckoLib</option>
                                                    <option value="geometry">Vanilla Geometry</option>
                                                    <option value="poly_mesh">Poly Mesh</option>
                                                    <option value="hardcode">Hardcode</option>
                                                </select>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Material</span>
                                                <select class="pc-select" :value="state.editor.kbr.material" @change="setKbrEdit('material', $event.target.value)">
                                                    <option value="solid">Solid</option>
                                                    <option value="cutout">Cutout</option>
                                                    <option value="cutout_mipped">Cutout Mipped</option>
                                                    <option value="translucent">Translucent</option>
                                                </select>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Spawn Rate</span>
                                                <input class="pc-input" type="number" step="2" :value="state.editor.kbr.spawnRate" @change="setKbrEdit('spawnRate', $event.target.value)" />
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Max Lifetime</span>
                                                <input class="pc-input" type="number" step="0.1" :value="state.editor.kbr.maxLifetime" @change="setKbrEdit('maxLifetime', $event.target.value)" />
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Initial Speed</span>
                                                <input class="pc-input" type="number" step="0.2" :value="state.editor.kbr.initialSpeed" @change="setKbrEdit('initialSpeed', $event.target.value)" />
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Gravity Y</span>
                                                <input class="pc-input" type="number" step="0.5" :value="state.editor.kbr.gravity" @change="setKbrEdit('gravity', $event.target.value)" />
                                            </div>
                                        </div>
                                        <label class="pc-check"><input type="checkbox" :checked="state.editor.kbr.doubleSided" @change="setKbrEdit('doubleSided', $event.target.checked)" />Double Sided</label>
                                        <div v-if="state.editor.kbr.mismatchReason" class="pc-card missing" style="margin-top:6px;cursor:default;">
                                            <div class="pc-avatar" style="background:rgba(248,113,113,0.2);color:#fca5a5;"><i class="material-icons">warning</i></div>
                                            <div class="pc-info">
                                                <div class="pc-name" style="color:#fca5a5;">Model Variant Mismatch</div>
                                                <div class="pc-sub" style="white-space:normal;line-height:1.35;">{{ state.editor.kbr.mismatchReason }}</div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </template>
                        </div>

                        <!-- TAB 3: Materials, KilaMaterial Composer, KilaGraph & Scene Attachments -->
                        <div v-else class="pc-body">
                            <div v-if="!state.editor || state.editor.format !== 'lumenfx_json'" class="pc-empty-box">
                                <div>{{ t('panel_mat_lumenfx_hint') }}</div>
                                <div style="margin-top:8px;">
                                    <span class="pc-action-btn" @click="openRawInspector"><i class="material-icons">code</i>{{ t('panel_ctx_raw_json') }}</span>
                                </div>
                            </div>

                            <template v-else>
                                <!-- Material Switcher -->
                                <div class="pc-pill-strip">
                                    <span v-for="mk in state.editor.materialKeys" :key="mk"
                                          class="pc-pill" :class="{active: mk === state.editor.selectedMaterialKey}"
                                          @click="selectMaterial(mk)">{{ mk }}</span>
                                    <span class="pc-tool" title="New Material" @click="addMaterial"><i class="material-icons">add</i></span>
                                    <span v-if="state.editor.materialKeys.length > 1" class="pc-tool warn" title="Delete Material" @click="deleteMaterial"><i class="material-icons">delete_outline</i></span>
                                </div>

                                <template v-if="state.editor.material">
                                    <!-- KilaGraph & GLSL Launch Bar -->
                                    <div style="display:flex;gap:4px;">
                                        <span class="pc-action-btn primary" style="flex:1;" @click="openShaderGraph">
                                            <i class="material-icons">account_tree</i><span>{{ t('panel_btn_open_kilagraph') }}</span>
                                        </span>
                                        <span class="pc-action-btn" @click="openGlslCodeEditor">
                                            <i class="material-icons">code</i><span>GLSL</span>
                                        </span>
                                    </div>

                                    <!-- Render State Module -->
                                    <div class="pc-mod">
                                        <div class="pc-mod-head" @click="toggleMod('matState')">
                                            <i class="material-icons">{{ state.openModules.matState ? 'expand_more' : 'chevron_right' }}</i>
                                            <span class="pc-mod-title">Render State · 渲染与贴图</span>
                                            <span class="pc-chip accent">{{ state.editor.material.blend }}</span>
                                        </div>
                                        <div v-if="state.openModules.matState" class="pc-mod-body">
                                            <div class="pc-grid-2">
                                                <div class="pc-field">
                                                    <span class="pc-label">Blend Mode</span>
                                                    <select class="pc-select" :value="state.editor.material.blend" @change="setMatField('blend', $event.target.value)">
                                                        <option value="alpha">Alpha</option>
                                                        <option value="additive">Additive</option>
                                                        <option value="premultiplied">Premultiplied</option>
                                                        <option value="multiply">Multiply</option>
                                                        <option value="opaque">Opaque</option>
                                                        <option value="subtract">Subtract</option>
                                                    </select>
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Emissive Scale</span>
                                                    <input class="pc-input" type="number" step="0.1" min="0" :value="state.editor.material.emissive_scale" @change="setMatField('emissive_scale', $event.target.value, 'num')" />
                                                </div>
                                            </div>
                                            <div class="pc-field">
                                                <span class="pc-label">Texture (Sampler0)</span>
                                                <div style="display:flex;gap:4px;">
                                                    <input class="pc-input" :value="state.editor.material.sampler0" @change="setMatSampler0($event.target.value)" placeholder="namespace:textures/vfx/..." />
                                                    <span class="pc-action-btn" style="height:22px;" @click="browseMatTexture" title="Pick PNG"><i class="material-icons">image</i></span>
                                                </div>
                                            </div>
                                            <div class="pc-grid-2">
                                                <label class="pc-check"><input type="checkbox" :checked="state.editor.material.hdr" @change="setMatField('hdr', $event.target.checked, 'bool')" />HDR Bloom</label>
                                                <label class="pc-check"><input type="checkbox" :checked="state.editor.material.depth_write" @change="setMatField('depth_write', $event.target.checked, 'bool')" />Depth Write</label>
                                                <label class="pc-check"><input type="checkbox" :checked="state.editor.material.cull" @change="setMatField('cull', $event.target.checked, 'bool')" />Backface Cull</label>
                                                <label class="pc-check"><input type="checkbox" :checked="state.editor.material.soft_particles" @change="setMatField('soft_particles', $event.target.checked, 'bool')" />Soft Particles</label>
                                            </div>
                                        </div>
                                    </div>

                                    <!-- KilaMaterial Modular Composer (Real-Time GLSL Codegen!) -->
                                    <div class="pc-mod">
                                        <div class="pc-mod-head" @click="toggleMod('kilaComposer')">
                                            <i class="material-icons">{{ state.openModules.kilaComposer ? 'expand_more' : 'chevron_right' }}</i>
                                            <span class="pc-mod-title">KilaMaterial · 模块化着色器合成</span>
                                            <span v-if="state.editor.material.kila.enabled" class="pc-chip ok">ON</span>
                                        </div>
                                        <div v-if="state.openModules.kilaComposer" class="pc-mod-body">
                                            <div class="pc-grid-2">
                                                <div class="pc-field">
                                                    <span class="pc-label">Base Tint & HDR</span>
                                                    <div class="pc-color-row">
                                                        <input class="pc-color-swatch" type="color" :value="state.editor.material.kila.baseColor" @input="updateKilaModule('root', 'baseColor', $event.target.value, 'str')" />
                                                        <input class="pc-input" type="number" step="0.1" :value="state.editor.material.kila.hdrBoost" @change="updateKilaModule('root', 'hdrBoost', $event.target.value, 'num')" />
                                                    </div>
                                                </div>
                                                <div class="pc-field">
                                                    <span class="pc-label">Options</span>
                                                    <label class="pc-check" style="margin-top:3px;"><input type="checkbox" :checked="state.editor.material.kila.useTexture" @change="updateKilaModule('root', 'useTexture', $event.target.checked, 'bool')" />Multiply uTex</label>
                                                </div>
                                            </div>

                                            <!-- Kila UV Effects -->
                                            <label class="pc-check"><input type="checkbox" :checked="state.editor.material.kila.uvEffects.enabled" @change="updateKilaModule('uvEffects', 'enabled', $event.target.checked, 'bool')" /><strong>UV Effects</strong> (Twirl / Scroll / Wave)</label>
                                            <div v-if="state.editor.material.kila.uvEffects.enabled" class="pc-grid-2">
                                                <div class="pc-field"><span class="pc-label">Twirl</span><input class="pc-input" type="number" step="0.5" :value="state.editor.material.kila.uvEffects.twirl" @change="updateKilaModule('uvEffects', 'twirl', $event.target.value)" /></div>
                                                <div class="pc-field"><span class="pc-label">Scroll V</span><input class="pc-input" type="number" step="0.1" :value="state.editor.material.kila.uvEffects.scrollV" @change="updateKilaModule('uvEffects', 'scrollV', $event.target.value)" /></div>
                                            </div>

                                            <!-- Kila Distortion -->
                                            <label class="pc-check"><input type="checkbox" :checked="state.editor.material.kila.distortion.enabled" @change="updateKilaModule('distortion', 'enabled', $event.target.checked, 'bool')" /><strong>UV Distortion</strong> (Noise Flow)</label>
                                            <div v-if="state.editor.material.kila.distortion.enabled" class="pc-grid-2">
                                                <div class="pc-field"><span class="pc-label">Strength</span><input class="pc-input" type="number" step="0.02" :value="state.editor.material.kila.distortion.strength" @change="updateKilaModule('distortion', 'strength', $event.target.value)" /></div>
                                                <div class="pc-field"><span class="pc-label">Scale</span><input class="pc-input" type="number" step="0.5" :value="state.editor.material.kila.distortion.scale" @change="updateKilaModule('distortion', 'scale', $event.target.value)" /></div>
                                            </div>

                                            <!-- Kila Dissolve -->
                                            <label class="pc-check"><input type="checkbox" :checked="state.editor.material.kila.dissolve.enabled" @change="updateKilaModule('dissolve', 'enabled', $event.target.checked, 'bool')" /><strong>Dissolve</strong> (Burn Edge)</label>
                                            <div v-if="state.editor.material.kila.dissolve.enabled" class="pc-grid-2">
                                                <div class="pc-field"><span class="pc-label">Progress</span><input class="pc-input" type="number" step="0.05" min="0" max="1" :value="state.editor.material.kila.dissolve.progress" @change="updateKilaModule('dissolve', 'progress', $event.target.value)" /></div>
                                                <div class="pc-field"><span class="pc-label">Edge Color</span><input class="pc-color-swatch" type="color" :value="state.editor.material.kila.dissolve.edgeColor" @input="updateKilaModule('dissolve', 'edgeColor', $event.target.value, 'str')" /></div>
                                            </div>

                                            <!-- Kila Fresnel -->
                                            <label class="pc-check"><input type="checkbox" :checked="state.editor.material.kila.fresnel.enabled" @change="updateKilaModule('fresnel', 'enabled', $event.target.checked, 'bool')" /><strong>Fresnel</strong> (Rim Glow)</label>
                                            <div v-if="state.editor.material.kila.fresnel.enabled" class="pc-grid-2">
                                                <div class="pc-field"><span class="pc-label">Power</span><input class="pc-input" type="number" step="0.2" :value="state.editor.material.kila.fresnel.power" @change="updateKilaModule('fresnel', 'power', $event.target.value)" /></div>
                                                <div class="pc-field"><span class="pc-label">Rim Color</span><input class="pc-color-swatch" type="color" :value="state.editor.material.kila.fresnel.color" @input="updateKilaModule('fresnel', 'color', $event.target.value, 'str')" /></div>
                                            </div>

                                            <!-- Kila Ramp & Scanline -->
                                            <div class="pc-field-row">
                                                <label class="pc-check"><input type="checkbox" :checked="state.editor.material.kila.ramp.enabled" @change="updateKilaModule('ramp', 'enabled', $event.target.checked, 'bool')" /><strong>Color Ramp</strong></label>
                                                <span class="pc-action-btn" style="height:20px;font-size:10.5px;" @click="editKilaRamp">Edit Ramp</span>
                                            </div>
                                            <label class="pc-check"><input type="checkbox" :checked="state.editor.material.kila.scanline.enabled" @change="updateKilaModule('scanline', 'enabled', $event.target.checked, 'bool')" /><strong>Hologram Scanline</strong></label>
                                        </div>
                                    </div>
                                </template>

                                <!-- Scene Attachments (Lights / Volumes / Decals) -->
                                <div class="pc-mod">
                                    <div class="pc-mod-head" @click="toggleMod('attachments')">
                                        <i class="material-icons">{{ state.openModules.attachments ? 'expand_more' : 'chevron_right' }}</i>
                                        <span class="pc-mod-title">Attachments · 光源/体积雾/贴花</span>
                                        <span class="pc-chip">{{ state.editor.lights.length + state.editor.volumes.length + state.editor.decals.length }}</span>
                                    </div>
                                    <div v-if="state.openModules.attachments" class="pc-mod-body">
                                        <div style="display:flex;gap:4px;">
                                            <span class="pc-action-btn" style="flex:1;" @click="addLight">+ Light</span>
                                            <span class="pc-action-btn" style="flex:1;" @click="addVolume">+ Volume</span>
                                            <span class="pc-action-btn" style="flex:1;" @click="addDecal">+ Decal</span>
                                        </div>
                                        <div v-for="lt in state.editor.lights" :key="'l'+lt.idx" class="pc-mini-row">
                                            <span class="pc-chip accent">L</span>
                                            <input class="pc-color-swatch" style="width:20px;height:18px;" type="color" :value="lt.colorHex" @input="setLightField(lt.idx, 'color', $event.target.value)" />
                                            <input class="pc-input" type="number" step="0.5" :value="lt.radius" @change="setLightField(lt.idx, 'radius', $event.target.value)" title="Radius" />
                                            <input class="pc-input" type="number" step="0.1" :value="lt.intensity" @change="setLightField(lt.idx, 'intensity', $event.target.value)" title="Intensity" />
                                            <span class="pc-row-btn" @click="removeAttachment('lights', lt.idx)"><i class="material-icons">close</i></span>
                                        </div>
                                        <div v-for="vol in state.editor.volumes" :key="'v'+vol.idx" class="pc-mini-row">
                                            <span class="pc-chip">V</span>
                                            <input class="pc-color-swatch" style="width:20px;height:18px;" type="color" :value="vol.colorHex" @input="setVolumeField(vol.idx, 'color', $event.target.value)" />
                                            <input class="pc-input" type="number" step="0.02" :value="vol.density" @change="setVolumeField(vol.idx, 'density', $event.target.value)" title="Density" />
                                            <span class="pc-row-btn" @click="removeAttachment('volumes', vol.idx)"><i class="material-icons">close</i></span>
                                        </div>
                                        <div v-for="dec in state.editor.decals" :key="'d'+dec.idx" class="pc-mini-row">
                                            <span class="pc-chip">D</span>
                                            <span class="pc-sub" style="flex:1;">{{ dec.texture || 'ground_decal' }}</span>
                                            <span class="pc-row-btn" @click="removeAttachment('decals', dec.idx)"><i class="material-icons">close</i></span>
                                        </div>
                                    </div>
                                </div>
                            </template>
                        </div>

                        <!-- 24px Native Status Footer (aligned with AnimCue & PAL) -->
                        <div class="pc-footer">
                            <div class="pc-footer-left">
                                <span :title="'AnimCue: ' + (state.animCueStatus.available ? 'ON' : 'Standalone') + ' | PAL: ' + (state.palStatus.available ? 'ON' : 'Standalone')">
                                    <span class="pc-dot" :class="{on: state.missingCount === 0, warn: state.missingCount > 0}"></span>
                                    {{ state.liveParticles }}p · {{ state.compiledShaders }}sh
                                </span>
                                <span v-if="state.animCueStatus.available" class="pc-chip accent">AnimCue</span>
                                <span v-if="state.palStatus.available" class="pc-chip accent">PAL</span>
                            </div>
                            <span class="pc-chip" style="cursor:pointer;" :title="state.enhancedPreview ? t('panel_preview_enhanced') : t('panel_preview_native')" @click="onTogglePreview">
                                {{ state.enhancedPreview ? 'Unified' : 'Native' }}
                            </span>
                        </div>
                    </div>
                `
            }
        });

        const onRefreshEvent = () => refresh();
        Blockbench.on('select_project', onRefreshEvent);
        Blockbench.on('select_mode', onRefreshEvent);
        Blockbench.on('finished_edit', onRefreshEvent);
        cleanups.push(
            () => Blockbench.removeListener('select_project', onRefreshEvent),
            () => Blockbench.removeListener('select_mode', onRefreshEvent),
            () => Blockbench.removeListener('finished_edit', onRefreshEvent),
            () => {
                if (panel && typeof panel.delete === 'function') panel.delete();
                panel = null;
                vm = null;
                ParticleCueStyles.uninstall();
            }
        );

        return {
            delete() {
                while (cleanups.length) {
                    try { cleanups.pop()(); } catch (_err) {}
                }
            }
        };
    }

    return {
        register,
        refresh,
        setTab(tab) { uiState.activeTab = tab; refresh(); },
        selectAsset(assetId) { uiState.selectedAssetId = assetId; refresh(); },
        openShaderGraphForActiveMaterial
    };
})();
