const SnowstormEditor = (() => {
    const MATERIALS = ['particles_alpha', 'particles_opaque', 'particles_blend', 'particles_add'];
    const FACING_MODES = [
        'rotate_xyz',
        'rotate_y',
        'lookat_xyz',
        'lookat_y',
        'direction_x',
        'direction_y',
        'direction_z',
        'lookat_direction',
        'emitter_transform_xy',
        'emitter_transform_xz',
        'emitter_transform_yz'
    ];

    function extractEditableParams(rawText) {
        const meta = SnowstormParser.inspect(rawText);
        if (!meta || !meta.json?.particle_effect) return null;
        const pe = meta.json.particle_effect;
        const desc = pe.description || {};
        const render = desc.basic_render_parameters || {};
        const comps = pe.components || {};
        const localSpace = comps['minecraft:emitter_local_space'] || {};
        const steady = comps['minecraft:emitter_rate_steady'];
        const instant = comps['minecraft:emitter_rate_instant'];
        const lifeLoop = comps['minecraft:emitter_lifetime_looping'];
        const lifeOnce = comps['minecraft:emitter_lifetime_once'];
        const billboard = comps['minecraft:particle_appearance_billboard'] || {};
        const uv = billboard.uv || {};
        const flipbook = uv.flipbook || null;
        const pLife = comps['minecraft:particle_lifetime_expression'] || {};

        return {
            identifier: String(desc.identifier || ''),
            material: String(render.material || 'particles_alpha'),
            texture: String(render.texture || ''),
            rateMode: instant ? 'instant' : 'steady',
            spawnRate: Number(steady?.spawn_rate ?? instant?.num_particles ?? 12),
            maxParticles: Number(steady?.max_particles ?? 64),
            lifetimeMode: lifeOnce ? 'once' : 'looping',
            activeTime: Number(lifeLoop?.active_time ?? lifeOnce?.active_time ?? 2.0),
            maxLifetime: Number(pLife.max_lifetime ?? 1.0),
            localPosition: Boolean(localSpace.position),
            localRotation: Boolean(localSpace.rotation),
            facingCameraMode: String(billboard.facing_camera_mode || 'rotate_xyz'),
            size: Array.isArray(billboard.size) ? billboard.size.slice(0, 2) : [0.25, 0.25],
            flipbookEnabled: Boolean(flipbook),
            flipbookFps: Number(flipbook?.frames_per_second ?? 8),
            flipbookMaxFrame: Number(flipbook?.max_frame ?? 4),
            flipbookStretch: Boolean(flipbook?.stretch_to_lifetime),
            flipbookLoop: flipbook ? (flipbook.loop !== false) : true
        };
    }

    /**
     * Apply structured parameter edits back to Snowstorm JSON while preserving
     * all untouched components, curves, events, and unknown fields losslessly.
     */
    function applyEditsLossless(rawText, edits = {}) {
        const meta = SnowstormParser.inspect(rawText);
        if (!meta || !meta.json?.particle_effect) {
            throw new Error('Invalid Snowstorm particle JSON');
        }
        const doc = JSON.parse(JSON.stringify(meta.json));
        const pe = doc.particle_effect;
        if (!pe.description) pe.description = {};
        if (!pe.description.basic_render_parameters) pe.description.basic_render_parameters = {};
        if (!pe.components) pe.components = {};

        if (typeof edits.identifier === 'string' && edits.identifier.trim()) {
            pe.description.identifier = edits.identifier.trim();
        }
        if (typeof edits.material === 'string' && MATERIALS.includes(edits.material)) {
            pe.description.basic_render_parameters.material = edits.material;
        }
        if (typeof edits.texture === 'string') {
            pe.description.basic_render_parameters.texture = edits.texture.trim();
        }

        const comps = pe.components;
        if (typeof edits.localPosition === 'boolean' || typeof edits.localRotation === 'boolean') {
            const cur = comps['minecraft:emitter_local_space'] || {};
            comps['minecraft:emitter_local_space'] = {
                ...cur,
                position: edits.localPosition !== undefined ? Boolean(edits.localPosition) : Boolean(cur.position),
                rotation: edits.localRotation !== undefined ? Boolean(edits.localRotation) : Boolean(cur.rotation)
            };
        }

        if (edits.rateMode === 'instant') {
            delete comps['minecraft:emitter_rate_steady'];
            comps['minecraft:emitter_rate_instant'] = {
                ...(comps['minecraft:emitter_rate_instant'] || {}),
                num_particles: Math.max(1, Math.round(Number(edits.spawnRate) || 8))
            };
        } else if (edits.rateMode === 'steady' || edits.spawnRate !== undefined || edits.maxParticles !== undefined) {
            if (comps['minecraft:emitter_rate_instant'] && edits.rateMode !== 'steady') {
                if (edits.spawnRate !== undefined) {
                    comps['minecraft:emitter_rate_instant'].num_particles = Math.max(1, Math.round(Number(edits.spawnRate) || 8));
                }
            } else {
                delete comps['minecraft:emitter_rate_instant'];
                const cur = comps['minecraft:emitter_rate_steady'] || {};
                comps['minecraft:emitter_rate_steady'] = {
                    ...cur,
                    spawn_rate: edits.spawnRate !== undefined ? Math.max(0, Number(edits.spawnRate) || 0) : (cur.spawn_rate ?? 12),
                    max_particles: edits.maxParticles !== undefined ? Math.max(1, Math.round(Number(edits.maxParticles) || 64)) : (cur.max_particles ?? 64)
                };
            }
        }

        if (edits.lifetimeMode === 'once') {
            delete comps['minecraft:emitter_lifetime_looping'];
            comps['minecraft:emitter_lifetime_once'] = {
                ...(comps['minecraft:emitter_lifetime_once'] || {}),
                active_time: Math.max(0.05, Number(edits.activeTime ?? 1.5))
            };
        } else if (edits.lifetimeMode === 'looping' || edits.activeTime !== undefined) {
            if (comps['minecraft:emitter_lifetime_once'] && edits.lifetimeMode !== 'looping') {
                comps['minecraft:emitter_lifetime_once'].active_time = Math.max(0.05, Number(edits.activeTime));
            } else {
                delete comps['minecraft:emitter_lifetime_once'];
                comps['minecraft:emitter_lifetime_looping'] = {
                    ...(comps['minecraft:emitter_lifetime_looping'] || {}),
                    active_time: Math.max(0.05, Number(edits.activeTime ?? 2.0))
                };
            }
        }

        if (edits.maxLifetime !== undefined) {
            comps['minecraft:particle_lifetime_expression'] = {
                ...(comps['minecraft:particle_lifetime_expression'] || {}),
                max_lifetime: Math.max(0.05, Number(edits.maxLifetime) || 1.0)
            };
        }

        const bb = comps['minecraft:particle_appearance_billboard'] || {};
        if (typeof edits.facingCameraMode === 'string' && FACING_MODES.includes(edits.facingCameraMode)) {
            bb.facing_camera_mode = edits.facingCameraMode;
        }
        if (Array.isArray(edits.size) && edits.size.length >= 2) {
            bb.size = [edits.size[0], edits.size[1]];
        }
        if (edits.flipbookEnabled !== undefined) {
            if (!bb.uv) bb.uv = {};
            if (edits.flipbookEnabled) {
                bb.uv.flipbook = {
                    ...(bb.uv.flipbook || {base_UV: [0, 0], size_UV: [16, 16], step_UV: [16, 0]}),
                    frames_per_second: Math.max(0.1, Number(edits.flipbookFps ?? 8)),
                    max_frame: Math.max(1, Math.round(Number(edits.flipbookMaxFrame ?? 4))),
                    stretch_to_lifetime: Boolean(edits.flipbookStretch),
                    loop: edits.flipbookLoop !== false
                };
            } else {
                delete bb.uv.flipbook;
            }
        }
        comps['minecraft:particle_appearance_billboard'] = bb;

        return JSON.stringify(doc, null, 2);
    }

    function createPreset(options = {}) {
        const id = String(options.identifier || 'particlecue:snowstorm_spark').trim();
        const material = MATERIALS.includes(options.material) ? options.material : 'particles_add';
        const facing = FACING_MODES.includes(options.facingCameraMode) ? options.facingCameraMode : 'rotate_xyz';
        const doc = {
            format_version: '1.10.0',
            particle_effect: {
                description: {
                    identifier: id,
                    basic_render_parameters: {
                        material,
                        texture: options.texture || 'textures/particle/particles'
                    }
                },
                components: {
                    'minecraft:emitter_local_space': {
                        position: Boolean(options.localPosition),
                        rotation: Boolean(options.localRotation)
                    },
                    'minecraft:emitter_rate_steady': {
                        spawn_rate: Number(options.spawnRate ?? 18),
                        max_particles: Number(options.maxParticles ?? 64)
                    },
                    'minecraft:emitter_lifetime_looping': {
                        active_time: Number(options.activeTime ?? 2.0)
                    },
                    'minecraft:emitter_shape_point': {},
                    'minecraft:particle_lifetime_expression': {
                        max_lifetime: Number(options.maxLifetime ?? 1.0)
                    },
                    'minecraft:particle_initial_speed': Number(options.initialSpeed ?? 2.0),
                    'minecraft:particle_motion_dynamic': {
                        linear_acceleration: [0, 1.2, 0]
                    },
                    'minecraft:particle_appearance_billboard': {
                        size: [0.22, 0.22],
                        facing_camera_mode: facing,
                        uv: {
                            texture_width: 128,
                            texture_height: 128,
                            uv: [0, 0],
                            uv_size: [8, 8]
                        }
                    },
                    'minecraft:particle_appearance_tinting': {
                        color: {
                            interpolant: 'variable.particle_age / variable.particle_lifetime',
                            gradient: {
                                '0.0': '#FFFFFFFF',
                                '0.5': '#FFFFC857',
                                '1.0': '#00FF5522'
                            }
                        }
                    }
                }
            }
        };
        return JSON.stringify(doc, null, 2);
    }

    return {
        MATERIALS,
        FACING_MODES,
        extractEditableParams,
        applyEditsLossless,
        createPreset
    };
})();
