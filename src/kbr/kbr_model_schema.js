const KbrModelSchema = (() => {
    const MODEL_PARTICLE_TYPE = 'kltyton_bedrock_runtime:model_particle';
    const MODEL_APPEARANCE_KEYS = [
        'kltyton_bedrock_runtime:model_appearance',
        'thr_dim_particle:appearance'
    ];
    const VALID_VARIANTS = ['geometry', 'geckolib', 'poly_mesh', 'hardcode'];
    const VALID_MATERIALS = ['solid', 'cutout', 'cutout_mipped', 'translucent'];

    function safeParseJson(rawText) {
        if (typeof rawText === 'object' && rawText !== null) return rawText;
        if (typeof rawText !== 'string' || !rawText.trim()) return null;
        try {
            return JSON.parse(rawText);
        } catch (_err) {
            try {
                const stripped = rawText
                    .replace(/\/\*[\s\S]*?\*\//g, '')
                    .replace(/^\s*\/\/.*$/gm, '');
                return JSON.parse(stripped);
            } catch (_err2) {
                return null;
            }
        }
    }

    function getModelAppearance(json) {
        const comps = json?.particle_effect?.components;
        if (!comps || typeof comps !== 'object') return null;
        for (const key of MODEL_APPEARANCE_KEYS) {
            if (comps[key] && typeof comps[key] === 'object') {
                return {key, value: comps[key]};
            }
        }
        return null;
    }

    function canParse(rawText, filePath) {
        const json = safeParseJson(rawText);
        if (!json || typeof json !== 'object') return false;
        const pe = json.particle_effect;
        if (!pe || typeof pe !== 'object') return false;
        const descType = String(pe.description?.type || '').trim().toLowerCase();
        if (descType === MODEL_PARTICLE_TYPE) return true;
        if (getModelAppearance(json)) return true;
        if (typeof filePath === 'string' && /particle_definitions[\\/]/i.test(filePath) && descType.includes('model_particle')) {
            return true;
        }
        return false;
    }

    function normalizeVariant(raw) {
        const v = String(raw || 'geometry').trim().toLowerCase();
        if (v === 'hardcode' || v === 'hardcoded' || v === 'modelpart') return 'hardcode';
        if (v === 'geckolib' || v === 'gecko') return 'geckolib';
        if (v === 'poly_mesh' || v === 'polymesh' || v === 'mesh') return 'poly_mesh';
        return 'geometry';
    }

    function normalizeMaterial(raw) {
        const m = String(raw || 'solid').trim().toLowerCase();
        if (VALID_MATERIALS.includes(m)) return m;
        if (m === 'alpha' || m === 'blend') return 'translucent';
        return 'solid';
    }

    function parseDescriptor(rawTextOrObj) {
        const json = safeParseJson(rawTextOrObj);
        if (!json || typeof json !== 'object') return null;
        const modelId = String(json.model_id || '').trim();
        if (!modelId) return null;
        return {
            variant: normalizeVariant(json.variant),
            model_id: modelId,
            texture: String(json.texture || '').trim(),
            material: normalizeMaterial(json.material),
            double_sided: Boolean(json.double_sided),
            raw: json
        };
    }

    function parseNamespacedId(id, defaultNs = 'minecraft') {
        const clean = String(id || '').trim();
        if (!clean) return null;
        const idx = clean.indexOf(':');
        return {
            namespace: idx > 0 ? clean.slice(0, idx) : defaultNs,
            path: (idx > 0 ? clean.slice(idx + 1) : clean).replace(/^\/+/, '')
        };
    }

    function collectCandidateRoots(sourceFilePath, extraRoots = []) {
        const roots = [];
        const add = (r) => {
            if (!r || Platform.isVirtualPath(r)) return;
            const norm = Platform.normalizeFsPath(r);
            if (!roots.includes(norm)) roots.push(norm);
        };
        if (sourceFilePath && !Platform.isVirtualPath(sourceFilePath)) {
            const posix = Platform.toPosixPath(sourceFilePath);
            const segs = posix.split('/');
            const assetsIdx = segs.lastIndexOf('assets');
            if (assetsIdx > 0) add(segs.slice(0, assetsIdx).join('/'));
            let cur = Platform.dirname(sourceFilePath);
            for (let i = 0; i < 6; i++) {
                add(cur);
                const parent = Platform.dirname(cur);
                if (!parent || parent === cur) break;
                cur = parent;
            }
        }
        for (const r of extraRoots) add(r);
        return roots;
    }

    function resolveDescriptorOnDisk(modelRef, sourceFilePath, extraRoots = []) {
        const parsed = parseNamespacedId(modelRef, 'kltyton_bedrock_runtime');
        if (!parsed) return null;
        const subPath = parsed.path.endsWith('.json') ? parsed.path : `${parsed.path}.json`;
        const roots = collectCandidateRoots(sourceFilePath, extraRoots);
        for (const root of roots) {
            const packPath = Platform.joinPath(root, 'assets', parsed.namespace, 'particle_models', subPath);
            if (Platform.fileExists(packPath)) return packPath;
            const flatPath = Platform.joinPath(root, 'particle_models', subPath);
            if (Platform.fileExists(flatPath)) return flatPath;
            const baseOnly = Platform.joinPath(root, Platform.basename(subPath));
            if (Platform.fileExists(baseOnly)) return baseOnly;
        }
        return null;
    }

    function resolveGeometryFileOnDisk(descriptor, descriptorOrDefPath, extraRoots = []) {
        if (!descriptor || descriptor.variant === 'hardcode') return null;
        const parsed = parseNamespacedId(descriptor.model_id, 'minecraft');
        if (!parsed) return null;
        const roots = collectCandidateRoots(descriptorOrDefPath, extraRoots);
        const rawPath = parsed.path;

        const candidatesRel = [];
        if (descriptor.variant === 'geometry') {
            const stripped = rawPath.replace(/^models\//, '').replace(/\.json$/i, '');
            candidatesRel.push(`assets/${parsed.namespace}/models/${stripped}.json`);
            candidatesRel.push(`models/${stripped}.json`);
        } else {
            // geckolib or poly_mesh
            const withGeo = rawPath.endsWith('.json') ? rawPath : `${rawPath}.geo.json`;
            const withJson = rawPath.endsWith('.json') ? rawPath : `${rawPath}.json`;
            candidatesRel.push(`assets/${parsed.namespace}/${withGeo}`);
            candidatesRel.push(`assets/${parsed.namespace}/geo/${withGeo}`);
            candidatesRel.push(`assets/${parsed.namespace}/models/${withGeo}`);
            candidatesRel.push(`assets/${parsed.namespace}/${withJson}`);
            candidatesRel.push(`geo/${withGeo}`);
            candidatesRel.push(`models/${withGeo}`);
        }
        for (const root of roots) {
            for (const rel of candidatesRel) {
                const full = Platform.joinPath(root, rel);
                if (Platform.fileExists(full)) return full;
            }
            const base = Platform.joinPath(root, Platform.basename(candidatesRel[0]));
            if (Platform.fileExists(base)) return base;
        }
        return null;
    }

    function resolveTextureOnDisk(textureRef, sourceFilePath, extraRoots = []) {
        if (!textureRef) return null;
        const parsed = parseNamespacedId(textureRef, 'minecraft');
        if (!parsed) return null;
        let p = parsed.path;
        if (!p.startsWith('textures/')) p = `textures/${p}`;
        if (!/\.(png|jpg|jpeg|webp|tga)$/i.test(p)) p += '.png';
        const roots = collectCandidateRoots(sourceFilePath, extraRoots);
        for (const root of roots) {
            const packPath = Platform.joinPath(root, 'assets', parsed.namespace, p);
            if (Platform.fileExists(packPath)) return packPath;
            const relPath = Platform.joinPath(root, p);
            if (Platform.fileExists(relPath)) return relPath;
            const baseOnly = Platform.joinPath(root, Platform.basename(p));
            if (Platform.fileExists(baseOnly)) return baseOnly;
        }
        return null;
    }

    function collectReferencedModels(appearance) {
        const refs = [];
        const add = (m) => {
            if (typeof m === 'string' && m.trim() && !refs.includes(m.trim())) {
                refs.push(m.trim());
            }
        };
        if (!appearance || typeof appearance !== 'object') return refs;
        add(appearance.model);
        const frames = appearance.model_animation?.type_frames;
        const walkFrame = (entry) => {
            if (typeof entry === 'string') {
                add(entry);
            } else if (Array.isArray(entry)) {
                entry.forEach(walkFrame);
            } else if (entry && typeof entry === 'object') {
                add(entry.model_type || entry.model || entry.model_id);
            }
        };
        if (frames !== undefined) walkFrame(frames);
        return refs;
    }

    function inspect(rawText, filePath, extraRoots = []) {
        const json = safeParseJson(rawText);
        if (!canParse(json, filePath)) return null;
        const pe = json.particle_effect;
        const desc = pe.description || {};
        const appearanceEntry = getModelAppearance(json);
        const appearance = appearanceEntry?.value || {};
        const modelRefs = collectReferencedModels(appearance);

        const descriptors = [];
        const missingDependencies = [];
        let primaryTextureRef = desc.basic_render_parameters?.texture || '';
        let primaryTexturePath = '';

        for (const mRef of modelRefs) {
            const descPath = resolveDescriptorOnDisk(mRef, filePath, extraRoots);
            let parsedDesc = null;
            let rawDescText = '';
            let geomPath = '';
            let texPath = '';

            if (descPath) {
                rawDescText = Platform.readTextFile(descPath) || '';
                parsedDesc = parseDescriptor(rawDescText);
            }
            if (parsedDesc) {
                if (parsedDesc.variant !== 'hardcode') {
                    geomPath = resolveGeometryFileOnDisk(parsedDesc, descPath || filePath, extraRoots) || '';
                    if (!geomPath) {
                        missingDependencies.push({type: 'kbr_geometry', ref: parsedDesc.model_id, owner: mRef});
                    }
                }
                if (parsedDesc.texture) {
                    texPath = resolveTextureOnDisk(parsedDesc.texture, descPath || filePath, extraRoots) || '';
                    if (!primaryTextureRef) {
                        primaryTextureRef = parsedDesc.texture;
                        primaryTexturePath = texPath;
                    }
                    if (!texPath && !parsedDesc.texture.startsWith('minecraft:')) {
                        missingDependencies.push({type: 'texture', ref: parsedDesc.texture, owner: mRef});
                    }
                }
            } else {
                missingDependencies.push({type: 'kbr_model_descriptor', ref: mRef});
            }

            descriptors.push({
                ref: mRef,
                descriptorPath: descPath || '',
                descriptorRawText: rawDescText,
                descriptor: parsedDesc,
                geometryPath: geomPath,
                texturePath: texPath,
                isHardcode: Boolean(parsedDesc && parsedDesc.variant === 'hardcode')
            });
        }

        const isBuiltinTex = !primaryTextureRef || primaryTextureRef.startsWith('minecraft:') || primaryTextureRef.startsWith('textures/particle/particles');

        return {
            format: 'kbr_3d_particle',
            identifier: String(desc.identifier || '').trim() || Platform.basename(filePath || 'kbr_particle').replace(/\.json$/i, ''),
            particleType: String(desc.type || MODEL_PARTICLE_TYPE),
            appearanceKey: appearanceEntry?.key || MODEL_APPEARANCE_KEYS[0],
            appearance,
            modelRefs,
            descriptors,
            textureRef: primaryTextureRef,
            texturePath: primaryTexturePath,
            isBuiltinTexture: isBuiltinTex,
            missingDependencies,
            json,
            rawText: typeof rawText === 'string' ? rawText : JSON.stringify(json, null, 2)
        };
    }

    function validateModelJsonForVariant(modelJson, variant) {
        const v = normalizeVariant(variant || 'geckolib');
        if (v === 'hardcode') {
            return {ok: true, reason: ''};
        }
        if (!modelJson || typeof modelJson !== 'object') {
            return {ok: false, reason: `Variant "${v}" has no companion model JSON loaded.`};
        }
        const hasElements = Array.isArray(modelJson.elements) && modelJson.elements.length > 0;
        const geos = Array.isArray(modelJson['minecraft:geometry']) ? modelJson['minecraft:geometry'] : [];
        let hasCubes = false;
        let hasPolyMesh = false;
        for (const g of geos) {
            for (const b of (Array.isArray(g?.bones) ? g.bones : [])) {
                if (Array.isArray(b?.cubes) && b.cubes.length > 0) hasCubes = true;
                if (b?.poly_mesh && Array.isArray(b.poly_mesh.positions) && Array.isArray(b.poly_mesh.polys) && b.poly_mesh.polys.length > 0) {
                    hasPolyMesh = true;
                }
            }
        }

        if (v === 'geometry') {
            if (hasElements) return {ok: true, reason: ''};
            if (geos.length) {
                return {ok: false, reason: 'Model format mismatch: variant "geometry" expects vanilla Minecraft elements[], but model contains Bedrock/GeckoLib "minecraft:geometry".'};
            }
            return {ok: false, reason: 'Model format mismatch: variant "geometry" requires non-empty vanilla Minecraft elements[].'};
        }
        if (v === 'geckolib') {
            if (hasCubes) return {ok: true, reason: ''};
            if (hasElements) {
                return {ok: false, reason: 'Model format mismatch: variant "geckolib" expects "minecraft:geometry" bones[].cubes[], but model contains vanilla elements[].'};
            }
            if (hasPolyMesh) {
                return {ok: false, reason: 'Model format mismatch: variant "geckolib" expects cube geometry, but model contains poly_mesh data.'};
            }
            return {ok: false, reason: 'Model format mismatch: variant "geckolib" requires "minecraft:geometry" with cubes[].'};
        }
        if (v === 'poly_mesh') {
            if (hasPolyMesh) return {ok: true, reason: ''};
            if (hasCubes) {
                return {ok: false, reason: 'Model format mismatch: variant "poly_mesh" expects bones[].poly_mesh, but model contains GeckoLib cubes[].'};
            }
            if (hasElements) {
                return {ok: false, reason: 'Model format mismatch: variant "poly_mesh" expects bones[].poly_mesh, but model contains vanilla elements[].'};
            }
            return {ok: false, reason: 'Model format mismatch: variant "poly_mesh" requires "minecraft:geometry" with poly_mesh.'};
        }
        return {ok: true, reason: ''};
    }

    /**
     * Build a Three.js BufferGeometry from either:
     * - Minecraft vanilla block/item model JSON (`elements[]`) -> KBR variant `geometry`
     * - Bedrock / GeckoLib `.geo.json` (`minecraft:geometry[].bones[].cubes[]` or `poly_mesh`) -> KBR variants `geckolib` / `poly_mesh`
     */
    function buildGeometryFromModelJson(modelJson, variant) {
        if (!modelJson || typeof modelJson !== 'object' || typeof THREE === 'undefined') return null;
        const normVariant = variant ? normalizeVariant(variant) : '';
        if (normVariant === 'hardcode') return null;
        const positions = [];
        const normals = [];
        const uvs = [];
        const indices = [];

        const pushQuad = (v0, v1, v2, v3, n, uv0, uv1, uv2, uv3) => {
            const base = positions.length / 3;
            positions.push(...v0, ...v1, ...v2, ...v3);
            normals.push(...n, ...n, ...n, ...n);
            uvs.push(...uv0, ...uv1, ...uv2, ...uv3);
            indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
        };

        const pushBox = (x0, y0, z0, x1, y1, z1, texW = 16, texH = 16, uvOrigin = [0, 0]) => {
            const u0 = (uvOrigin[0] || 0) / Math.max(1, texW);
            const v0 = 1 - (uvOrigin[1] || 0) / Math.max(1, texH);
            const u1 = Math.min(1, u0 + Math.abs(x1 - x0) * 16 / Math.max(1, texW));
            const v1 = Math.max(0, v0 - Math.abs(y1 - y0) * 16 / Math.max(1, texH));
            // +Z front
            pushQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [u0, v1], [u1, v1], [u1, v0], [u0, v0]);
            // -Z back
            pushQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [u0, v1], [u1, v1], [u1, v0], [u0, v0]);
            // +Y top
            pushQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [u0, v1], [u1, v1], [u1, v0], [u0, v0]);
            // -Y bottom
            pushQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [u0, v1], [u1, v1], [u1, v0], [u0, v0]);
            // +X right
            pushQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [u0, v1], [u1, v1], [u1, v0], [u0, v0]);
            // -X left
            pushQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [u0, v1], [u1, v1], [u1, v0], [u0, v0]);
        };

        // 1. Minecraft vanilla JSON model (`elements`) -> strictly for `geometry` (or unspecified variant)
        if ((!normVariant || normVariant === 'geometry') && Array.isArray(modelJson.elements) && modelJson.elements.length) {
            const texSize = Array.isArray(modelJson.texture_size) ? modelJson.texture_size : [16, 16];
            for (const el of modelJson.elements) {
                if (!Array.isArray(el.from) || !Array.isArray(el.to)) continue;
                // Center around block center (8, 8, 8) and convert to blocks (/16)
                const x0 = (el.from[0] - 8) / 16;
                const y0 = (el.from[1] - 8) / 16;
                const z0 = (el.from[2] - 8) / 16;
                const x1 = (el.to[0] - 8) / 16;
                const y1 = (el.to[1] - 8) / 16;
                const z1 = (el.to[2] - 8) / 16;
                pushBox(x0, y0, z0, x1, y1, z1, texSize[0], texSize[1], [0, 0]);
            }
        }

        // 2. Bedrock / GeckoLib .geo.json (`minecraft:geometry`) -> strictly for `geckolib` or `poly_mesh` (or unspecified)
        const geos = Array.isArray(modelJson['minecraft:geometry']) ? modelJson['minecraft:geometry'] : [];
        if (geos.length && (!normVariant || normVariant === 'geckolib' || normVariant === 'poly_mesh')) {
            const g0 = geos[0];
            const texW = Number(g0.description?.texture_width) || 16;
            const texH = Number(g0.description?.texture_height) || 16;
            const bones = Array.isArray(g0.bones) ? g0.bones : [];
            for (const bone of bones) {
                if ((!normVariant || normVariant === 'geckolib') && Array.isArray(bone.cubes)) {
                    for (const cube of bone.cubes) {
                        const o = Array.isArray(cube.origin) ? cube.origin : [0, 0, 0];
                        const s = Array.isArray(cube.size) ? cube.size : [1, 1, 1];
                        const inf = Number(cube.inflate) || 0;
                        const x0 = (o[0] - inf) / 16;
                        const y0 = (o[1] - inf) / 16;
                        const z0 = (o[2] - inf) / 16;
                        const x1 = (o[0] + s[0] + inf) / 16;
                        const y1 = (o[1] + s[1] + inf) / 16;
                        const z1 = (o[2] + s[2] + inf) / 16;
                        const uvOrig = Array.isArray(cube.uv) ? cube.uv : [0, 0];
                        pushBox(x0, y0, z0, x1, y1, z1, texW, texH, uvOrig);
                    }
                }
                if ((!normVariant || normVariant === 'poly_mesh') && bone.poly_mesh && Array.isArray(bone.poly_mesh.positions) && Array.isArray(bone.poly_mesh.polys)) {
                    const pm = bone.poly_mesh;
                    const pmPos = pm.positions;
                    const pmNorm = Array.isArray(pm.normals) ? pm.normals : [];
                    const pmUv = Array.isArray(pm.uvs) ? pm.uvs : [];
                    const normUv = Boolean(pm.normalized_uvs);
                    const scale = 1 / 16;
                    for (const poly of pm.polys) {
                        if (!Array.isArray(poly) || poly.length < 3) continue;
                        const base = positions.length / 3;
                        for (const vert of poly) {
                            const pi = Array.isArray(vert) ? vert[0] : 0;
                            const ni = Array.isArray(vert) ? vert[1] : 0;
                            const ui = Array.isArray(vert) ? vert[2] : 0;
                            const p = pmPos[pi] || [0, 0, 0];
                            const n = pmNorm[ni] || [0, 1, 0];
                            const uv = pmUv[ui] || [0, 0];
                            positions.push(p[0] * scale, p[1] * scale, p[2] * scale);
                            normals.push(n[0], n[1], n[2]);
                            uvs.push(normUv ? uv[0] : uv[0] / texW, normUv ? uv[1] : uv[1] / texH);
                        }
                        for (let i = 1; i + 1 < poly.length; i++) {
                            indices.push(base, base + i, base + i + 1);
                        }
                    }
                }
            }
        }

        if (!positions.length) return null;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeBoundingSphere();
        return geo;
    }

    /**
     * Build a KBR 3D particle preset pair:
     * - particleDefinition: `assets/<ns>/particle_definitions/<id>.json`
     * - modelDescriptor: `assets/<ns>/particle_models/<modelName>.json`
     * - geometryJson: optional companion model json (for geometry/geckolib/poly_mesh)
     */
    function createPreset(options = {}) {
        const ns = Platform.sanitizeFilename(options.namespace || 'particlecue').toLowerCase();
        const id = Platform.sanitizeFilename(options.id || 'crystal_shard').toLowerCase();
        const variant = normalizeVariant(options.variant || 'geckolib');
        const material = normalizeMaterial(options.material || 'cutout');
        const doubleSided = Boolean(options.double_sided);
        const modelDescriptorId = `${ns}:${id}_model`;
        const textureId = options.texture || `${ns}:particle/${id}`;

        let modelId = `${ns}:geo/${id}.geo.json`;
        if (variant === 'geometry') modelId = `${ns}:particle/${id}`;
        else if (variant === 'hardcode') modelId = `${ns}:builtin_${id}`;

        const modelDescriptor = {
            variant,
            model_id: modelId,
            texture: textureId,
            material,
            double_sided: doubleSided
        };

        const particleDefinition = {
            format_version: '1.10.0',
            particle_effect: {
                description: {
                    identifier: `${ns}:${id}`,
                    type: MODEL_PARTICLE_TYPE,
                    basic_render_parameters: {
                        material: material === 'translucent' ? 'particles_blend' : 'particles_alpha',
                        texture: textureId
                    }
                },
                components: {
                    'minecraft:emitter_local_space': {
                        position: Boolean(options.localPosition),
                        rotation: Boolean(options.localRotation)
                    },
                    'minecraft:emitter_rate_steady': {
                        spawn_rate: Number(options.spawnRate ?? 14),
                        max_particles: Number(options.maxParticles ?? 64)
                    },
                    'minecraft:emitter_lifetime_looping': {
                        active_time: Number(options.activeTime ?? 2.0)
                    },
                    'minecraft:emitter_shape_sphere': {
                        radius: Number(options.radius ?? 0.35),
                        direction: 'outwards'
                    },
                    'minecraft:particle_lifetime_expression': {
                        max_lifetime: Number(options.maxLifetime ?? 1.4)
                    },
                    'minecraft:particle_initial_speed': Number(options.initialSpeed ?? 2.6),
                    'minecraft:particle_motion_dynamic': {
                        linear_acceleration: [0, Number(options.gravity ?? -4.5), 0],
                        linear_drag_coefficient: Number(options.drag ?? 0.35),
                        rotation_acceleration: Number(options.rotationAccel ?? 45)
                    },
                    'minecraft:particle_initial_spin': {
                        rotation: 0,
                        rotation_rate: Number(options.spinRate ?? 120)
                    },
                    'minecraft:particle_motion_collision': {
                        enabled: Boolean(options.collision),
                        collision_drag: 0.25,
                        coefficient_of_restitution: 0.45,
                        collision_radius: 0.12
                    },
                    'kltyton_bedrock_runtime:model_appearance': {
                        size: Array.isArray(options.size) ? options.size : [0.55, 0.55, 0.55],
                        face_camera_mode: options.faceCameraMode || 'direction_z',
                        direction: {
                            mode: 'derive_from_velocity',
                            min_speed_threshold: 0.05
                        },
                        model: modelDescriptorId,
                        model_animation: {
                            type_frames: [modelDescriptorId],
                            frames_per_second: 8,
                            stretch_to_lifetime: false,
                            loop: true
                        }
                    },
                    'minecraft:particle_appearance_tinting': {
                        color: [1.0, 0.85, 0.45, 1.0]
                    }
                }
            }
        };

        let geometryJson = null;
        if (variant === 'geometry') {
            geometryJson = {
                texture_size: [16, 16],
                textures: {
                    '0': textureId,
                    particle: textureId
                },
                elements: [
                    {
                        from: [5, 2, 5],
                        to: [11, 14, 11],
                        faces: {
                            north: {uv: [0, 0, 16, 16], texture: '#0'},
                            east: {uv: [0, 0, 16, 16], texture: '#0'},
                            south: {uv: [0, 0, 16, 16], texture: '#0'},
                            west: {uv: [0, 0, 16, 16], texture: '#0'},
                            up: {uv: [0, 0, 16, 16], texture: '#0'},
                            down: {uv: [0, 0, 16, 16], texture: '#0'}
                        }
                    }
                ]
            };
        } else if (variant === 'geckolib') {
            geometryJson = {
                format_version: '1.12.0',
                'minecraft:geometry': [
                    {
                        description: {
                            identifier: `geometry.${id}`,
                            texture_width: 16,
                            texture_height: 16
                        },
                        bones: [
                            {
                                name: 'shard',
                                pivot: [0, 0, 0],
                                cubes: [
                                    {origin: [-3, -5, -3], size: [6, 10, 6], uv: [0, 0]}
                                ]
                            }
                        ]
                    }
                ]
            };
        } else if (variant === 'poly_mesh') {
            geometryJson = {
                format_version: '1.12.0',
                'minecraft:geometry': [
                    {
                        description: {
                            identifier: `geometry.${id}`,
                            texture_width: 16,
                            texture_height: 16
                        },
                        bones: [
                            {
                                name: 'crystal',
                                pivot: [0, 0, 0],
                                poly_mesh: {
                                    normalized_uvs: true,
                                    positions: [
                                        [0, 8, 0],
                                        [-5, 0, 5],
                                        [5, 0, 5],
                                        [5, 0, -5],
                                        [-5, 0, -5],
                                        [0, -8, 0]
                                    ],
                                    normals: [
                                        [0, 1, 0],
                                        [0, 0, 1],
                                        [1, 0, 0],
                                        [0, 0, -1],
                                        [-1, 0, 0],
                                        [0, -1, 0]
                                    ],
                                    uvs: [
                                        [0.5, 1.0],
                                        [0.0, 0.5],
                                        [1.0, 0.5],
                                        [0.5, 0.0]
                                    ],
                                    polys: [
                                        [[0, 0, 0], [1, 1, 1], [2, 1, 2]],
                                        [[0, 0, 0], [2, 2, 1], [3, 2, 2]],
                                        [[0, 0, 0], [3, 3, 1], [4, 3, 2]],
                                        [[0, 0, 0], [4, 4, 1], [1, 4, 2]],
                                        [[5, 5, 3], [2, 1, 2], [1, 1, 1]],
                                        [[5, 5, 3], [3, 2, 2], [2, 2, 1]],
                                        [[5, 5, 3], [4, 3, 2], [3, 3, 1]],
                                        [[5, 5, 3], [1, 4, 2], [4, 4, 1]]
                                    ]
                                }
                            }
                        ]
                    }
                ]
            };
        }

        return {
            namespace: ns,
            id,
            modelDescriptorId,
            particleDefinition,
            modelDescriptor,
            geometryJson
        };
    }

    /**
     * Export a complete KBR 3D particle resource-pack structure into `outputRootDir`:
     * - `assets/<ns>/particle_definitions/<id>.json`
     * - `assets/<ns>/particle_models/<model>.json`
     * - companion geometry file (when variant != hardcode)
     * - companion texture file (when bytes/dataUrl/path available)
     */
    function exportResourcePackBundle(outputRootDir, bundle) {
        const ns = Platform.sanitizeFilename(bundle.namespace || 'particlecue').toLowerCase();
        const id = Platform.sanitizeFilename(bundle.id || 'particle').toLowerCase();
        const defPath = Platform.joinPath(outputRootDir, 'assets', ns, 'particle_definitions', `${id}.json`);
        Platform.writeTextFile(defPath, JSON.stringify(bundle.particleDefinition, null, 2), outputRootDir);

        const descParsed = parseNamespacedId(bundle.modelDescriptorId || `${ns}:${id}_model`, ns);
        const descPath = Platform.joinPath(
            outputRootDir,
            'assets',
            descParsed.namespace,
            'particle_models',
            `${descParsed.path.replace(/\.json$/i, '')}.json`
        );
        Platform.writeTextFile(descPath, JSON.stringify(bundle.modelDescriptor, null, 2), outputRootDir);

        let geometryPath = '';
        if (bundle.geometryJson && bundle.modelDescriptor?.variant !== 'hardcode') {
            const mParsed = parseNamespacedId(bundle.modelDescriptor.model_id, ns);
            if (bundle.modelDescriptor.variant === 'geometry') {
                const stripped = mParsed.path.replace(/^models\//, '').replace(/\.json$/i, '');
                geometryPath = Platform.joinPath(outputRootDir, 'assets', mParsed.namespace, 'models', `${stripped}.json`);
            } else {
                const p = mParsed.path.endsWith('.json') ? mParsed.path : `${mParsed.path}.geo.json`;
                geometryPath = Platform.joinPath(outputRootDir, 'assets', mParsed.namespace, p);
            }
            Platform.writeTextFile(geometryPath, JSON.stringify(bundle.geometryJson, null, 2), outputRootDir);
        }

        let texturePath = '';
        if (bundle.textureBytes && bundle.modelDescriptor?.texture) {
            const tParsed = parseNamespacedId(bundle.modelDescriptor.texture, ns);
            let tp = tParsed.path;
            if (!tp.startsWith('textures/')) tp = `textures/${tp}`;
            if (!tp.endsWith('.png')) tp += '.png';
            texturePath = Platform.joinPath(outputRootDir, 'assets', tParsed.namespace, tp);
            Platform.writeBinaryFile(texturePath, bundle.textureBytes, outputRootDir);
        }

        return {
            definitionPath: defPath,
            descriptorPath: descPath,
            geometryPath,
            texturePath
        };
    }

    function registerFormat() {
        FormatRegistry.register({
            id: 'kbr_3d_particle',
            label: 'KBR 3D Particle (KltytonBedrockRuntime)',
            extensions: ['.json'],
            canParse,
            inspect
        });
    }

    return {
        MODEL_PARTICLE_TYPE,
        MODEL_APPEARANCE_KEYS,
        VALID_VARIANTS,
        VALID_MATERIALS,
        safeParseJson,
        canParse,
        normalizeVariant,
        normalizeMaterial,
        parseDescriptor,
        parseNamespacedId,
        resolveDescriptorOnDisk,
        resolveGeometryFileOnDisk,
        resolveTextureOnDisk,
        inspect,
        validateModelJsonForVariant,
        buildGeometryFromModelJson,
        createPreset,
        exportResourcePackBundle,
        registerFormat
    };
})();
