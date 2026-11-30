const VibrantTextureSetAdapter = (() => {
    function clamp01(v) {
        const n = Number(v);
        if (!Number.isFinite(n)) return 0;
        return Math.max(0, Math.min(1, n));
    }

    function canParse(rawText, filePath) {
        if (typeof filePath === 'string' && /\.texture_set\.json$/i.test(filePath)) return true;
        if (typeof rawText === 'string' && rawText.includes('minecraft:texture_set')) return true;
        return false;
    }

    function parseChannel(val, maxComponents) {
        if (val == null) return null;
        if (typeof val === 'string') {
            const trimmed = val.trim();
            if (trimmed.startsWith('#')) {
                const hex = trimmed.slice(1);
                const pairs = Math.min(maxComponents, Math.floor(hex.length / 2));
                const arr = new Array(maxComponents).fill(0);
                for (let i = 0; i < pairs; i++) {
                    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) / 255;
                }
                if (maxComponents === 4 && hex.length === 6) arr[3] = 1;
                return {texture: null, uniform: arr};
            }
            return {texture: trimmed, uniform: null};
        }
        if (Array.isArray(val) && val.length > 0) {
            const uses255 = val.some(x => Number(x) > 1.001);
            const arr = new Array(maxComponents).fill(0);
            for (let i = 0; i < Math.min(val.length, maxComponents); i++) {
                arr[i] = clamp01(uses255 ? Number(val[i]) / 255 : Number(val[i]));
            }
            if (maxComponents === 4 && val.length < 4) arr[3] = 1;
            return {texture: null, uniform: arr};
        }
        return null;
    }

    function parseTextureSet(rawTextOrObj) {
        const obj = typeof rawTextOrObj === 'string' ? JSON.parse(rawTextOrObj) : rawTextOrObj;
        const body = (obj && typeof obj['minecraft:texture_set'] === 'object') ? obj['minecraft:texture_set'] : obj;
        if (!body || typeof body !== 'object') {
            throw new Error('Invalid Vibrant Visuals .texture_set.json payload');
        }
        const color = parseChannel(body.color, 4);
        const mer = parseChannel(body.metalness_emissive_roughness, 3);
        const mers = parseChannel(body.metalness_emissive_roughness_subsurface, 4);
        const active = mers || mer;
        let metalness = 0;
        let emissive = 0;
        let roughness = 1;
        let subsurface = 0;
        if (active && Array.isArray(active.uniform)) {
            metalness = clamp01(active.uniform[0]);
            emissive = clamp01(active.uniform[1]);
            roughness = clamp01(active.uniform[2]);
            subsurface = active.uniform.length >= 4 ? clamp01(active.uniform[3]) : 0;
        }
        return {
            formatVersion: String(obj.format_version || '1.21.30'),
            color,
            mer,
            mers,
            normal: typeof body.normal === 'string' ? body.normal : null,
            heightmap: typeof body.heightmap === 'string' ? body.heightmap : null,
            metalness,
            emissive,
            roughness,
            subsurface
        };
    }

    function applyToLumenFxMaterial(material, parsedSet, namespace = 'lumenfx', baseDir = 'textures/particle') {
        const out = Object.assign({}, material || {});
        const textures = Object.assign({}, out.textures || {});
        const resolveTex = (name) => name.includes(':') ? (name.endsWith('.png') ? name : `${name}.png`) : `${namespace}:${baseDir}/${name.replace(/\.png$/i, '')}.png`;
        if (parsedSet.color?.texture && !textures.Sampler0) {
            textures.Sampler0 = resolveTex(parsedSet.color.texture);
        }
        const merLayer = parsedSet.mers || parsedSet.mer;
        if (merLayer?.texture && !textures.LfxVibrantMer) {
            textures.LfxVibrantMer = resolveTex(merLayer.texture);
        }
        if (parsedSet.normal && !textures.LfxVibrantNormal) {
            textures.LfxVibrantNormal = resolveTex(parsedSet.normal);
        } else if (parsedSet.heightmap && !textures.LfxVibrantHeight) {
            textures.LfxVibrantHeight = resolveTex(parsedSet.heightmap);
        }
        if (Object.keys(textures).length > 0) {
            out.textures = textures;
            if (!out.fragment_shader) out.fragment_shader = 'lumenfx:core/effect';
        }
        const emissiveScale = parsedSet.emissive > 0.01 ? Number((1 + parsedSet.emissive * 3).toFixed(3)) : 1.0;
        out.parameters = [
            Number(out.soft_fade_distance || 0),
            emissiveScale,
            Number(parsedSet.roughness.toFixed(3)),
            Number(parsedSet.metalness.toFixed(3))
        ];
        if (parsedSet.emissive > 0.05) out.hdr = true;
        return out;
    }

    function exportTextureSetJson(opts = {}) {
        const body = {};
        if (opts.color) body.color = opts.color;
        if (opts.subsurface > 0 || opts.mersTexture) {
            body.metalness_emissive_roughness_subsurface = opts.mersTexture || [
                Math.round(clamp01(opts.metalness ?? 0) * 255),
                Math.round(clamp01(opts.emissive ?? 0) * 255),
                Math.round(clamp01(opts.roughness ?? 0.5) * 255),
                Math.round(clamp01(opts.subsurface ?? 0) * 255)
            ];
        } else {
            body.metalness_emissive_roughness = opts.merTexture || [
                Math.round(clamp01(opts.metalness ?? 0) * 255),
                Math.round(clamp01(opts.emissive ?? 0) * 255),
                Math.round(clamp01(opts.roughness ?? 0.5) * 255)
            ];
        }
        if (opts.normal) body.normal = opts.normal;
        else if (opts.heightmap) body.heightmap = opts.heightmap;
        return {
            format_version: opts.formatVersion || '1.21.30',
            'minecraft:texture_set': body
        };
    }

    function registerFormat() {
        return FormatRegistry.register({
            id: 'vibrant_texture_set',
            label: 'Vibrant Visuals (.texture_set.json)',
            extensions: ['texture_set.json'],
            canParse,
            parseTextureSet,
            applyToLumenFxMaterial,
            exportTextureSetJson
        });
    }

    return {canParse, parseTextureSet, applyToLumenFxMaterial, exportTextureSetJson, registerFormat};
})();
