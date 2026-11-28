const SnowstormPreview = (() => {
    const MATERIAL_TYPES = ['particles_alpha', 'particles_opaque', 'particles_blend', 'particles_add'];
    const ENHANCED_FRAGMENT_SHADER = [
        'varying vec2 vUv;',
        'varying vec4 vColor;',
        'uniform sampler2D map;',
        'uniform int materialType;',
        'void main(void) {',
        '    vec4 tColor = texture2D(map, vUv);',
        '    if (materialType == 0) {',
        '        float alpha = tColor.a * vColor.a;',
        '        if (alpha < 0.5) discard;',
        '        gl_FragColor = vec4(tColor.rgb * vColor.rgb, 1.0);',
        '    } else if (materialType == 1) {',
        '        gl_FragColor = vec4(tColor.rgb * vColor.rgb, 1.0);',
        '    } else {',
        '        float alpha = tColor.a * vColor.a;',
        '        if (alpha <= 0.001) discard;',
        '        gl_FragColor = vec4(tColor.rgb * vColor.rgb, alpha);',
        '    }',
        '}'
    ].join('\n');

    let enhancedEnabled = true;
    let installed = false;
    let pcScene = null;
    const projectStates = new Map();
    const originals = {};
    const eventCleanups = [];

    // Scratch math objects to avoid per-frame allocations
    const _camPos = () => new THREE.Vector3();
    const _camQuat = () => new THREE.Quaternion();
    const _parentQuat = () => new THREE.Quaternion();
    const _vecA = () => new THREE.Vector3();
    const _vecB = () => new THREE.Vector3();
    const _quatA = () => new THREE.Quaternion();
    const _objTmp = () => new THREE.Object3D();

    let vCamPos, qCamQuat, qParentInv, vWorkA, vWorkB, qWorkA, oTmp;

    function ensureScratch() {
        if (!vCamPos && typeof THREE !== 'undefined') {
            vCamPos = _camPos();
            qCamQuat = _camQuat();
            qParentInv = _parentQuat();
            vWorkA = _vecA();
            vWorkB = _vecB();
            qWorkA = _quatA();
            oTmp = _objTmp();
        }
    }

    function getProjectId(project) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        return p ? (p.uuid || '__default__') : '__none__';
    }

    function getProjectState(project, create = true) {
        const id = getProjectId(project);
        if (projectStates.has(id)) return projectStates.get(id);
        if (!create) return null;
        const state = {
            projectId: id,
            assets: new Map(),      // assetKey -> { config, meta, rawText, hash, textureSource, textureExplicitSize, emitters: Map }
            activeEmitterKeys: new Set()
        };
        projectStates.set(id, state);
        return state;
    }

    function ensureScene() {
        if (pcScene) return pcScene;
        if (typeof Wintersky === 'undefined') return null;
        ensureScratch();
        pcScene = new Wintersky.Scene({
            fetchTexture(config) {
                if (config.__pc_texture_override) {
                    return config.__pc_texture_override;
                }
                if (config.preview_texture) {
                    return config.preview_texture;
                }
                if (config.__pc_asset_texture_data_url) {
                    return config.__pc_asset_texture_data_url;
                }
                if (config.__pc_asset_texture_path && Platform.fileExists(config.__pc_asset_texture_path)) {
                    return Platform.toFileUrl(config.__pc_asset_texture_path);
                }
                if (config.file_path && config.particle_texture_path) {
                    const extraRoots = [];
                    if (typeof Project !== 'undefined' && Project?.save_path) {
                        extraRoots.push(Platform.dirname(Project.save_path));
                    }
                    const found = SnowstormParser.resolveTextureOnDisk(
                        config.particle_texture_path,
                        config.file_path,
                        extraRoots
                    );
                    if (found) {
                        config.__pc_asset_texture_path = found;
                        return Platform.toFileUrl(found);
                    }
                }
                return undefined;
            },
            async fetchParticleFile(identifier, config) {
                if (!identifier || !config.file_path) return undefined;
                const state = getProjectState(null, false);
                if (state) {
                    for (const entry of state.assets.values()) {
                        if (entry.meta && entry.meta.identifier === identifier && entry.meta.json) {
                            return {json: entry.meta.json, file_path: entry.filePath || config.file_path};
                        }
                    }
                }
                if (typeof WinterskyScene !== 'undefined' && typeof WinterskyScene._fetchParticleFile === 'function') {
                    return WinterskyScene._fetchParticleFile(identifier, config);
                }
                return undefined;
            }
        });
        pcScene.global_options.scale = 16;
        pcScene.global_options.loop_mode = 'auto';
        pcScene.global_options.parent_mode = 'entity';
        pcScene.space.name = 'particlecue_snowstorm_space';
        pcScene.space.no_export = true;
        return pcScene;
    }

    function attachSceneToCanvas() {
        const scene = ensureScene();
        if (!scene || typeof Canvas === 'undefined' || !Canvas?.scene) return;
        if (typeof settings !== 'undefined' && settings?.particle_tick_rate?.value) {
            scene.global_options.tick_rate = settings.particle_tick_rate.value;
        }
        if (enhancedEnabled && typeof Animator !== 'undefined' && Animator.open) {
            if (!scene.space.parent) {
                Canvas.scene.add(scene.space);
            }
        } else if (scene.space.parent) {
            scene.space.parent.remove(scene.space);
        }
    }

    function normalizeConfigAfterLoad(config, meta, assetInfo) {
        if (!config) return;
        config.__pc_explicit_uv_size = Boolean(meta?.uv && (meta.uv.texture_width || meta.uv.texture_height));
        if (assetInfo?.textureDataUrl) {
            config.__pc_asset_texture_data_url = assetInfo.textureDataUrl;
        } else {
            delete config.__pc_asset_texture_data_url;
        }
        if (assetInfo?.texturePath) {
            config.__pc_asset_texture_path = assetInfo.texturePath;
        } else {
            delete config.__pc_asset_texture_path;
        }

        // Fix unsorted gradient stops in Wintersky
        if (Array.isArray(config.particle_color_gradient) && config.particle_color_gradient.length > 1) {
            config.particle_color_gradient.sort((a, b) => (Number(a.percent) || 0) - (Number(b.percent) || 0));
        }

        // Preserve pixel-art sharpness and sync natural texture dimensions when UV width/height are omitted
        if (config.texture) {
            config.texture.magFilter = THREE.NearestFilter;
            config.texture.minFilter = THREE.NearestFilter;
            config.texture.generateMipmaps = false;
            const prevOnLoad = config.texture.image.onload;
            config.texture.image.onload = () => {
                const img = config.texture.image;
                if (!config.__pc_explicit_uv_size && img && img.naturalWidth > 0 && img.naturalHeight > 0) {
                    config.particle_texture_size = [img.naturalWidth, img.naturalHeight];
                }
                config.texture.needsUpdate = true;
                if (typeof prevOnLoad === 'function') {
                    try { prevOnLoad(); } catch (_err) {}
                }
                if (typeof config.__pc_on_texture_ready === 'function') {
                    config.__pc_on_texture_ready();
                }
            };
        }
        config.updateTexture();
    }

    function patchEmitterInstance(emitter, animUuid, kfUuid, dpIndex, assetRecord) {
        ensureScratch();
        const scene = ensureScene();

        // 1. Patch fragment shader and material blend/depthWrite state
        if (emitter.material) {
            emitter.material.fragmentShader = ENHANCED_FRAGMENT_SHADER;
            emitter.material.needsUpdate = true;
        }

        emitter.updateMaterial = function () {
            if (!this.material) return;
            const matName = String(this.config.particle_appearance_material || 'particles_alpha').trim();
            const matIdx = MATERIAL_TYPES.indexOf(matName);
            const resolvedIdx = matIdx >= 0 ? matIdx : 2;
            this.material.uniforms.materialType.value = resolvedIdx;
            this.material.side = THREE.DoubleSide;
            if (resolvedIdx === 3) {
                // particles_add
                this.material.blending = THREE.AdditiveBlending;
                this.material.transparent = true;
                this.material.depthWrite = false;
            } else if (resolvedIdx === 2) {
                // particles_blend
                this.material.blending = THREE.NormalBlending;
                this.material.transparent = true;
                this.material.depthWrite = false;
            } else {
                // particles_alpha / particles_opaque
                this.material.blending = THREE.NormalBlending;
                this.material.transparent = false;
                this.material.depthWrite = true;
            }
            this.material.needsUpdate = true;
        };
        emitter.updateMaterial();

        // 2. Patch Molang curve evaluation (clamp input to [0, 1]) + query.anim_time/life_time + Animator variables
        const rawVarHandler = emitter.Molang.variableHandler;
        emitter.Molang.variableHandler = (key, params) => {
            const k = String(key || '');
            if (k === 'query.anim_time' || k === 'q.anim_time') {
                return emitter.__pc_anim_time || 0;
            }
            if (k === 'query.life_time' || k === 'q.life_time') {
                return emitter.__pc_anim_time || 0;
            }
            if (emitter.config.curves && emitter.config.curves[k]) {
                return evaluateClampedCurve(emitter, emitter.config.curves[k], k, params);
            }
            if (typeof rawVarHandler === 'function') {
                const res = rawVarHandler.call(emitter, k, params);
                if (res !== undefined && !Number.isNaN(res)) return res;
            }
            if (typeof Animator !== 'undefined' && Animator.MolangParser?.variableHandler) {
                return Animator.MolangParser.variableHandler(k);
            }
            return undefined;
        };

        // Deterministic per-emitter, per-tick PRNG so paused scrubbing and replay produce bit-for-bit identical particle positions
        const hashString32 = (str) => {
            let h = 0x811c9dc5;
            const s = String(str || '');
            for (let i = 0; i < s.length; i++) {
                h ^= s.charCodeAt(i);
                h = Math.imul(h, 0x01000193);
            }
            return h >>> 0;
        };
        const mixSeed32 = (base, step) => {
            let x = ((base >>> 0) ^ Math.imul((step | 0) + 0x9e3779b9, 0x85ebca6b)) >>> 0;
            x ^= x >>> 16;
            x = Math.imul(x, 0x7feb352d) >>> 0;
            x ^= x >>> 15;
            x = Math.imul(x, 0x846ca68b) >>> 0;
            x ^= x >>> 16;
            return x >>> 0;
        };
        const makeMulberry32 = (seed) => {
            let state = seed >>> 0;
            return function () {
                state = (state + 0x6D2B79F5) | 0;
                let t = Math.imul(state ^ (state >>> 15), 1 | state);
                t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        };
        const withSeededRandom = (seed, fn) => {
            const origRandom = Math.random;
            Math.random = makeMulberry32(seed);
            try {
                return fn();
            } finally {
                Math.random = origRandom;
            }
        };
        emitter.__pc_rng_seed = hashString32(`${animUuid}::${kfUuid}::${dpIndex}::${assetRecord.assetKey}`);

        // 3. Patch start() so pre_effect_script runs BEFORE creation_vars and active_time, using deterministic per-emitter PRNG
        const origStart = emitter.start.bind(emitter);
        emitter.start = function () {
            return withSeededRandom(mixSeed32(this.__pc_rng_seed, 0), () => {
                const animation = typeof Animation !== 'undefined'
                    ? Animation.all.find(a => a.uuid === animUuid)
                    : null;
                const kfNow = animation?.animators?.effects?.particle?.find(k => k.uuid === kfUuid);
                const dpNow = kfNow && kfNow.data_points[dpIndex];
                const script = dpNow && dpNow.script ? String(dpNow.script).trim() : '';

                this.age = 0;
                this.view_age = 0;
                this.enabled = true;
                this.initialized = true;
                if (this.scene && this.scene.space && !this.global_space.parent) {
                    this.scene.space.add(this.global_space);
                }
                this.Molang.resetVariables();
                const baseParams = this.params();
                // Run pre_effect_script BEFORE creation_vars and active_time so emitter expressions see its variables
                if (script) {
                    try {
                        this.Molang.parse(script, baseParams);
                    } catch (_err) {}
                }
                this.random_vars = [Math.random(), Math.random(), Math.random(), Math.random()];
                this.creation_values = {};
                const paramsAfterRandom = this.params();
                if (script) {
                    try {
                        this.Molang.parse(script, paramsAfterRandom);
                    } catch (_err) {}
                }
                for (const expr of (this.config.variables_creation_vars || [])) {
                    this.Molang.parse(expr, paramsAfterRandom);
                }
                this.active_time = Math.max(0, Number(this.calculate(this.config.emitter_lifetime_active_time, paramsAfterRandom)) || 0);
                this.sleep_time = Math.max(0, Number(this.calculate(this.config.emitter_lifetime_sleep_time, paramsAfterRandom)) || 0);
                this.dispatchEvent('start', {params: paramsAfterRandom});
                this.updateMaterial();
                for (const ev of (this.config.emitter_events_creation || [])) {
                    this.runEvent(ev);
                }
                if (this.config.emitter_rate_mode === 'instant') {
                    const count = Math.max(0, Math.round(Number(this.calculate(this.config.emitter_rate_amount, paramsAfterRandom)) || 0));
                    this.spawnParticles(count);
                } else if (this.config.emitter_rate_mode === 'manual') {
                    this.spawnParticles(1);
                }
                return this;
            });
        };
        emitter.__pc_orig_start = origStart;

        // 3b. Patch tick() so every simulation tick uses a deterministic PRNG seeded by (emitterSeed, tickIndex)
        const origTick = emitter.tick.bind(emitter);
        emitter.tick = function (skipVisual) {
            const tr = Math.max(1, Number(this.scene?.global_options?.tick_rate) || 30);
            const stepTick = Math.round((Number(this.view_age) || 0) * tr) + 1;
            return withSeededRandom(mixSeed32(this.__pc_rng_seed, stepTick), () => origTick(skipVisual));
        };
        emitter.__pc_orig_tick = origTick;

        // 4. Patch spawnParticles so every spawned particle gets patched flipbook, gradient clamp, renderOrder, and world-space spawn orientation
        const origSpawn = emitter.spawnParticles.bind(emitter);
        emitter.spawnParticles = function (count) {
            const beforeLen = this.particles.length;
            const spawned = origSpawn(count);
            const matName = String(this.config.particle_appearance_material || 'particles_alpha').trim();
            const renderOrder = matName === 'particles_add' ? 3 : (matName === 'particles_blend' ? 2 : 0);

            for (let idx = beforeLen; idx < this.particles.length; idx++) {
                const p = this.particles[idx];
                if (!p) continue;
                patchParticleInstance(p, this);
                p.mesh.renderOrder = renderOrder;
                // Record world orientation at spawn time for world-space emitter_transform_* modes
                if (!this.config.space_local_position && this.__pc_locator_world_quat) {
                    p.__pc_spawn_world_quat = this.__pc_locator_world_quat.clone();
                } else {
                    p.__pc_spawn_world_quat = null;
                }
                // Fix local_position=true + local_rotation=false: velocity should not double-flip
                p.__pc_apply_flipbook_and_color();
            }
            return spawned;
        };

        // 5. Patch getActiveSpace to cleanly honor local_position & local_rotation
        emitter.getActiveSpace = function () {
            if (this.config.space_local_position && this.local_space.parent) {
                return this.local_space;
            }
            return this.global_space;
        };

        // 6. Patch updateFacingRotation for world camera quaternion/position, consistent local Z spin across ALL modes, and zero-speed direction fallback
        emitter.updateFacingRotation = function (camera) {
            if (!camera || !this.particles || this.particles.length === 0) return;
            ensureScratch();
            const mode = this.config.particle_appearance_facing_camera_mode || 'rotate_xyz';
            const parent = this.particles[0].mesh.parent;
            if (!parent) return;

            camera.updateMatrixWorld();
            parent.updateMatrixWorld();
            camera.getWorldPosition(vCamPos);
            camera.getWorldQuaternion(qCamQuat);
            parent.getWorldQuaternion(qParentInv).invert();

            for (const p of this.particles) {
                const mesh = p.mesh;
                if (!mesh) continue;
                mesh.rotation.order = 'XYZ';

                if (mode === 'lookat_xyz') {
                    mesh.lookAt(vCamPos);
                } else if (mode === 'lookat_y') {
                    vWorkA.copy(vCamPos);
                    vWorkB.set(0, 0, 0);
                    mesh.localToWorld(vWorkB);
                    vWorkA.y = vWorkB.y;
                    mesh.lookAt(vWorkA);
                } else if (mode === 'rotate_xyz') {
                    mesh.quaternion.copy(qCamQuat).premultiply(qParentInv);
                } else if (mode === 'rotate_y') {
                    const eul = new THREE.Euler().setFromQuaternion(qCamQuat, 'YXZ');
                    eul.x = 0;
                    eul.z = 0;
                    mesh.quaternion.setFromEuler(eul).premultiply(qParentInv);
                } else if (mode === 'direction_x' || mode === 'direction_y' || mode === 'direction_z') {
                    mesh.rotation.order = 'YXZ';
                    vWorkA.copy(p.facing_direction);
                    if (vWorkA.lengthSq() < 1e-8) {
                        vWorkA.set(0, 0, 1);
                    } else {
                        vWorkA.normalize();
                    }
                    if (Math.abs(vWorkA.y - 1) < 1e-6) {
                        vWorkA.y = -1;
                    } else if (Math.abs(vWorkA.y + 1) < 1e-6) {
                        vWorkA.y = 1;
                        vWorkA.z = -1e-5;
                    }
                    const yaw = Math.atan2(vWorkA.x, vWorkA.z);
                    const pitch = Math.atan2(vWorkA.y, Math.sqrt(vWorkA.x * vWorkA.x + vWorkA.z * vWorkA.z));
                    if (mode === 'direction_x') {
                        mesh.rotation.set(0, yaw - Math.PI / 2, pitch);
                    } else if (mode === 'direction_y') {
                        mesh.rotation.set(pitch - Math.PI / 2, yaw - Math.PI, 0);
                    } else {
                        mesh.rotation.set(-pitch, yaw, 0);
                    }
                } else if (mode === 'lookat_direction') {
                    vWorkA.copy(p.facing_direction);
                    if (vWorkA.lengthSq() < 1e-8) vWorkA.set(1, 0, 0);
                    else vWorkA.normalize();
                    oTmp.position.copy(mesh.position);
                    oTmp.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), vWorkA);
                    parent.add(oTmp);
                    oTmp.updateMatrixWorld();
                    vWorkB.copy(vCamPos);
                    oTmp.worldToLocal(vWorkB);
                    parent.remove(oTmp);
                    mesh.rotation.set(Math.atan2(-vWorkB.y, vWorkB.z), 0, 0, 'XYZ');
                    mesh.quaternion.premultiply(oTmp.quaternion);
                } else if (mode === 'emitter_transform_xy') {
                    mesh.rotation.set(0, 0, 0);
                    if (p.__pc_spawn_world_quat) {
                        mesh.quaternion.premultiply(p.__pc_spawn_world_quat).premultiply(qParentInv);
                    }
                } else if (mode === 'emitter_transform_xz') {
                    mesh.rotation.set(-Math.PI / 2, 0, 0);
                    if (p.__pc_spawn_world_quat) {
                        mesh.quaternion.premultiply(p.__pc_spawn_world_quat).premultiply(qParentInv);
                    }
                } else if (mode === 'emitter_transform_yz') {
                    mesh.rotation.set(0, Math.PI / 2, 0);
                    if (p.__pc_spawn_world_quat) {
                        mesh.quaternion.premultiply(p.__pc_spawn_world_quat).premultiply(qParentInv);
                    }
                } else {
                    mesh.quaternion.copy(qCamQuat).premultiply(qParentInv);
                }

                // Apply local Z billboard spin consistently for ALL modes
                if (p.rotation) {
                    mesh.rotateZ(p.rotation);
                }
            }
        };

        const resetEmitterForReplay = (em) => {
            em.stop(true);
            if (Array.isArray(em.dead_particles) && em.dead_particles.length) {
                for (const dp of em.dead_particles.slice()) {
                    try {
                        if (typeof dp.delete === 'function') {
                            dp.delete();
                        } else {
                            if (dp.mesh?.parent) dp.mesh.parent.remove(dp.mesh);
                            if (dp.mesh?.geometry && dp.mesh.geometry !== em.geometry) {
                                dp.mesh.geometry.dispose();
                            }
                        }
                    } catch (_err) {}
                }
                em.dead_particles.length = 0;
            }
            if (Array.isArray(em.child_emitters) && em.child_emitters.length) {
                for (const child of em.child_emitters.slice()) {
                    try { child.delete(); } catch (_err) {}
                }
                em.child_emitters.length = 0;
            }
            em._cached_curves = {};
            em.age = 0;
            em.view_age = 0;
            em.enabled = false;
            em.initialized = false;
            if (typeof em.tick_count === 'number') em.tick_count = 0;
            if (typeof em.loop_count === 'number') em.loop_count = 0;
            if (typeof em.spawn_remainder === 'number') em.spawn_remainder = 0;
            if (typeof em.spawn_count === 'number') em.spawn_count = 0;
            em.__pc_rendered_zero = false;
        };
        emitter.__pc_reset_for_replay = () => resetEmitterForReplay(emitter);

        // 7. Patch jumpTo to fix t=0 uninitialized skip, active_time*tick_rate<=1 modulo-by-0, loop wrap, and backwards/post-stop scrubbing
        emitter.jumpTo = function (targetTime) {
            const tickRate = Math.max(1, Number(this.scene.global_options.tick_rate) || 30);
            const isLooping = this.loop_mode === 'looping' || (this.loop_mode === 'auto' && this.config.emitter_lifetime_mode === 'looping');
            let targetTicks = Math.max(0, Math.round(targetTime * tickRate));

            // Always cleanly restart if uninitialized, previously stopped (e.g. scrubbed before keyframe time), or reset
            if (!this.initialized || !this.enabled || !this.__pc_rendered_zero) {
                resetEmitterForReplay(this);
                this.start();
            }

            if (isLooping) {
                const cycleSeconds = Math.max(0, (Number(this.active_time) || 0) + (Number(this.sleep_time) || 0));
                const cycleTicks = Math.round(cycleSeconds * tickRate);
                if (cycleTicks > 0 && targetTicks >= cycleTicks) {
                    targetTicks = targetTicks % cycleTicks;
                }
            }

            const currentTicks = Math.round(this.view_age * tickRate);

            // Handle initial t=0 frame (newly started emitter at view_age=0)
            if (targetTicks === 0 && currentTicks === 0) {
                if (!this.__pc_rendered_zero) {
                    this.__pc_rendered_zero = true;
                    this.updateMaterial();
                    for (const p of this.particles) {
                        if (typeof p.__pc_apply_flipbook_and_color === 'function') {
                            p.__pc_apply_flipbook_and_color();
                        }
                    }
                }
                return this;
            }

            if (currentTicks === targetTicks && this.__pc_rendered_zero) {
                return this;
            }

            if (targetTicks < currentTicks) {
                resetEmitterForReplay(this);
                this.start();
            }

            this.__pc_rendered_zero = true;
            let guard = 0;
            const maxSteps = Math.max(targetTicks + 4, 600);
            while (Math.round(this.view_age * tickRate) < targetTicks - 1 && guard < maxSteps) {
                const prevViewAge = this.view_age;
                this.tick(true);
                guard++;
                if (!this.material || this.view_age <= prevViewAge) break;
            }
            if (Math.round(this.view_age * tickRate) < targetTicks && this.material) {
                this.tick(false);
            } else {
                this.updateMaterial();
                for (const p of this.particles) {
                    if (typeof p.__pc_apply_flipbook_and_color === 'function') {
                        p.__pc_apply_flipbook_and_color();
                    }
                }
            }

            if (this.material && Array.isArray(this.child_emitters)) {
                for (const child of this.child_emitters.slice()) {
                    if (child.creation_time > targetTime) {
                        child.delete();
                        const idx = this.child_emitters.indexOf(child);
                        if (idx >= 0) this.child_emitters.splice(idx, 1);
                    }
                }
            }
            return this;
        };

        // Ensure texture onload refreshes UVs on live particles of this emitter
        const prevReady = assetRecord.config.__pc_on_texture_ready;
        assetRecord.config.__pc_on_texture_ready = () => {
            if (typeof prevReady === 'function') prevReady();
            for (const em of assetRecord.emitters.values()) {
                for (const p of (em.particles || [])) {
                    if (typeof p.__pc_apply_flipbook_and_color === 'function') {
                        p.__pc_apply_flipbook_and_color();
                    }
                }
            }
        };

        emitter.__pc_last_diff = -1;
        emitter.__pc_anim_time = 0;
        emitter.__pc_rendered_zero = false;
        emitter.__pc_locator_world_quat = null;
        return emitter;
    }

    function patchParticleInstance(particle, emitter) {
        if (particle.__pc_patched) return;
        particle.__pc_patched = true;

        particle.__pc_apply_flipbook_and_color = function () {
            const cfg = this.emitter.config;
            const params = this.params();
            // 1. Sync texture dimensions if omitted in JSON
            const img = cfg.texture?.image;
            if (!cfg.__pc_explicit_uv_size && img && img.naturalWidth > 0 && img.naturalHeight > 0) {
                cfg.particle_texture_size = [img.naturalWidth, img.naturalHeight];
            }

            // 2. Exact flipbook frame calculation (no loop drift, clamped at max_frame - 1)
            if (cfg.particle_texture_mode === 'animated') {
                const rawMax = Number(this.emitter.calculate(cfg.particle_texture_max_frame, params)) || 0;
                const maxFrames = Math.max(0, Math.floor(rawMax));
                let frame = 0;
                if (cfg.particle_texture_stretch_to_lifetime && maxFrames > 0) {
                    const life = Math.max(1e-5, Number(this.lifetime) || 1);
                    const progress = Math.max(0, Math.min(0.999999, this.age / life));
                    frame = Math.floor(progress * maxFrames);
                    if (cfg.particle_texture_loop) frame = frame % maxFrames;
                    else frame = Math.min(frame, maxFrames - 1);
                } else {
                    const fps = Math.max(0, Number(this.emitter.calculate(cfg.particle_texture_frames_per_second, params)) || 0);
                    const rawFrame = Math.floor(Math.max(0, this.age) * fps);
                    if (maxFrames > 0) {
                        frame = cfg.particle_texture_loop
                            ? ((rawFrame % maxFrames) + maxFrames) % maxFrames
                            : Math.min(rawFrame, maxFrames - 1);
                    } else {
                        frame = rawFrame;
                    }
                }
                this.current_frame = frame;
                this.setFrame(frame);
            } else {
                this.setFrame(0);
            }

            // 3. Clamped gradient / expression tinting
            if (cfg.particle_color_mode === 'gradient' && Array.isArray(cfg.particle_color_gradient) && cfg.particle_color_gradient.length) {
                const interp = Number(this.emitter.calculate(cfg.particle_color_interpolant, params));
                const range = Number(this.emitter.calculate(cfg.particle_color_range, params)) || 1;
                const norm = Number.isFinite(interp) && range !== 0
                    ? Math.max(0, Math.min(1, interp / range))
                    : 0;
                const rgba = sampleGradient(cfg.particle_color_gradient, norm * 100);
                this.setColor(rgba.r, rgba.g, rgba.b, rgba.a);
            } else if (cfg.particle_color_mode === 'expression') {
                const arr = this.emitter.calculate(cfg.particle_color_expression, params, 'array') || [];
                const r = clamp01(arr[0], 1);
                const g = clamp01(arr[1], 1);
                const b = clamp01(arr[2], 1);
                const a = clamp01(arr[3], 1);
                this.setColor(r, g, b, a);
            }
        };

        const origTick = particle.tick.bind(particle);
        particle.tick = function (skipVisual) {
            const res = origTick(skipVisual);
            if (!skipVisual) {
                this.__pc_apply_flipbook_and_color();
            }
            return res;
        };
    }

    function clamp01(val, fallback) {
        const n = Number(val);
        if (!Number.isFinite(n)) return fallback;
        return Math.max(0, Math.min(1, n));
    }

    function parseHexRgba(colorStr) {
        const s = String(colorStr || '#ffffffff').trim();
        if (s.startsWith('#')) {
            const hex = s.slice(1);
            if (hex.length === 8) {
                // Wintersky stores normalized #RRGGBBAA after its internal w() conversion
                return {
                    r: parseInt(hex.slice(0, 2), 16) / 255,
                    g: parseInt(hex.slice(2, 4), 16) / 255,
                    b: parseInt(hex.slice(4, 6), 16) / 255,
                    a: parseInt(hex.slice(6, 8), 16) / 255
                };
            }
            if (hex.length === 6) {
                return {
                    r: parseInt(hex.slice(0, 2), 16) / 255,
                    g: parseInt(hex.slice(2, 4), 16) / 255,
                    b: parseInt(hex.slice(4, 6), 16) / 255,
                    a: 1
                };
            }
        }
        return {r: 1, g: 1, b: 1, a: 1};
    }

    function sampleGradient(stops, percent) {
        const sorted = stops.slice().sort((a, b) => (Number(a.percent) || 0) - (Number(b.percent) || 0));
        if (!sorted.length) return {r: 1, g: 1, b: 1, a: 1};
        if (percent <= sorted[0].percent) return parseHexRgba(sorted[0].color);
        const last = sorted[sorted.length - 1];
        if (percent >= last.percent) return parseHexRgba(last.color);
        for (let i = 0; i < sorted.length - 1; i++) {
            const a = sorted[i];
            const b = sorted[i + 1];
            if (percent >= a.percent && percent <= b.percent) {
                const span = b.percent - a.percent;
                const t = span > 1e-6 ? Math.max(0, Math.min(1, (percent - a.percent) / span)) : 0;
                const ca = parseHexRgba(a.color);
                const cb = parseHexRgba(b.color);
                return {
                    r: ca.r + (cb.r - ca.r) * t,
                    g: ca.g + (cb.g - ca.g) * t,
                    b: ca.b + (cb.b - ca.b) * t,
                    a: ca.a + (cb.a - ca.a) * t
                };
            }
        }
        return parseHexRgba(last.color);
    }

    function evaluateClampedCurve(emitter, curve, curveName, params) {
        if (!curve || !Array.isArray(curve.nodes) || !curve.nodes.length) return 0;
        const inputVal = Number(emitter.Molang.parse(curve.input, params));
        let rangeVal = curve.mode === 'bezier_chain' ? 1 : Number(emitter.Molang.parse(curve.range, params));
        if (!Number.isFinite(rangeVal) || rangeVal === 0) rangeVal = 1;
        let t = Number.isFinite(inputVal) ? (inputVal / rangeVal) : 0;
        if (!Number.isFinite(t)) t = 0;
        t = Math.max(0, Math.min(1, t));

        if (curve.mode === 'linear') {
            if (curve.nodes.length === 1) return Number(curve.nodes[0]) || 0;
            const scaled = t * (curve.nodes.length - 1);
            const idx = Math.min(curve.nodes.length - 2, Math.max(0, Math.floor(scaled)));
            const frac = scaled - idx;
            const a = Number(curve.nodes[idx]) || 0;
            const b = Number(curve.nodes[idx + 1]) || 0;
            return a + (b - a) * frac;
        }
        if (curve.mode === 'catmull_rom') {
            if (curve.nodes.length < 4) return Number(curve.nodes[0]) || 0;
            let spline = emitter._cached_curves[curveName];
            if (!spline) {
                const pts = curve.nodes.map((val, i) => new THREE.Vector2(i - 1, Number(val) || 0));
                spline = emitter._cached_curves[curveName] = new THREE.SplineCurve(pts);
            }
            const segs = curve.nodes.length - 3;
            const p = Math.max(0, Math.min(1, (1 + t * segs) / (segs + 2)));
            return spline.getPoint(p).y;
        }
        if (curve.mode === 'bezier') {
            if (curve.nodes.length < 4) return Number(curve.nodes[0]) || 0;
            let bez = emitter._cached_curves[curveName];
            if (!bez) {
                const pts = curve.nodes.slice(0, 4).map((val, i) => new THREE.Vector2(i / 3, Number(val) || 0));
                bez = emitter._cached_curves[curveName] = new THREE.CubicBezierCurve(...pts);
            }
            return bez.getPoint(t).y;
        }
        if (curve.mode === 'bezier_chain') {
            const nodes = curve.nodes.slice().sort((a, b) => (a.time || 0) - (b.time || 0));
            let i = 0;
            while (i < nodes.length && nodes[i].time <= t) i++;
            const left = nodes[i - 1] || {time: 0, right_value: 0, right_slope: 0};
            const right = nodes[i] || {time: 1, left_value: left.right_value || 0, left_slope: 0};
            const span = right.time - left.time;
            if (span <= 1e-6) return Number(left.right_value) || 0;
            const localT = Math.max(0, Math.min(1, (t - left.time) / span));
            const bez = new THREE.CubicBezierCurve(
                new THREE.Vector2(left.time, left.right_value || 0),
                new THREE.Vector2(left.time + span / 3, (left.right_value || 0) + (left.right_slope || 0) / 3),
                new THREE.Vector2(left.time + (2 * span) / 3, (right.left_value || 0) - (right.left_slope || 0) / 3),
                new THREE.Vector2(right.time, right.left_value || 0)
            );
            return bez.getPoint(localT).y;
        }
        return 0;
    }

    function registerOrUpdateAsset(project, assetKey, rawText, assetInfo = {}) {
        const scene = ensureScene();
        if (!scene) return null;
        const meta = SnowstormParser.inspect(rawText, assetInfo.filePath || assetKey);
        if (!meta) return null;

        const state = getProjectState(project, true);
        const hash = Platform.sha256(meta.rawText);
        const existing = state.assets.get(assetKey);

        if (existing) {
            const nextFilePath = assetInfo.filePath || existing.filePath || '';
            const nextTexPath = assetInfo.texturePath || existing.texturePath || '';
            const nextTexData = assetInfo.textureDataUrl || existing.textureDataUrl || '';
            if (existing.hash === hash
                && existing.filePath === nextFilePath
                && existing.texturePath === nextTexPath
                && existing.textureDataUrl === nextTexData) {
                return existing;
            }
            existing.meta = meta;
            existing.rawText = meta.rawText;
            existing.hash = hash;
            existing.filePath = nextFilePath;
            existing.texturePath = nextTexPath;
            existing.textureDataUrl = nextTexData;
            existing.config.reset();
            existing.config.set('file_path', existing.filePath || assetKey);
            existing.config.setFromJSON(meta.json, {path: existing.filePath || assetKey});
            normalizeConfigAfterLoad(existing.config, meta, existing);
            for (const em of existing.emitters.values()) {
                em.updateConfig();
                em.updateMaterial();
                em.stop(true);
                em.__pc_rendered_zero = false;
            }
            return existing;
        }

        const config = new Wintersky.Config(scene, meta.json, {path: assetInfo.filePath || assetKey});
        const record = {
            assetKey,
            filePath: assetInfo.filePath || '',
            texturePath: assetInfo.texturePath || '',
            textureDataUrl: assetInfo.textureDataUrl || '',
            meta,
            rawText: meta.rawText,
            hash,
            config,
            emitters: new Map()
        };
        normalizeConfigAfterLoad(config, meta, record);
        state.assets.set(assetKey, record);
        return record;
    }

    function updateAssetTexture(project, assetKey, texturePathOrDataUrl) {
        const state = getProjectState(project, false);
        if (!state) return false;
        const record = state.assets.get(assetKey);
        if (!record) return false;
        if (typeof texturePathOrDataUrl === 'string' && texturePathOrDataUrl.startsWith('data:')) {
            record.textureDataUrl = texturePathOrDataUrl;
            record.config.__pc_asset_texture_data_url = texturePathOrDataUrl;
            record.config.__pc_texture_override = texturePathOrDataUrl;
        } else if (typeof texturePathOrDataUrl === 'string' && texturePathOrDataUrl) {
            record.texturePath = texturePathOrDataUrl;
            record.config.__pc_asset_texture_path = texturePathOrDataUrl;
            record.config.__pc_texture_override = Platform.toFileUrl(texturePathOrDataUrl);
        }
        record.config.updateTexture();
        return true;
    }

    function computeAnimationTime(animation) {
        if (!animation) return typeof Timeline !== 'undefined' ? (Timeline.time || 0) : 0;
        const rawTime = typeof animation.time === 'number' && Number.isFinite(animation.time)
            ? animation.time
            : (typeof Timeline !== 'undefined' ? (Timeline.time || 0) : 0);
        const len = Number(animation.length) || 0;
        if (animation.loop === 'loop' && len > 0) {
            const wrapped = rawTime % len;
            return wrapped < 0 ? wrapped + len : wrapped;
        }
        if (animation.loop === 'hold' && len > 0 && rawTime > len) {
            return len;
        }
        return Math.max(0, rawTime);
    }

    function positionEmitterForPose(emitter, pose) {
        ensureScratch();
        const scene = ensureScene();
        if (!scene) return;

        const wantLocalPos = Boolean(emitter.config.space_local_position);
        const wantLocalRot = Boolean(emitter.config.space_local_rotation);

        if (!emitter.global_space.parent) {
            scene.space.add(emitter.global_space);
        }

        const anchorMesh = pose?.locator?.mesh || pose?.boneGroup?.mesh || null;
        if (anchorMesh) {
            anchorMesh.updateMatrixWorld(true);
            anchorMesh.getWorldPosition(vWorkA);
            anchorMesh.getWorldQuaternion(qWorkA);
            emitter.__pc_locator_world_quat = qWorkA.clone();

            if (wantLocalPos && wantLocalRot) {
                if (emitter.local_space.parent !== anchorMesh) {
                    if (emitter.local_space.parent) emitter.local_space.parent.remove(emitter.local_space);
                    anchorMesh.add(emitter.local_space);
                }
                emitter.local_space.position.set(0, 0, 0);
                emitter.local_space.rotation.set(0, 0, 0);
                emitter.local_space.quaternion.identity();
                emitter.parent_mode = 'locator';
            } else if (wantLocalPos && !wantLocalRot) {
                if (emitter.local_space.parent !== scene.space) {
                    if (emitter.local_space.parent) emitter.local_space.parent.remove(emitter.local_space);
                    scene.space.add(emitter.local_space);
                }
                emitter.local_space.position.copy(vWorkA);
                emitter.local_space.quaternion.identity();
                emitter.local_space.updateMatrixWorld(true);
                emitter.parent_mode = 'entity';
            } else {
                if (emitter.local_space.parent !== anchorMesh) {
                    if (emitter.local_space.parent) emitter.local_space.parent.remove(emitter.local_space);
                    anchorMesh.add(emitter.local_space);
                }
                emitter.local_space.position.set(0, 0, 0);
                emitter.local_space.quaternion.identity();
                emitter.local_space.updateMatrixWorld(true);
                emitter.parent_mode = 'locator';
            }
        } else {
            emitter.__pc_locator_world_quat = null;
            if (emitter.local_space.parent !== scene.space) {
                if (emitter.local_space.parent) emitter.local_space.parent.remove(emitter.local_space);
                scene.space.add(emitter.local_space);
            }
            emitter.local_space.position.set(0, 0, 0);
            emitter.local_space.quaternion.identity();
            emitter.local_space.updateMatrixWorld(true);
            emitter.parent_mode = 'entity';
        }
    }

    function displayEffectAnimator(effectAnimator, _inLoop) {
        if (!enhancedEnabled) return;
        const scene = ensureScene();
        if (!scene || !effectAnimator || !effectAnimator.animation) return;
        attachSceneToCanvas();

        const project = typeof Project !== 'undefined' ? Project : null;
        const state = getProjectState(project, true);
        const animation = effectAnimator.animation;
        const animTime = computeAnimationTime(animation);

        if (typeof Canvas !== 'undefined' && Canvas?.scene) {
            Canvas.scene.updateMatrixWorld(true);
        }

        const touchedSnowstormKeys = new Set();
        const touchedLumenKeys = new Set();
        const touchedKbrKeys = new Set();

        if (!effectAnimator.muted?.particle) {
            const keyframes = Array.isArray(effectAnimator.particle) ? effectAnimator.particle : [];
            for (const kf of keyframes) {
                const diff = animTime - (Number(kf.time) || 0);
                const points = Array.isArray(kf.data_points) ? kf.data_points : [];
                for (let dpIdx = 0; dpIdx < points.length; dpIdx++) {
                    const dp = points[dpIdx];
                    const assetKey = KeyframeStore.resolveAssetKeyForDataPoint(project, kf, dpIdx, dp);
                    if (!assetKey) continue;
                    const ksAsset = KeyframeStore.getAssetById(project, assetKey);
                    const bindingMeta = KeyframeStore.getBindingMeta(project, animation.uuid, kf.uuid, dpIdx);
                    const pose = typeof PalBridge !== 'undefined'
                        ? PalBridge.resolveWorldPose(dp, bindingMeta)
                        : {
                            locator: dp.locator && typeof Locator !== 'undefined'
                                ? Locator.all.find(l => l.name === dp.locator) || null
                                : null,
                            boneGroup: null,
                            position: new THREE.Vector3(),
                            quaternion: new THREE.Quaternion(),
                            role: 'primary',
                            viaPalBend: false
                        };

                    const emitterKey = `${animation.uuid}::${kf.uuid}::${dpIdx}`;

                    // Route strictly by owning format so every keyframe instance plays ONCE
                    if (ksAsset && (ksAsset.format === 'lumenfx_json' || ksAsset.format === 'photon_fx') && typeof LumenFxPreview !== 'undefined') {
                        touchedLumenKeys.add(emitterKey);
                        const directives = typeof LumenFxSchema !== 'undefined'
                            ? LumenFxSchema.parsePreEffectScript(dp.script || '')
                            : {};
                        const lumenPose = {
                            ...pose,
                            resolveLocatorWorldPos(targetName) {
                                if (!targetName) return null;
                                if (typeof PalBridge !== 'undefined') {
                                    const targetPose = PalBridge.resolveWorldPose(
                                        {locator: targetName},
                                        {participantRole: pose.role || 'primary'}
                                    );
                                    return targetPose?.position || null;
                                }
                                return null;
                            }
                        };
                        LumenFxPreview.renderInstanceAtTime(project, emitterKey, assetKey, diff, lumenPose, directives);
                        continue;
                    }
                    if (ksAsset && ksAsset.format === 'kbr_3d_particle' && typeof Kbr3dPreview !== 'undefined') {
                        touchedKbrKeys.add(emitterKey);
                        Kbr3dPreview.renderInstanceAtTime(project, emitterKey, assetKey, diff, pose, dp.script || '');
                        continue;
                    }

                    // Default: Snowstorm / Bedrock Wintersky enhanced renderer
                    const assetRecord = state.assets.get(assetKey);
                    if (!assetRecord) continue;

                    touchedSnowstormKeys.add(emitterKey);
                    let emitter = assetRecord.emitters.get(emitterKey);
                    if (diff >= 0) {
                        if (!emitter) {
                            emitter = new Wintersky.Emitter(scene, assetRecord.config);
                            patchEmitterInstance(emitter, animation.uuid, kf.uuid, dpIdx, assetRecord);
                            assetRecord.emitters.set(emitterKey, emitter);
                        }
                        emitter.__pc_anim_time = animTime;
                        emitter.__pc_participant_role = pose.role || 'primary';
                        emitter.__pc_via_pal_bend = Boolean(pose.viaPalBend);
                        positionEmitterForPose(emitter, pose);
                        emitter.jumpTo(diff);
                        emitter.__pc_last_diff = diff;
                    } else if (emitter) {
                        if (emitter.enabled || emitter.particles.length > 0 || emitter.__pc_rendered_zero || emitter.initialized || emitter.view_age > 0 || emitter.age > 0) {
                            if (typeof emitter.__pc_reset_for_replay === 'function') {
                                emitter.__pc_reset_for_replay();
                            } else {
                                emitter.stop(true);
                                emitter.age = 0;
                                emitter.view_age = 0;
                                emitter.initialized = false;
                                emitter.__pc_rendered_zero = false;
                            }
                        }
                        emitter.__pc_last_diff = diff;
                    }
                }
            }
        }

        // Reconcile emitters belonging to this animation across all renderers
        const animPrefix = `${animation.uuid}::`;
        for (const record of state.assets.values()) {
            for (const [emKey, em] of record.emitters.entries()) {
                if (emKey.startsWith(animPrefix) && !touchedSnowstormKeys.has(emKey)) {
                    disposeEmitter(em);
                    record.emitters.delete(emKey);
                }
            }
        }
        if (typeof LumenFxPreview !== 'undefined') {
            LumenFxPreview.reconcileAnimationInstances(project, animation.uuid, touchedLumenKeys);
        }
        if (typeof Kbr3dPreview !== 'undefined') {
            Kbr3dPreview.reconcileAnimationInstances(project, animation.uuid, touchedKbrKeys);
        }

        if (typeof Preview !== 'undefined' && Preview.selected?.camera) {
            updateFacingRotation(Preview.selected.camera);
        }
    }

    function reconcileActiveAnimations() {
        const project = typeof Project !== 'undefined' ? Project : null;
        const state = getProjectState(project, false);
        const playingAnims = new Set(
            (typeof Animation !== 'undefined' && Array.isArray(Animation.all))
                ? Animation.all.filter(a => a.playing).map(a => a.uuid)
                : []
        );
        if (state) {
            for (const record of state.assets.values()) {
                for (const [emKey, em] of record.emitters.entries()) {
                    const animUuid = emKey.split('::')[0];
                    if (!playingAnims.has(animUuid)) {
                        if (em.enabled || em.particles.length > 0 || em.initialized || em.view_age > 0) {
                            if (typeof em.__pc_reset_for_replay === 'function') {
                                em.__pc_reset_for_replay();
                            } else {
                                em.stop(true);
                                em.age = 0;
                                em.view_age = 0;
                                em.initialized = false;
                                em.__pc_rendered_zero = false;
                            }
                        }
                        if (em.local_space.parent) em.local_space.parent.remove(em.local_space);
                        if (em.global_space.parent) em.global_space.parent.remove(em.global_space);
                    }
                }
            }
        }
        if (!playingAnims.size) {
            if (typeof LumenFxPreview !== 'undefined') LumenFxPreview.detachProjectVisuals(project);
            if (typeof Kbr3dPreview !== 'undefined') Kbr3dPreview.detachProjectVisuals(project);
        }
    }

    function detachProjectVisuals(project) {
        const state = getProjectState(project, false);
        if (state) {
            for (const record of state.assets.values()) {
                for (const em of record.emitters.values()) {
                    if (em.tick_interval !== undefined) {
                        clearInterval(em.tick_interval);
                        delete em.tick_interval;
                    }
                    if (em.local_space?.parent) em.local_space.parent.remove(em.local_space);
                    if (em.global_space?.parent) em.global_space.parent.remove(em.global_space);
                }
            }
        }
        if (typeof LumenFxPreview !== 'undefined') LumenFxPreview.detachProjectVisuals(project);
        if (typeof Kbr3dPreview !== 'undefined') Kbr3dPreview.detachProjectVisuals(project);
    }

    function disposeEmitter(em) {
        if (!em) return;
        try {
            if (em.tick_interval !== undefined) {
                clearInterval(em.tick_interval);
                delete em.tick_interval;
            }
            em.stop(true);
            em.delete();
        } catch (_err) {}
    }

    function disposeProjectState(project) {
        const id = getProjectId(project);
        const state = projectStates.get(id);
        if (state) {
            for (const record of state.assets.values()) {
                for (const em of record.emitters.values()) {
                    disposeEmitter(em);
                }
                record.emitters.clear();
                try {
                    if (record.config?.texture) record.config.texture.dispose();
                } catch (_err) {}
            }
            state.assets.clear();
            projectStates.delete(id);
        }
        if (typeof LumenFxPreview !== 'undefined') LumenFxPreview.disposeProjectState(project);
        if (typeof Kbr3dPreview !== 'undefined') Kbr3dPreview.disposeProjectState(project);
    }

    function disposeAll() {
        for (const id of Array.from(projectStates.keys())) {
            disposeProjectState({uuid: id});
        }
        if (pcScene) {
            if (pcScene.space?.parent) pcScene.space.parent.remove(pcScene.space);
            for (const em of (pcScene.emitters || []).slice()) {
                disposeEmitter(em);
            }
            pcScene.emitters = [];
            pcScene = null;
        }
        if (typeof Canvas !== 'undefined' && Array.isArray(Canvas?.scene?.children)) {
            for (const child of Canvas.scene.children.slice()) {
                if (child && child.name === 'particlecue_snowstorm_space') {
                    Canvas.scene.remove(child);
                }
            }
        }
        if (typeof LumenFxPreview !== 'undefined') LumenFxPreview.disposeAll();
        if (typeof Kbr3dPreview !== 'undefined') Kbr3dPreview.disposeAll();
    }

    function updateFacingRotation(camera) {
        if (!enhancedEnabled || !pcScene || !camera) return;
        const state = getProjectState(null, false);
        if (!state) return;
        for (const record of state.assets.values()) {
            for (const em of record.emitters.values()) {
                if (em.particles && em.particles.length > 0) {
                    em.updateFacingRotation(camera);
                }
            }
        }
    }

    function setEnhancedEnabled(enabled) {
        const next = Boolean(enabled);
        if (enhancedEnabled === next) return;
        enhancedEnabled = next;
        if (!next) {
            detachProjectVisuals(typeof Project !== 'undefined' ? Project : null);
            if (pcScene?.space?.parent) pcScene.space.parent.remove(pcScene.space);
        } else {
            // Stop any native emitters before taking over
            if (typeof Animator !== 'undefined' && typeof Animator.resetParticles === 'function') {
                Animator.resetParticles(true);
            }
            attachSceneToCanvas();
        }
        if (typeof Animator !== 'undefined' && Animator.open && typeof Animator.preview === 'function') {
            Animator.preview();
        }
        if (typeof ParticleCuePanel !== 'undefined' && typeof ParticleCuePanel.refresh === 'function') {
            ParticleCuePanel.refresh();
        }
    }

    function isEnhancedEnabled() {
        return enhancedEnabled;
    }

    function getDiagnostics(project) {
        const state = getProjectState(project, false);
        let assetCount = 0;
        let emitterCount = 0;
        let liveParticleCount = 0;
        const details = [];
        if (state) {
            assetCount = state.assets.size;
            for (const [key, rec] of state.assets.entries()) {
                emitterCount += rec.emitters.size;
                let particles = 0;
                const emitterInfo = [];
                for (const [emKey, em] of rec.emitters.entries()) {
                    const count = em.particles ? em.particles.length : 0;
                    particles += count;
                    emitterInfo.push({
                        key: emKey,
                        enabled: Boolean(em.enabled),
                        initialized: Boolean(em.initialized),
                        age: Number(em.age || 0),
                        viewAge: Number(em.view_age || 0),
                        particles: count,
                        material: em.config.particle_appearance_material,
                        depthWrite: Boolean(em.material?.depthWrite),
                        transparent: Boolean(em.material?.transparent),
                        blending: em.material?.blending,
                        facingMode: em.config.particle_appearance_facing_camera_mode,
                        localPosition: Boolean(em.config.space_local_position),
                        localRotation: Boolean(em.config.space_local_rotation),
                        parentMode: em.parent_mode,
                        textureCategory: em.config.texture_source_category,
                        textureSize: Array.isArray(em.config.particle_texture_size) ? em.config.particle_texture_size.slice() : null,
                        currentFrames: (em.particles || []).slice(0, 4).map(p => p.current_frame)
                    });
                }
                liveParticleCount += particles;
                details.push({
                    assetKey: key,
                    identifier: rec.meta?.identifier || '',
                    textureRef: rec.meta?.textureRef || '',
                    textureCategory: rec.config?.texture_source_category || 'placeholder',
                    texturePath: rec.texturePath || '',
                    hasEmbeddedTexture: Boolean(rec.textureDataUrl),
                    emitters: emitterInfo
                });
            }
        }
        return {
            enhancedEnabled,
            assetCount,
            emitterCount,
            liveParticleCount,
            totalTrackedProjects: projectStates.size,
            sceneEmitterCount: pcScene ? pcScene.emitters.length : 0,
            details
        };
    }

    function installHooks() {
        if (installed) return;
        installed = true;

        // Hook EffectAnimator.prototype.displayFrame to own particle channel when enhanced mode is active
        if (typeof EffectAnimator !== 'undefined' && EffectAnimator.prototype?.displayFrame) {
            originals.displayFrame = EffectAnimator.prototype.displayFrame;
            EffectAnimator.prototype.displayFrame = function (in_loop) {
                if (!enhancedEnabled) {
                    return originals.displayFrame.call(this, in_loop);
                }
                const prevMuted = this.muted ? this.muted.particle : false;
                if (this.muted) this.muted.particle = true;
                try {
                    originals.displayFrame.call(this, in_loop);
                } finally {
                    if (this.muted) this.muted.particle = prevMuted;
                }
                displayEffectAnimator(this, in_loop);
            };
        }

        // Hook Animator.preview to reconcile stopped/inactive animations cleanly
        if (typeof Animator !== 'undefined' && typeof Animator.preview === 'function') {
            originals.animatorPreview = Animator.preview;
            Animator.preview = function (in_loop) {
                const res = originals.animatorPreview.call(this, in_loop);
                if (enhancedEnabled) {
                    reconcileActiveAnimations();
                }
                return res;
            };
        }

        // Hook Animator.resetParticles so leaving Animate mode also detaches ParticleCue visuals
        if (typeof Animator !== 'undefined' && typeof Animator.resetParticles === 'function') {
            originals.resetParticles = Animator.resetParticles;
            Animator.resetParticles = function (optimized) {
                const res = originals.resetParticles.call(this, optimized);
                detachProjectVisuals(typeof Project !== 'undefined' ? Project : null);
                if (pcScene?.space?.parent && (!Animator.open || !enhancedEnabled)) {
                    pcScene.space.parent.remove(pcScene.space);
                }
                return res;
            };
        }

        // Hook WinterskyScene.updateFacingRotation so every camera move rotates ParticleCue billboards too
        if (typeof WinterskyScene !== 'undefined' && typeof WinterskyScene.updateFacingRotation === 'function') {
            originals.updateFacingRotation = WinterskyScene.updateFacingRotation;
            WinterskyScene.updateFacingRotation = function (camera) {
                const res = originals.updateFacingRotation.call(this, camera);
                updateFacingRotation(camera);
                return res;
            };
        }

        // Hook project switch and close events to prevent cross-project leaks
        const onUnselect = ({project}) => {
            detachProjectVisuals(project);
        };
        const onSelect = () => {
            attachSceneToCanvas();
            if (typeof Animator !== 'undefined' && Animator.open && typeof Animator.preview === 'function') {
                Animator.preview();
            }
        };
        const onClose = ({project}) => {
            disposeProjectState(project);
        };

        Blockbench.on('unselect_project', onUnselect);
        Blockbench.on('select_project', onSelect);
        Blockbench.on('close_project', onClose);
        eventCleanups.push(
            () => Blockbench.removeListener('unselect_project', onUnselect),
            () => Blockbench.removeListener('select_project', onSelect),
            () => Blockbench.removeListener('close_project', onClose)
        );
    }

    function uninstallHooks() {
        if (!installed) return;
        installed = false;

        if (originals.displayFrame && typeof EffectAnimator !== 'undefined') {
            EffectAnimator.prototype.displayFrame = originals.displayFrame;
        }
        if (originals.animatorPreview && typeof Animator !== 'undefined') {
            Animator.preview = originals.animatorPreview;
        }
        if (originals.resetParticles && typeof Animator !== 'undefined') {
            Animator.resetParticles = originals.resetParticles;
        }
        if (originals.updateFacingRotation && typeof WinterskyScene !== 'undefined') {
            WinterskyScene.updateFacingRotation = originals.updateFacingRotation;
        }
        while (eventCleanups.length) {
            try { eventCleanups.pop()(); } catch (_err) {}
        }
        disposeAll();
    }

    return {
        installHooks,
        uninstallHooks,
        registerOrUpdateAsset,
        updateAssetTexture,
        displayEffectAnimator,
        detachProjectVisuals,
        disposeProjectState,
        disposeAll,
        setEnhancedEnabled,
        isEnhancedEnabled,
        getDiagnostics,
        getProjectState
    };
})();
