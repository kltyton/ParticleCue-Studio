const SnowstormParser = (() => {
    const BUILTIN_TEXTURES = new Set([
        'textures/particle/particles',
        'textures/particle/campfire_smoke',
        'textures/particle/soul',
        'textures/particle/generic_0',
        'textures/particle/generic_1',
        'textures/particle/generic_2',
        'textures/particle/generic_3',
        'textures/particle/generic_4',
        'textures/particle/generic_5',
        'textures/particle/generic_6',
        'textures/particle/generic_7'
    ]);

    function safeParseJson(rawText) {
        if (typeof rawText === 'object' && rawText !== null) return rawText;
        if (typeof rawText !== 'string' || !rawText.trim()) return null;
        if (typeof autoParseJSON === 'function') {
            const parsed = autoParseJSON(rawText, false);
            if (parsed && typeof parsed === 'object') return parsed;
        }
        try {
            return JSON.parse(rawText);
        } catch (_err) {
            // Allow // and /* */ comments commonly used in Bedrock particle JSON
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
        if (json && typeof json === 'object' && json.particle_effect && typeof json.particle_effect === 'object') {
            return true;
        }
        if (typeof filePath === 'string' && /\.particle\.json$/i.test(filePath) && json && json.particle_effect) {
            return true;
        }
        return false;
    }

    function normalizeComponentKey(key) {
        return String(key || '').replace(/^minecraft:/i, '');
    }

    function getComponent(components, shortName) {
        if (!components || typeof components !== 'object') return undefined;
        if (components[`minecraft:${shortName}`] !== undefined) return components[`minecraft:${shortName}`];
        if (components[shortName] !== undefined) return components[shortName];
        for (const [k, v] of Object.entries(components)) {
            if (normalizeComponentKey(k) === shortName) return v;
        }
        return undefined;
    }

    function inspect(rawText, filePath) {
        const json = safeParseJson(rawText);
        if (!json || !json.particle_effect) return null;

        const pe = json.particle_effect;
        const desc = pe.description || {};
        const renderParams = desc.basic_render_parameters || {};
        const components = pe.components || {};
        const localSpace = getComponent(components, 'emitter_local_space') || {};
        const billboard = getComponent(components, 'particle_appearance_billboard') || {};
        const tinting = getComponent(components, 'particle_appearance_tinting') || {};
        const rateSteady = getComponent(components, 'emitter_rate_steady');
        const rateInstant = getComponent(components, 'emitter_rate_instant');
        const lifeLoop = getComponent(components, 'emitter_lifetime_looping');
        const lifeOnce = getComponent(components, 'emitter_lifetime_once');
        const lifeExpr = getComponent(components, 'emitter_lifetime_expression');
        const events = pe.events || {};

        const childIdentifiers = [];
        for (const ev of Object.values(events)) {
            if (ev && ev.particle_effect && typeof ev.particle_effect.effect === 'string') {
                childIdentifiers.push(ev.particle_effect.effect);
            }
        }

        const textureRef = typeof renderParams.texture === 'string' ? renderParams.texture.trim() : '';
        const material = typeof renderParams.material === 'string' ? renderParams.material.trim() : 'particles_alpha';

        return {
            format: 'bedrock_snowstorm',
            formatVersion: json.format_version || '1.10.0',
            identifier: typeof desc.identifier === 'string' ? desc.identifier : '',
            material,
            textureRef,
            isBuiltinTexture: isBuiltinTextureRef(textureRef),
            localSpace: {
                position: Boolean(localSpace.position),
                rotation: Boolean(localSpace.rotation),
                velocity: Boolean(localSpace.velocity)
            },
            facingCameraMode: billboard.facing_camera_mode || 'rotate_xyz',
            uv: billboard.uv || null,
            hasFlipbook: Boolean(billboard.uv && billboard.uv.flipbook),
            hasTint: Boolean(tinting && tinting.color !== undefined),
            rateMode: rateInstant ? 'instant' : (rateSteady ? 'steady' : 'manual'),
            lifetimeMode: lifeOnce ? 'once' : (lifeExpr ? 'expression' : 'looping'),
            activeTime: lifeOnce?.active_time ?? lifeLoop?.active_time ?? 1,
            sleepTime: lifeLoop?.sleep_time ?? 0,
            childIdentifiers,
            json,
            rawText: typeof rawText === 'string' ? rawText : JSON.stringify(json, null, '\t'),
            filePath: filePath || ''
        };
    }

    function isBuiltinTextureRef(textureRef) {
        if (!textureRef) return false;
        const clean = Platform.toPosixPath(textureRef).replace(/\.png$/i, '');
        return BUILTIN_TEXTURES.has(clean);
    }

    function parseTextureReference(textureRef) {
        const clean = Platform.toPosixPath(String(textureRef || '').trim()).replace(/\.png$/i, '');
        if (!clean) {
            return {raw: '', namespace: '', path: '', stem: '', isNamespaced: false};
        }
        const colon = clean.indexOf(':');
        if (colon > 0 && !/^[a-zA-Z]:\//.test(clean)) {
            const namespace = clean.slice(0, colon);
            const rel = clean.slice(colon + 1).replace(/^\/+/, '');
            const stem = rel.split('/').pop() || rel;
            return {raw: clean, namespace, path: rel, stem, isNamespaced: true};
        }
        const rel = clean.replace(/^\/+/, '');
        const stem = rel.split('/').pop() || rel;
        return {raw: clean, namespace: '', path: rel, stem, isNamespaced: false};
    }

    function buildTextureCandidatePaths(textureRef, particleFilePath, extraRoots = []) {
        const ref = parseTextureReference(textureRef);
        if (!ref.raw) return [];

        const candidates = [];
        const seen = new Set();
        const add = (p) => {
            if (!p) return;
            const norm = Platform.normalizeFsPath(p);
            const key = Platform.pathKey(norm);
            if (!seen.has(key)) {
                seen.add(key);
                candidates.push(norm);
            }
        };

        // Direct absolute path if someone stored one
        if (Platform.isAbsolutePath(textureRef)) {
            add(textureRef.endsWith('.png') ? textureRef : `${textureRef}.png`);
        }

        const searchRoots = [];
        const addRoot = (r) => {
            if (!r || Platform.isVirtualPath(r)) return;
            const norm = Platform.normalizeFsPath(r);
            if (!searchRoots.includes(norm)) searchRoots.push(norm);
        };

        if (particleFilePath && !Platform.isVirtualPath(particleFilePath)) {
            const dir = Platform.dirname(particleFilePath);
            addRoot(dir);
            const posix = Platform.toPosixPath(particleFilePath);
            const segments = posix.split('/');
            // Check Bedrock `particles/` root and Java `particle_definitions/` & `assets/<ns>/` roots
            const markers = ['particles', 'particle_definitions', 'assets'];
            for (const marker of markers) {
                const idx = segments.lastIndexOf(marker);
                if (idx > 0) {
                    const parentBeforeMarker = segments.slice(0, idx).join('/');
                    addRoot(parentBeforeMarker);
                    if (marker === 'assets' && segments[idx + 1]) {
                        addRoot(segments.slice(0, idx + 2).join('/'));
                    }
                }
            }
            // Walk up to 4 ancestor directories to cover custom pack layouts
            let cur = dir;
            for (let depth = 0; depth < 4; depth++) {
                const parent = Platform.dirname(cur);
                if (!parent || parent === cur) break;
                addRoot(parent);
                cur = parent;
            }
        }

        for (const r of extraRoots) addRoot(r);

        const relPatterns = [];
        const addRel = (r) => {
            if (r && !relPatterns.includes(r)) relPatterns.push(r);
        };

        if (ref.isNamespaced) {
            const ns = ref.namespace;
            const p = ref.path;
            const hasTexturesPrefix = p.startsWith('textures/');
            const withPng = p.endsWith('.png') ? p : `${p}.png`;
            if (hasTexturesPrefix) {
                addRel(`assets/${ns}/${withPng}`);
                addRel(withPng);
            } else {
                addRel(`assets/${ns}/textures/particle/${withPng}`);
                addRel(`assets/${ns}/textures/${withPng}`);
                addRel(`textures/particle/${withPng}`);
                addRel(`textures/${withPng}`);
                addRel(withPng);
            }
            addRel(`textures/particle/${ref.stem}.png`);
            addRel(`textures/${ref.stem}.png`);
            addRel(`${ref.stem}.png`);
        } else {
            const p = ref.path;
            const withPng = p.endsWith('.png') ? p : `${p}.png`;
            addRel(withPng);
            if (!p.startsWith('textures/')) {
                addRel(`textures/particle/${withPng}`);
                addRel(`textures/${withPng}`);
            }
            addRel(`textures/particle/${ref.stem}.png`);
            addRel(`textures/${ref.stem}.png`);
            addRel(`${ref.stem}.png`);
        }

        for (const root of searchRoots) {
            for (const rel of relPatterns) {
                add(Platform.joinPath(root, rel));
            }
        }

        return candidates;
    }

    function resolveTextureOnDisk(textureRef, particleFilePath, extraRoots = []) {
        if (!textureRef) return null;
        const candidates = buildTextureCandidatePaths(textureRef, particleFilePath, extraRoots);
        for (const candidate of candidates) {
            if (Platform.fileExists(candidate, Platform.dirname(candidate))) {
                return candidate;
            }
        }
        return null;
    }

    function registerFormat() {
        return FormatRegistry.register({
            id: 'bedrock_snowstorm',
            label: 'Snowstorm / Bedrock Particle',
            extensions: ['.particle.json', '.json'],
            canParse,
            inspect,
            resolveTextureOnDisk,
            isBuiltinTextureRef
        });
    }

    return {
        BUILTIN_TEXTURES,
        safeParseJson,
        canParse,
        inspect,
        getComponent,
        isBuiltinTextureRef,
        parseTextureReference,
        buildTextureCandidatePaths,
        resolveTextureOnDisk,
        registerFormat
    };
})();
