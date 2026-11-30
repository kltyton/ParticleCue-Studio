const LumenFxSchema = (() => {
    const LFMH_MAGIC = 0x484d464c; // "LFMH" little-endian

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

    function canParse(rawText, filePath) {
        const json = safeParseJson(rawText);
        if (!json || typeof json !== 'object') return false;
        if (json.particle_effect) return false; // Snowstorm or KBR
        const hasFormatV1 = Number(json.format_version) === 1 || json.format_version === '1';
        const hasLumenFields = Boolean(
            Array.isArray(json.emitters)
            || (json.materials && typeof json.materials === 'object')
            || (json.niagara && typeof json.niagara === 'object')
            || Array.isArray(json.lights)
            || Array.isArray(json.volumes)
            || Array.isArray(json.decals)
        );
        if (hasFormatV1 && hasLumenFields) return true;
        if (typeof filePath === 'string' && /lumenfx[\\/].*\.json$/i.test(filePath) && hasLumenFields) return true;
        return false;
    }

    function detectOriginKind(json) {
        if (!json || typeof json !== 'object') return 'lumenfx_native';
        if (json.effekseer_metadata && typeof json.effekseer_metadata === 'object') return 'effekseer';
        if ((json.niagara && typeof json.niagara === 'object') || (json.unreal_metadata && typeof json.unreal_metadata === 'object')) return 'ue_niagara';
        const emitters = Array.isArray(json.emitters) ? json.emitters : [];
        for (const em of emitters) {
            if (!em || typeof em !== 'object') continue;
            if (em.sim_cache || em.gpu_program || em.spawn_program || em.update_program || em.integrator === 'niagara') {
                return 'ue_niagara';
            }
            if (em.shape?.unity || em.unity) {
                return 'unity_shuriken';
            }
        }
        return 'lumenfx_native';
    }

    function parseNamespacedResourcePath(resId, defaultSubdir, defaultExt) {
        const clean = String(resId || '').trim();
        if (!clean) return null;
        const colon = clean.indexOf(':');
        const ns = colon > 0 ? clean.slice(0, colon) : 'minecraft';
        let p = colon > 0 ? clean.slice(colon + 1) : clean;
        p = Platform.toPosixPath(p).replace(/^\/+/, '');
        if (defaultSubdir && !p.startsWith(`${defaultSubdir}/`) && !p.startsWith('textures/') && !p.startsWith('shaders/') && !p.startsWith('lumenfx/')) {
            p = `${defaultSubdir}/${p}`;
        }
        if (defaultExt && !p.toLowerCase().endsWith(defaultExt.toLowerCase())) {
            p += defaultExt;
        }
        return {namespace: ns, relativeInNamespace: p, packPath: `assets/${ns}/${p}`};
    }

    function resolveResourceOnDisk(resId, sourceFilePath, defaultSubdir, defaultExt, extraRoots = []) {
        const parsed = parseNamespacedResourcePath(resId, defaultSubdir, defaultExt);
        if (!parsed) return null;

        const roots = [];
        const addRoot = (r) => {
            if (!r || Platform.isVirtualPath(r)) return;
            const norm = Platform.normalizeFsPath(r);
            if (!roots.includes(norm)) roots.push(norm);
        };

        if (sourceFilePath && !Platform.isVirtualPath(sourceFilePath)) {
            const posix = Platform.toPosixPath(sourceFilePath);
            const segs = posix.split('/');
            const assetsIdx = segs.lastIndexOf('assets');
            if (assetsIdx > 0) {
                addRoot(segs.slice(0, assetsIdx).join('/'));
            }
            let cur = Platform.dirname(sourceFilePath);
            for (let i = 0; i < 6; i++) {
                addRoot(cur);
                const parent = Platform.dirname(cur);
                if (!parent || parent === cur) break;
                cur = parent;
            }
        }
        for (const r of extraRoots) addRoot(r);

        for (const root of roots) {
            const fullPack = Platform.joinPath(root, parsed.packPath);
            if (Platform.fileExists(fullPack)) return fullPack;
            const directRel = Platform.joinPath(root, parsed.relativeInNamespace);
            if (Platform.fileExists(directRel)) return directRel;
            const baseOnly = Platform.joinPath(root, Platform.basename(parsed.relativeInNamespace));
            if (Platform.fileExists(baseOnly)) return baseOnly;
        }
        return null;
    }

    function extractDependencies(json, filePath, extraRoots = []) {
        const deps = {
            textures: [],
            shaders: [],
            meshes: [],
            simCaches: [],
            vectorFields: [],
            missing: []
        };
        if (!json || typeof json !== 'object') return deps;

        const seenTex = new Set();
        const seenShader = new Set();
        const seenMesh = new Set();

        const addTex = (ref) => {
            if (!ref || typeof ref !== 'string' || seenTex.has(ref)) return;
            seenTex.add(ref);
            const resolved = resolveResourceOnDisk(ref, filePath, 'textures', '.png', extraRoots);
            deps.textures.push({ref, resolvedPath: resolved || ''});
            if (!resolved && !ref.startsWith('lumenfx:core/') && !ref.startsWith('minecraft:')) {
                deps.missing.push({type: 'texture', ref});
            }
        };

        const addShader = (ref, hasInlineGlsl = false) => {
            if (!ref || typeof ref !== 'string' || seenShader.has(ref)) return;
            seenShader.add(ref);
            if (ref === 'lumenfx:core/effect' || ref === 'lumenfx:core/color') return;
            const resolved = resolveResourceOnDisk(ref, filePath, 'shaders', '.fsh', extraRoots);
            deps.shaders.push({ref, resolvedPath: resolved || ''});
            if (!resolved && !hasInlineGlsl) {
                deps.missing.push({type: 'shader', ref});
            }
        };

        const addMesh = (ref) => {
            if (!ref || typeof ref !== 'string' || seenMesh.has(ref)) return;
            seenMesh.add(ref);
            const resolvedLf = resolveResourceOnDisk(ref, filePath, 'lumenfx/meshes', '.lfmesh', extraRoots);
            const resolvedManifest = resolveResourceOnDisk(ref, filePath, 'lumenfx/meshes', '.json', extraRoots);
            deps.meshes.push({ref, lfmeshPath: resolvedLf || '', manifestPath: resolvedManifest || ''});
            if (!resolvedLf && !resolvedManifest) {
                deps.missing.push({type: 'mesh', ref});
            }
        };

        if (json.materials && typeof json.materials === 'object') {
            for (const mat of Object.values(json.materials)) {
                if (!mat || typeof mat !== 'object') continue;
                const hasInlineGlsl = typeof mat.custom_glsl_fragment === 'string' && mat.custom_glsl_fragment.trim().length > 0;
                if (typeof mat.fragment_shader === 'string') addShader(mat.fragment_shader, hasInlineGlsl);
                if (typeof mat.vertex_material === 'string') addShader(mat.vertex_material, false);
                if (mat.textures && typeof mat.textures === 'object') {
                    for (const texRef of Object.values(mat.textures)) {
                        addTex(texRef);
                    }
                }
            }
        }
        if (Array.isArray(json.decals)) {
            for (const dec of json.decals) {
                if (dec && typeof dec.texture === 'string') addTex(dec.texture);
            }
        }
        if (Array.isArray(json.emitters)) {
            for (const em of json.emitters) {
                if (!em || typeof em !== 'object') continue;
                if (Array.isArray(em.mesh?.entries)) {
                    for (const ent of em.mesh.entries) {
                        if (ent && typeof ent.asset === 'string') addMesh(ent.asset);
                    }
                }
                if (typeof em.sim_cache === 'string') {
                    deps.simCaches.push({ref: em.sim_cache, resolvedPath: resolveResourceOnDisk(em.sim_cache, filePath, 'lumenfx/sim_caches', '.lfsc', extraRoots) || ''});
                }
                if (typeof em.vector_field === 'string') {
                    deps.vectorFields.push({ref: em.vector_field, resolvedPath: resolveResourceOnDisk(em.vector_field, filePath, 'lumenfx/vector_fields', '.lfvf', extraRoots) || ''});
                }
            }
        }
        if (json.niagara && Array.isArray(json.niagara.emitters)) {
            for (const ne of json.niagara.emitters) {
                if (typeof ne?.sim_cache === 'string') {
                    deps.simCaches.push({ref: ne.sim_cache, resolvedPath: resolveResourceOnDisk(ne.sim_cache, filePath, 'lumenfx/sim_caches', '.lfsc', extraRoots) || ''});
                }
                if (Array.isArray(ne?.renderers)) {
                    for (const r of ne.renderers) {
                        if (typeof r?.mesh_asset === 'string') addMesh(r.mesh_asset);
                    }
                }
            }
        }
        return deps;
    }

    function inspect(rawText, filePath, extraRoots = []) {
        const json = safeParseJson(rawText);
        if (!json || !canParse(json, filePath)) return null;
        const originKind = detectOriginKind(json);
        const deps = extractDependencies(json, filePath, extraRoots);
        const emitters = Array.isArray(json.emitters) ? json.emitters : [];
        const renderers = Array.from(new Set(emitters.map(e => String(e?.renderer || 'sprite').toLowerCase())));
        const stem = Platform.basename(filePath || 'lumenfx_effect.json').replace(/\.json$/i, '');

        return {
            format: 'lumenfx_json',
            formatVersion: json.format_version ?? 1,
            originKind,
            identifier: json.id || stem,
            renderers,
            emitterCount: emitters.length,
            materialCount: json.materials ? Object.keys(json.materials).length : 0,
            lightCount: Array.isArray(json.lights) ? json.lights.length : 0,
            volumeCount: Array.isArray(json.volumes) ? json.volumes.length : 0,
            decalCount: Array.isArray(json.decals) ? json.decals.length : 0,
            hasNiagara: Boolean(json.niagara),
            dependencies: deps,
            textureRef: deps.textures[0]?.ref || '',
            isBuiltinTexture: deps.textures.length === 0,
            json,
            rawText: typeof rawText === 'string' ? rawText : JSON.stringify(json, null, 2),
            filePath: filePath || ''
        };
    }

    // ---- Scalar / Color Curve Evaluators (100% aligned with LumenFX Effect-Format-Reference) ----

    function hashUnit(seed) {
        let x = (seed | 0) ^ 0x9e3779b9;
        x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
        x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
        return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
    }

    function evalScalarCurve(spec, t, seed = 1, fallback = 0) {
        if (spec === undefined || spec === null) return fallback;
        if (typeof spec === 'number') return Number.isFinite(spec) ? spec : fallback;
        if (typeof spec === 'string') {
            const n = Number(spec);
            return Number.isFinite(n) ? n : fallback;
        }
        if (typeof spec !== 'object') return fallback;

        if (typeof spec.value === 'number' && !spec.keys && !spec.multiply && !spec.add) {
            return spec.value;
        }
        if (typeof spec.min === 'number' || typeof spec.max === 'number') {
            const mn = Number.isFinite(spec.min) ? spec.min : fallback;
            const mx = Number.isFinite(spec.max) ? spec.max : mn;
            return mn + (mx - mn) * hashUnit(seed);
        }
        if (Array.isArray(spec.multiply)) {
            let acc = 1;
            const items = spec.multiply.slice(0, 5);
            for (let i = 0; i < items.length; i++) {
                acc *= evalScalarCurve(items[i], t, seed + i * 17, 1);
            }
            return acc;
        }
        if (Array.isArray(spec.add)) {
            let acc = 0;
            for (let i = 0; i < spec.add.length; i++) {
                acc += evalScalarCurve(spec.add[i], t, seed + i * 31, 0);
            }
            return acc;
        }
        if (Array.isArray(spec.keys) && spec.keys.length) {
            const keys = spec.keys.slice().sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));
            const ct = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
            if (ct <= (Number(keys[0].time) || 0)) return Number(keys[0].value) || 0;
            const last = keys[keys.length - 1];
            if (ct >= (Number(last.time) || 0)) return Number(last.value) || 0;
            for (let i = 0; i < keys.length - 1; i++) {
                const k0 = keys[i];
                const k1 = keys[i + 1];
                const t0 = Number(k0.time) || 0;
                const t1 = Number(k1.time) || 0;
                if (ct >= t0 && ct <= t1) {
                    const v0 = Number(k0.value) || 0;
                    const v1 = Number(k1.value) || 0;
                    const mode = String(k0.interpolation || 'linear').toLowerCase();
                    if (mode === 'constant') return v0;
                    const dt = t1 - t0;
                    if (dt <= 1e-6) return v0;
                    const u = (ct - t0) / dt;
                    if (mode === 'cubic') {
                        const m0 = (Number(k0.leave) || 0) * dt;
                        const m1 = (Number(k1.arrive) || 0) * dt;
                        const u2 = u * u;
                        const u3 = u2 * u;
                        return (2 * u3 - 3 * u2 + 1) * v0
                            + (u3 - 2 * u2 + u) * m0
                            + (-2 * u3 + 3 * u2) * v1
                            + (u3 - u2) * m1;
                    }
                    return v0 + (v1 - v0) * u;
                }
            }
            return Number(last.value) || 0;
        }
        return fallback;
    }

    function evalVec3Curve(spec, t, seed = 1, fallback = [0, 0, 0]) {
        if (!Array.isArray(spec)) return fallback.slice();
        return [
            evalScalarCurve(spec[0], t, seed + 1, fallback[0]),
            evalScalarCurve(spec[1], t, seed + 2, fallback[1]),
            evalScalarCurve(spec[2], t, seed + 3, fallback[2])
        ];
    }

    function evalColorStopsList(rawStops, t) {
        const parsed = [];
        for (const s of rawStops) {
            if (Array.isArray(s) && s.length >= 4) {
                // LumenFX 0.3.2 compact array stop: [time, r, g, b, a?]
                parsed.push({
                    time: Number(s[0]) || 0,
                    color: [
                        Number(s[1]) || 0,
                        Number(s[2]) || 0,
                        Number(s[3]) || 0,
                        s.length >= 5 ? (Number(s[4]) || 0) : 1
                    ]
                });
            } else if (s && typeof s === 'object') {
                const c = Array.isArray(s.color)
                    ? [Number(s.color[0]) || 0, Number(s.color[1]) || 0, Number(s.color[2]) || 0, s.color[3] !== undefined ? Number(s.color[3]) : 1]
                    : [Number(s.r) || 0, Number(s.g) || 0, Number(s.b) || 0, s.a !== undefined ? Number(s.a) : 1];
                parsed.push({time: Number(s.time) || 0, color: c});
            }
        }
        if (!parsed.length) return [1, 1, 1, 1];
        parsed.sort((a, b) => a.time - b.time);
        const ct = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
        if (ct <= parsed[0].time) return parsed[0].color.slice();
        const last = parsed[parsed.length - 1];
        if (ct >= last.time) return last.color.slice();
        for (let i = 0; i < parsed.length - 1; i++) {
            const a = parsed[i];
            const b = parsed[i + 1];
            if (ct >= a.time && ct <= b.time) {
                const u = (b.time - a.time) > 1e-6 ? (ct - a.time) / (b.time - a.time) : 0;
                return [
                    a.color[0] + (b.color[0] - a.color[0]) * u,
                    a.color[1] + (b.color[1] - a.color[1]) * u,
                    a.color[2] + (b.color[2] - a.color[2]) * u,
                    a.color[3] + (b.color[3] - a.color[3]) * u
                ];
            }
        }
        return last.color.slice();
    }

    function evalColorCurve(spec, t, seed = 1) {
        if (!spec) return [1, 1, 1, 1];
        if (Array.isArray(spec)) {
            if (!spec.length) return [1, 1, 1, 1];
            // LumenFX 0.3.2 ColorCurve.java: top-level array of compact [t,r,g,b,a] or {time, color} stops
            const first = spec[0];
            if (Array.isArray(first) || (first && typeof first === 'object' && !first.keys && first.min === undefined && first.max === undefined && !first.multiply && !first.add && first.value === undefined)) {
                return evalColorStopsList(spec, t);
            }
            return [
                Math.max(0, evalScalarCurve(spec[0], t, seed + 11, 1)),
                Math.max(0, evalScalarCurve(spec[1], t, seed + 12, 1)),
                Math.max(0, evalScalarCurve(spec[2], t, seed + 13, 1)),
                Math.max(0, Math.min(1, evalScalarCurve(spec[3], t, seed + 14, 1)))
            ];
        }
        if (typeof spec === 'object' && Array.isArray(spec.stops) && spec.stops.length) {
            return evalColorStopsList(spec.stops, t);
        }
        return [1, 1, 1, 1];
    }

    // ---- LumenFX 0.3.3 KeyframeEffectParams & LumenFxKeyframeBridge.parseEffectId ----

    function parseBoolDirective(val, fallback) {
        const lower = String(val || '').trim().toLowerCase();
        if (lower === 'true' || lower === '1' || lower === 'yes' || lower === 'on') return true;
        if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'off') return false;
        return fallback;
    }

    function parseEffectId(rawEffect) {
        if (typeof rawEffect !== 'string') return null;
        let trimmed = rawEffect.trim();
        if (!trimmed) return null;
        let explicitLumenFx = false;
        const lower = trimmed.toLowerCase();
        if (lower.startsWith('lumenfx:')) {
            explicitLumenFx = true;
            const rest = trimmed.slice('lumenfx:'.length);
            if (rest.indexOf(':') > 0) {
                trimmed = rest;
            }
        } else if (lower.startsWith('lumenfx/')) {
            const rest = trimmed.slice('lumenfx/'.length);
            if (rest.length) {
                explicitLumenFx = true;
                trimmed = rest;
            }
        }
        let canonicalId = trimmed.toLowerCase();
        if (!canonicalId.includes(':')) {
            canonicalId = `lumenfx:${canonicalId}`;
        }
        return {canonicalId, explicitLumenFx};
    }

    function parsePreEffectScript(scriptStr) {
        const out = {
            follow: null,
            rotate: null,
            scale: 1.0,
            color: null,
            offset: [0, 0, 0],
            beamEnd: '',
            stop: false,
            restart: false,
            seed: null
        };
        if (typeof scriptStr !== 'string' || !scriptStr.trim()) return out;
        const parts = scriptStr.split(/[;\r\n]+/);
        for (const rawPart of parts) {
            const trimmed = rawPart.trim();
            if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) continue;
            const eq = trimmed.indexOf('=');
            if (eq <= 0) {
                const flag = trimmed.toLowerCase();
                if (flag === 'stop') out.stop = true;
                else if (flag === 'restart') out.restart = true;
                else if (flag === 'follow') out.follow = true;
                else if (flag === 'detach' || flag === 'unfollow') out.follow = false;
                continue;
            }
            let key = trimmed.slice(0, eq).trim().toLowerCase();
            if (key.startsWith('v.')) key = key.slice(2);
            else if (key.startsWith('variable.')) key = key.slice(9);
            if (key.startsWith('lumenfx_')) key = key.slice(8);
            else if (key.startsWith('lumenfx.')) key = key.slice(8);

            let val = trimmed.slice(eq + 1).trim();
            if (val.length >= 2 && ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"')))) {
                val = val.slice(1, -1).trim();
            }

            if (key === 'follow' || key === 'bind' || key === 'bind_to_actor' || key === 'attach') {
                out.follow = parseBoolDirective(val, out.follow);
            } else if (key === 'rotate' || key === 'inherit_rotation' || key === 'rot') {
                out.rotate = parseBoolDirective(val, out.rotate);
            } else if (key === 'scale' || key === 'size') {
                const n = Number(val);
                if (Number.isFinite(n) && n > 0) out.scale = n;
            } else if (key === 'color' || key === 'tint') {
                out.color = parseScriptColor(val);
            } else if (key === 'offset' || key === 'pos') {
                const nums = val.split(/[,\s]+/).filter(Boolean).map(Number);
                if (nums.length >= 3 && nums.slice(0, 3).every(Number.isFinite)) {
                    out.offset = [nums[0], nums[1], nums[2]];
                }
            } else if (key === 'beam_end' || key === 'beam_target' || key === 'target_locator') {
                if (val) out.beamEnd = val;
            } else if (key === 'stop' || key === 'close' || key === 'end') {
                out.stop = parseBoolDirective(val, true);
            } else if (key === 'restart' || key === 'respawn') {
                out.restart = parseBoolDirective(val, true);
            } else if (key === 'seed') {
                const n = parseInt(val, 10);
                if (Number.isFinite(n)) out.seed = n;
            }
        }
        return out;
    }

    function parseScriptColor(val) {
        if (!val) return null;
        if (val.startsWith('#')) {
            const hex = val.slice(1);
            if (hex.length === 6) {
                return [
                    parseInt(hex.slice(0, 2), 16) / 255,
                    parseInt(hex.slice(2, 4), 16) / 255,
                    parseInt(hex.slice(4, 6), 16) / 255,
                    1
                ];
            }
            if (hex.length === 8) {
                return [
                    parseInt(hex.slice(0, 2), 16) / 255,
                    parseInt(hex.slice(2, 4), 16) / 255,
                    parseInt(hex.slice(4, 6), 16) / 255,
                    parseInt(hex.slice(6, 8), 16) / 255
                ];
            }
            return null;
        }
        const nums = val.split(/[,\s]+/).filter(Boolean).map(Number);
        if (nums.length >= 3 && nums.slice(0, 3).every(Number.isFinite)) {
            let r = nums[0];
            let g = nums[1];
            let b = nums[2];
            let a = nums.length >= 4 && Number.isFinite(nums[3]) ? nums[3] : 1.0;
            if (r > 1.0 || g > 1.0 || b > 1.0 || a > 1.0) {
                r /= 255.0;
                g /= 255.0;
                b /= 255.0;
                if (nums.length >= 4 && a > 1.0) a /= 255.0;
            }
            return [r, g, b, a];
        }
        return null;
    }

    // ---- Exact Binary .lfmesh Decoder & Encoder (matches StaticMeshModel.java:88-146) ----

    function decodeLfMesh(bytes) {
        if (!bytes || bytes.length < 24) return null;
        const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        const dv = new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
        let off = 0;
        const readI32 = () => { const v = dv.getInt32(off, true); off += 4; return v; };
        const readF32 = () => { const v = dv.getFloat32(off, true); off += 4; return v; };

        const magic = dv.getUint32(off, true); off += 4;
        if (magic !== LFMH_MAGIC) return null;
        const version = readI32();
        if (version < 1 || version > 3) return null;
        if (version >= 2) readI32(); // vertexIdKind
        const vertices = readI32();
        const indexCount = readI32();
        const uvCount = readI32();
        const sectionCount = readI32();
        if (vertices <= 0 || indexCount <= 0 || indexCount % 3 !== 0 || uvCount < 0 || uvCount > 128) return null;

        const uvWidths = [];
        for (let c = 0; c < uvCount; c++) {
            uvWidths.push(version >= 3 ? readI32() : 2);
        }
        off += vertices * 4; // instanceIds
        const positions = new Float32Array(vertices * 3);
        for (let i = 0; i < positions.length; i++) positions[i] = readF32();
        const normals = new Float32Array(vertices * 3);
        for (let i = 0; i < normals.length; i++) normals[i] = readF32();
        off += vertices * 3 * 4; // tangents
        off += vertices * 4;     // binormalSigns
        const colors = new Float32Array(vertices * 4);
        for (let i = 0; i < colors.length; i++) colors[i] = readF32();
        const uv0 = new Float32Array(vertices * 2);
        for (let c = 0; c < uvCount; c++) {
            const w = uvWidths[c];
            for (let v = 0; v < vertices; v++) {
                const u = readF32();
                const vv = w >= 2 ? readF32() : 0;
                if (w > 2) off += (w - 2) * 4;
                if (c === 0) {
                    uv0[v * 2] = u;
                    uv0[v * 2 + 1] = vv;
                }
            }
        }
        const indices = new Uint32Array(indexCount);
        for (let i = 0; i < indexCount; i++) indices[i] = readI32();

        let maxCoord = 0;
        for (let i = 0; i < positions.length; i++) maxCoord = Math.max(maxCoord, Math.abs(positions[i]));
        const unitScale = maxCoord > 10.0 ? 0.01 : 1.0;

        return {version, vertices, indexCount, positions, normals, colors, uv0, indices, unitScale};
    }

    function encodeLfMesh(meshData) {
        const positions = meshData.positions;
        const vertices = positions.length / 3;
        const normals = meshData.normals || new Float32Array(vertices * 3);
        const colors = meshData.colors || new Float32Array(vertices * 4).fill(1);
        const uv0 = meshData.uv0 || new Float32Array(vertices * 2);
        const indices = meshData.indices;
        const indexCount = indices.length;
        const slotBytes = new TextEncoder().encode('particle');

        // v1 layout: 6 header ints + instanceIds + pos + norm + tang + binormSign + col + uv0 + indices + 1 section
        const totalBytes = 24
            + vertices * 4
            + vertices * 3 * 4
            + vertices * 3 * 4
            + vertices * 3 * 4
            + vertices * 4
            + vertices * 4 * 4
            + vertices * 2 * 4
            + indexCount * 4
            + 4 + 4 + slotBytes.length + 4 + 4;

        const out = new Uint8Array(totalBytes);
        const dv = new DataView(out.buffer);
        let off = 0;
        const writeI32 = (v) => { dv.setInt32(off, v, true); off += 4; };
        const writeF32 = (v) => { dv.setFloat32(off, v, true); off += 4; };

        dv.setUint32(off, LFMH_MAGIC, true); off += 4;
        writeI32(1); // version 1
        writeI32(vertices);
        writeI32(indexCount);
        writeI32(1); // uvCount
        writeI32(1); // sectionCount
        for (let i = 0; i < vertices; i++) writeI32(i);
        for (let i = 0; i < positions.length; i++) writeF32(positions[i]);
        for (let i = 0; i < normals.length; i++) writeF32(normals[i]);
        for (let i = 0; i < vertices * 3; i++) writeF32(0); // tangents
        for (let i = 0; i < vertices; i++) writeF32(1);     // binormalSigns
        for (let i = 0; i < colors.length; i++) writeF32(colors[i]);
        for (let i = 0; i < uv0.length; i++) writeF32(uv0[i]);
        for (let i = 0; i < indexCount; i++) writeI32(indices[i]);
        writeI32(0); // section group
        writeI32(slotBytes.length);
        out.set(slotBytes, off); off += slotBytes.length;
        writeI32(0); // firstIndex
        writeI32(indexCount);
        return out;
    }

    // ---- Preset Builders ----

    function createPreset(presetId = 'sprite_burst', effectId = 'my_mod:lumen_effect') {
        if (presetId === 'ribbon_stream') {
            return {
                format_version: 1,
                materials: {
                    ribbon_mat: {
                        fragment_shader: 'lumenfx:core/color',
                        blend: 'additive',
                        depth_test: true,
                        depth_write: false,
                        cull: false,
                        hdr: true,
                        emissive_scale: 1.25,
                        bloom_intensity: 0.45
                    }
                },
                emitters: [
                    {
                        name: 'arcane_ribbon',
                        renderer: 'ribbon',
                        material: 'ribbon_mat',
                        local_space: false,
                        delay: 0.0,
                        duration: 2.0,
                        loop: true,
                        max_particles: 64,
                        rate: 30.0,
                        lifetime: 0.65,
                        width: 0.35,
                        height: 0.35,
                        start_speed: 2.2,
                        start_direction: [0.0, 1.0, 0.0],
                        uv_mode: 'stretch',
                        subdivisions: 2,
                        attach_head: true,
                        movement_threshold: 4.0,
                        shape: {type: 'sphere', size: [0.2, 0.2, 0.2], surface: true},
                        size_over_life: {
                            keys: [
                                {time: 0.0, value: 0.3, interpolation: 'linear'},
                                {time: 0.25, value: 1.0, interpolation: 'linear'},
                                {time: 1.0, value: 0.0, interpolation: 'linear'}
                            ]
                        },
                        color: {
                            stops: [
                                {time: 0.0, color: [0.35, 0.88, 1.0, 0.95]},
                                {time: 0.6, color: [0.68, 0.38, 1.0, 0.75]},
                                {time: 1.0, color: [0.95, 0.25, 0.75, 0.0]}
                            ]
                        }
                    }
                ]
            };
        }
        if (presetId === 'beam_arc') {
            return {
                format_version: 1,
                materials: {
                    beam_mat: {
                        fragment_shader: 'lumenfx:core/color',
                        blend: 'additive',
                        depth_test: true,
                        depth_write: false,
                        cull: false,
                        hdr: true,
                        emissive_scale: 1.4,
                        bloom_intensity: 0.55
                    }
                },
                lights: [
                    {position: [0, 0.5, 0], color: [0.25, 0.85, 1.0], radius: 8.0, intensity: 0.65, type: 'point'}
                ],
                emitters: [
                    {
                        name: 'energy_beam',
                        renderer: 'beam',
                        material: 'beam_mat',
                        local_space: true,
                        delay: 0.0,
                        duration: 2.0,
                        loop: true,
                        max_particles: 1,
                        rate: 0.0,
                        bursts: [{time: 0.0, min: 1, max: 1, cycles: 1}],
                        lifetime: 2.0,
                        width: 0.32,
                        height: 3.0,
                        beam_length: 3.0,
                        beam_segments: 12,
                        beam_noise: 0.14,
                        color: {
                            stops: [
                                {time: 0.0, color: [0.6, 0.95, 1.0, 0.95]},
                                {time: 1.0, color: [0.2, 0.55, 1.0, 0.85]}
                            ]
                        }
                    }
                ]
            };
        }
        if (presetId === 'mesh_crystal') {
            return {
                format_version: 1,
                materials: {
                    crystal_mat: {
                        fragment_shader: 'lumenfx:core/color',
                        blend: 'alpha',
                        depth_test: true,
                        depth_write: false,
                        cull: false,
                        hdr: true,
                        emissive_scale: 1.15,
                        bloom_intensity: 0.35
                    }
                },
                emitters: [
                    {
                        name: 'crystal_shards',
                        renderer: 'mesh',
                        material: 'crystal_mat',
                        local_space: false,
                        delay: 0.0,
                        duration: 1.5,
                        loop: true,
                        max_particles: 16,
                        rate: 0.0,
                        bursts: [{time: 0.0, min: 8, max: 8, cycles: 1}],
                        lifetime: {min: 0.8, max: 1.2},
                        width: 0.35,
                        height: 0.55,
                        start_speed: {min: 1.2, max: 2.4},
                        angular_velocity: 2.4,
                        shape: {type: 'cone', size: [0.35, 0.5, 0.35], surface: false},
                        force_over_life: [0.0, -3.5, 0.0],
                        collision: {enabled: true, bounce: 0.5, dampen: 0.25, lifetime_loss: 0.0},
                        mesh: {entries: [{asset: `${effectId.split(':')[0] || 'my_mod'}:crystal_shard`}]},
                        color: {
                            stops: [
                                {time: 0.0, color: [0.45, 0.92, 1.0, 0.95]},
                                {time: 1.0, color: [0.2, 0.5, 0.95, 0.0]}
                            ]
                        }
                    }
                ]
            };
        }
        // Default: sprite_burst with dynamic light & collision
        return {
            format_version: 1,
            materials: {
                glow: {
                    fragment_shader: 'lumenfx:core/color',
                    blend: 'additive',
                    depth_test: true,
                    depth_write: false,
                    cull: false,
                    hdr: true,
                    emissive_scale: 1.2,
                    bloom_intensity: 0.45,
                    parameters: [1.0, 0.0, 0.0, 0.0]
                }
            },
            lights: [
                {position: [0.0, 0.5, 0.0], color: [1.0, 0.72, 0.25], radius: 6.0, intensity: 0.55, type: 'point'}
            ],
            emitters: [
                {
                    name: 'embers',
                    renderer: 'sprite',
                    material: 'glow',
                    local_space: false,
                    delay: 0.0,
                    duration: 2.0,
                    loop: true,
                    max_particles: 128,
                    rate: 36.0,
                    lifetime: {min: 0.5, max: 1.0},
                    width: 0.28,
                    height: 0.28,
                    start_speed: {min: 1.4, max: 2.8},
                    shape: {type: 'sphere', size: [0.25, 0.25, 0.25], surface: false},
                    force_over_life: [0.0, -4.0, 0.0],
                    collision: {enabled: true, bounce: 0.45, dampen: 0.2, lifetime_loss: 0.0},
                    size_over_life: {
                        keys: [
                            {time: 0.0, value: 0.4, interpolation: 'linear'},
                            {time: 0.3, value: 1.0, interpolation: 'linear'},
                            {time: 1.0, value: 0.0, interpolation: 'linear'}
                        ]
                    },
                    color: [
                        1.0,
                        {keys: [{time: 0.0, value: 0.85}, {time: 1.0, value: 0.25}]},
                        0.15,
                        {keys: [{time: 0.0, value: 1.0}, {time: 1.0, value: 0.0}]}
                    ]
                }
            ]
        };
    }

    function registerFormat() {
        return FormatRegistry.register({
            id: 'lumenfx_json',
            label: 'LumenFX JSON (v1 / Unity / Niagara)',
            extensions: ['.json'],
            canParse,
            inspect,
            createPreset
        });
    }

    return {
        LFMH_MAGIC,
        safeParseJson,
        canParse,
        detectOriginKind,
        parseNamespacedResourcePath,
        resolveResourceOnDisk,
        extractDependencies,
        inspect,
        hashUnit,
        evalScalarCurve,
        evalVec3Curve,
        evalColorCurve,
        parseEffectId,
        parsePreEffectScript,
        decodeLfMesh,
        encodeLfMesh,
        createPreset,
        registerFormat
    };
})();
