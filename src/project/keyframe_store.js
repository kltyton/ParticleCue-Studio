const KeyframeStore = (() => {
    const SCHEMA_VERSION = 2;
    const states = new Map(); // projectUuid -> state
    let hooksInstalled = false;
    const originals = {};
    const cleanups = [];

    function projectId(project) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        return p ? (p.uuid || '__default__') : '__none__';
    }

    function getState(project, create = true) {
        const id = projectId(project);
        if (states.has(id)) return states.get(id);
        if (!create) return null;
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        const state = {
            projectId: id,
            mode: 'linked', // 'linked' | 'embedded' | 'portable_zip'
            projectDir: p?.save_path ? Platform.dirname(p.save_path) : '',
            assets: new Map(),       // assetId -> AssetRecord
            bindings: new Map(),     // bindingKey -> assetId
            bindingMeta: new Map(),  // bindingKey -> { participantRole, locatorUuid }
            pathIndex: new Map(),    // normalizedPathKey -> assetId
            pendingMeta: null,
            lastDiagnostics: null
        };
        states.set(id, state);
        return state;
    }

    function makeBindingKey(animUuid, kfUuid, dpIndex) {
        return `${animUuid || ''}::${kfUuid || ''}::${Number(dpIndex) || 0}`;
    }

    function makeAssetId(fileName, contentHash) {
        const stem = Platform.sanitizeFilename(fileName || 'particle')
            .replace(/\.(particle\.json|json|fx)$/i, '')
            .slice(0, 32);
        const shortHash = String(contentHash || '00000000').slice(0, 12);
        return `pc_${stem}_${shortHash}`;
    }

    function makeVirtualPath(assetId, fileName) {
        const safeName = Platform.sanitizeFilename(fileName || 'particle.json');
        return `particlecue://asset/${assetId}/${safeName}`;
    }

    /**
     * Detect & inspect any supported particle asset format:
     * Priority order: Photon .fx -> KBR 3D Particle -> LumenFX JSON (incl. Unity/Niagara) -> Snowstorm/Bedrock
     */
    function inspectAnyAsset(rawInput, filePath, extraRoots = []) {
        if (rawInput === null || rawInput === undefined) return null;
        if (typeof PhotonFxAdapter !== 'undefined' && PhotonFxAdapter.canParse(rawInput, filePath)) {
            const m = PhotonFxAdapter.inspect(rawInput, filePath);
            if (m) return m;
        }
        if (typeof rawInput === 'string') {
            if (typeof KbrModelSchema !== 'undefined' && KbrModelSchema.canParse(rawInput, filePath)) {
                const m = KbrModelSchema.inspect(rawInput, filePath, extraRoots);
                if (m) return m;
            }
            if (typeof LumenFxSchema !== 'undefined' && LumenFxSchema.canParse(rawInput, filePath)) {
                const m = LumenFxSchema.inspect(rawInput, filePath, extraRoots);
                if (m) return m;
            }
            if (typeof SnowstormParser !== 'undefined' && SnowstormParser.canParse(rawInput, filePath)) {
                const m = SnowstormParser.inspect(rawInput, filePath);
                if (m) return m;
            }
        }
        return null;
    }

    function readFileForInspection(filePath, scopeHint) {
        if (!filePath || Platform.isVirtualPath(filePath)) return null;
        if (filePath.toLowerCase().endsWith('.fx')) {
            const bytes = Platform.readBinaryFile(filePath, scopeHint);
            return bytes ? PhotonFxAdapter.encodeBinaryString(bytes) : null;
        }
        return Platform.readTextFile(filePath, scopeHint);
    }

    function collectParticleDataPoints(project) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        if (!p) return [];
        const anims = (p === (typeof Project !== 'undefined' ? Project : null) && typeof Animation !== 'undefined' && Array.isArray(Animation.all))
            ? Animation.all
            : (Array.isArray(p.animations) ? p.animations : []);

        const list = [];
        for (const anim of anims) {
            const effects = anim?.animators?.effects;
            const kfs = Array.isArray(effects?.particle) ? effects.particle : [];
            for (const kf of kfs) {
                const points = Array.isArray(kf.data_points) ? kf.data_points : [];
                for (let dpIdx = 0; dpIdx < points.length; dpIdx++) {
                    const dp = points[dpIdx];
                    list.push({
                        animation: anim,
                        animationUuid: anim.uuid,
                        animationName: anim.name || 'animation',
                        keyframe: kf,
                        keyframeUuid: kf.uuid,
                        time: Number(kf.time) || 0,
                        dataPointIndex: dpIdx,
                        dataPoint: dp,
                        bindingKey: makeBindingKey(anim.uuid, kf.uuid, dpIdx)
                    });
                }
            }
        }
        return list;
    }

    function syncPreviewForRecord(project, record, extraRoots = []) {
        if (!record || !record.rawText) return;
        const filePath = record.resolvedPath || record.originalPath || record.virtualPath;
        if (record.format === 'bedrock_snowstorm') {
            SnowstormPreview.registerOrUpdateAsset(project, record.id, record.rawText, {
                filePath,
                texturePath: record.texturePath,
                textureDataUrl: record.textureDataUrl
            });
        } else if (record.format === 'lumenfx_json' && typeof LumenFxPreview !== 'undefined') {
            LumenFxPreview.registerOrUpdateAsset(project, record.id, record.rawText, {
                filePath,
                extraRoots,
                textureDataUrl: record.textureDataUrl,
                embeddedTextures: record.embeddedTextures,
                embeddedMeshes: record.embeddedMeshes,
                embeddedShaders: record.embeddedShaders
            });
        } else if (record.format === 'photon_fx' && typeof LumenFxPreview !== 'undefined' && typeof PhotonFxAdapter !== 'undefined') {
            const meta = PhotonFxAdapter.inspect(record.rawText, filePath);
            if (meta?.previewLumenFx) {
                LumenFxPreview.registerOrUpdateAsset(project, record.id, JSON.stringify(meta.previewLumenFx), {
                    filePath,
                    extraRoots,
                    textureDataUrl: record.textureDataUrl,
                    embeddedTextures: record.embeddedTextures
                });
            }
        } else if (record.format === 'kbr_3d_particle' && typeof Kbr3dPreview !== 'undefined') {
            Kbr3dPreview.registerOrUpdateAsset(project, record.id, record.rawText, {
                filePath,
                extraRoots,
                textureDataUrl: record.textureDataUrl,
                embeddedModels: record.embeddedModels,
                embeddedTextures: record.embeddedTextures
            });
        }
    }

    function upsertAsset(project, info) {
        const state = getState(project, true);
        const rawText = typeof info.rawText === 'string' ? info.rawText : '';
        const hash = info.hash || (rawText ? Platform.sha256(rawText) : '');
        const fileName = info.fileName || Platform.basename(info.resolvedPath || info.originalPath || info.relativePath || 'particle.json') || 'particle.json';
        const id = info.id || makeAssetId(fileName, hash || Platform.sha256(info.originalPath || fileName));

        const existing = state.assets.get(id) || {};
        const record = {
            id,
            format: info.format || existing.format || 'bedrock_snowstorm',
            originKind: info.originKind ?? existing.originKind ?? '',
            fileName,
            originalPath: info.originalPath ?? existing.originalPath ?? '',
            relativePath: info.relativePath ?? existing.relativePath ?? '',
            resolvedPath: info.resolvedPath ?? existing.resolvedPath ?? '',
            virtualPath: info.virtualPath || existing.virtualPath || makeVirtualPath(id, fileName),
            rawText: rawText || existing.rawText || '',
            hash: hash || existing.hash || '',
            identifier: info.identifier ?? existing.identifier ?? '',
            textureRef: info.textureRef ?? existing.textureRef ?? '',
            isBuiltinTexture: info.isBuiltinTexture ?? existing.isBuiltinTexture ?? false,
            texturePath: info.texturePath ?? existing.texturePath ?? '',
            textureRelativePath: info.textureRelativePath ?? existing.textureRelativePath ?? '',
            textureDataUrl: info.textureDataUrl ?? existing.textureDataUrl ?? '',
            textureHash: info.textureHash ?? existing.textureHash ?? '',
            textureDimensions: info.textureDimensions ?? existing.textureDimensions ?? null,
            embeddedTextures: Object.assign({}, existing.embeddedTextures || {}, info.embeddedTextures || {}),
            embeddedMeshes: Object.assign({}, existing.embeddedMeshes || {}, info.embeddedMeshes || {}),
            embeddedShaders: Object.assign({}, existing.embeddedShaders || {}, info.embeddedShaders || {}),
            embeddedModels: Object.assign({}, existing.embeddedModels || {}, info.embeddedModels || {}),
            extraDeps: info.extraDeps ?? existing.extraDeps ?? null,
            models: Array.isArray(info.models) ? info.models.slice() : (existing.models || []),
            status: info.status || existing.status || (rawText ? 'resolved' : 'missing'),
            missingDependencies: Array.isArray(info.missingDependencies) ? info.missingDependencies.slice() : (existing.missingDependencies || [])
        };

        state.assets.set(id, record);
        indexAssetPaths(state, record);
        syncPreviewForRecord(project, record, state.projectDir ? [state.projectDir] : []);
        return record;
    }

    function indexAssetPaths(state, record) {
        const keys = [record.resolvedPath, record.originalPath, record.relativePath, record.virtualPath];
        for (const p of keys) {
            if (!p) continue;
            state.pathIndex.set(Platform.pathKey(p), record.id);
        }
    }

    function bindDataPoint(project, animUuid, kfUuid, dpIndex, assetId) {
        const state = getState(project, true);
        const key = makeBindingKey(animUuid, kfUuid, dpIndex);
        state.bindings.set(key, assetId);
    }

    function setBindingMeta(project, animUuid, kfUuid, dpIndex, meta) {
        const state = getState(project, true);
        const key = makeBindingKey(animUuid, kfUuid, dpIndex);
        if (!meta) {
            state.bindingMeta.delete(key);
        } else {
            state.bindingMeta.set(key, {
                participantRole: meta.participantRole || 'primary',
                locatorUuid: meta.locatorUuid || ''
            });
        }
    }

    function getBindingMeta(project, animUuid, kfUuid, dpIndex) {
        const state = getState(project, false);
        if (!state) return null;
        return state.bindingMeta.get(makeBindingKey(animUuid, kfUuid, dpIndex)) || null;
    }

    function resolveAssetKeyForDataPoint(project, kf, dpIndex, dp) {
        const state = getState(project, false);
        if (!state) return null;
        const animUuid = kf?.animator?.animation?.uuid || '';
        const bKey = makeBindingKey(animUuid, kf?.uuid, dpIndex);
        const boundId = state.bindings.get(bKey);
        if (boundId && state.assets.has(boundId)) {
            return boundId;
        }
        if (dp?.file) {
            const pKey = Platform.pathKey(dp.file);
            const byPath = state.pathIndex.get(pKey);
            if (byPath && state.assets.has(byPath)) return byPath;
            for (const rec of state.assets.values()) {
                if (rec.virtualPath === dp.file || Platform.pathKey(rec.resolvedPath) === pKey || Platform.pathKey(rec.originalPath) === pKey) {
                    return rec.id;
                }
            }
        }
        return null;
    }

    function getAssetById(project, assetId) {
        const state = getState(project, false);
        return state ? (state.assets.get(assetId) || null) : null;
    }

    function updateAssetContent(project, assetId, newRawInput, newTexturePathOrDataUrl) {
        const state = getState(project, false);
        if (!state) return null;
        const existing = state.assets.get(assetId);
        if (!existing) return null;
        const extraRoots = state.projectDir ? [state.projectDir] : [];
        const meta = inspectAnyAsset(newRawInput, existing.resolvedPath || existing.virtualPath, extraRoots);
        if (!meta) {
            throw new Error(`Invalid particle content for asset ${existing.fileName}`);
        }
        existing.format = meta.format;
        existing.originKind = meta.originKind || existing.originKind || '';
        existing.rawText = meta.rawText;
        existing.hash = Platform.sha256(meta.rawText);
        existing.identifier = meta.identifier;
        existing.textureRef = meta.textureRef ?? existing.textureRef;
        existing.isBuiltinTexture = meta.isBuiltinTexture ?? existing.isBuiltinTexture;

        if (typeof newTexturePathOrDataUrl === 'string' && newTexturePathOrDataUrl.length) {
            if (newTexturePathOrDataUrl.startsWith('data:')) {
                existing.textureDataUrl = newTexturePathOrDataUrl;
                const decoded = Platform.dataUrlToBinary(newTexturePathOrDataUrl);
                if (decoded) {
                    existing.textureHash = Platform.sha256(decoded.bytes);
                    existing.textureDimensions = Platform.readPngDimensions(decoded.bytes);
                }
            } else {
                existing.texturePath = newTexturePathOrDataUrl;
                const bytes = Platform.readBinaryFile(newTexturePathOrDataUrl);
                if (bytes) {
                    existing.textureHash = Platform.sha256(bytes);
                    existing.textureDimensions = Platform.readPngDimensions(bytes);
                    if (state.mode === 'embedded') {
                        existing.textureDataUrl = Platform.binaryToDataUrl(bytes, Platform.guessMimeType(newTexturePathOrDataUrl));
                    }
                }
            }
        }

        syncPreviewForRecord(project, existing, extraRoots);
        if (typeof Project !== 'undefined' && Project) {
            Project.saved = false;
        }
        if (typeof Animator !== 'undefined' && Animator.open && typeof Animator.preview === 'function') {
            Animator.preview();
        }
        return existing;
    }

    function registerUploadedFile(project, filePath, content) {
        const state = getState(project, true);
        const extraRoots = [];
        if (state.projectDir) extraRoots.push(state.projectDir);

        let rawInput = content;
        if ((rawInput === undefined || rawInput === null || (typeof filePath === 'string' && filePath.toLowerCase().endsWith('.fx') && typeof rawInput === 'string' && !rawInput.startsWith('PHOTON_FX_B64:'))) && filePath) {
            rawInput = readFileForInspection(filePath, Platform.dirname(filePath));
        }

        const meta = inspectAnyAsset(rawInput, filePath, extraRoots);
        if (!meta) return null;

        let texPath = '';
        let texDataUrl = '';
        let texHash = '';
        let texDims = null;
        const missingDependencies = [];
        const embeddedModels = {};
        const embeddedTextures = {};
        const embeddedMeshes = {};
        const embeddedShaders = {};

        if (meta.format === 'bedrock_snowstorm') {
            texPath = meta.textureRef && !meta.isBuiltinTexture
                ? (SnowstormParser.resolveTextureOnDisk(meta.textureRef, filePath, extraRoots) || '')
                : '';
            if (texPath) {
                const bytes = Platform.readBinaryFile(texPath);
                if (bytes) {
                    texHash = Platform.sha256(bytes);
                    texDims = Platform.readPngDimensions(bytes);
                    if (state.mode === 'embedded') {
                        texDataUrl = Platform.binaryToDataUrl(bytes, Platform.guessMimeType(texPath));
                    }
                }
            }
            if (meta.textureRef && !meta.isBuiltinTexture && !texPath && !texDataUrl) {
                missingDependencies.push({type: 'texture', ref: meta.textureRef});
            }
        } else if (meta.format === 'lumenfx_json') {
            for (const t of (meta.dependencies?.textures || [])) {
                if (t.resolvedPath) {
                    if (!texPath) texPath = t.resolvedPath;
                    if (state.mode === 'embedded') {
                        const bytes = Platform.readBinaryFile(t.resolvedPath);
                        if (bytes) embeddedTextures[t.ref] = Platform.binaryToDataUrl(bytes, Platform.guessMimeType(t.resolvedPath));
                    }
                }
            }
            for (const s of (meta.dependencies?.shaders || [])) {
                if (s.resolvedPath && state.mode === 'embedded') {
                    const txt = Platform.readTextFile(s.resolvedPath);
                    if (txt) embeddedShaders[s.ref] = txt;
                }
            }
            for (const m of (meta.dependencies?.meshes || [])) {
                if (m.lfmeshPath && state.mode === 'embedded') {
                    const bytes = Platform.readBinaryFile(m.lfmeshPath);
                    if (bytes) embeddedMeshes[m.ref] = Platform.bytesToBase64(bytes);
                }
            }
            for (const miss of (meta.dependencies?.missing || [])) {
                missingDependencies.push(miss);
            }
        } else if (meta.format === 'kbr_3d_particle') {
            texPath = meta.texturePath || '';
            for (const d of (meta.descriptors || [])) {
                if (d.descriptor) {
                    const geomText = d.geometryPath ? Platform.readTextFile(d.geometryPath) : '';
                    embeddedModels[d.ref] = {
                        descriptor: d.descriptor.raw || d.descriptor,
                        geometryJson: geomText ? KbrModelSchema.safeParseJson(geomText) : null
                    };
                }
                if (d.texturePath) {
                    if (!texPath) texPath = d.texturePath;
                    const bytes = Platform.readBinaryFile(d.texturePath);
                    if (bytes && state.mode === 'embedded') {
                        embeddedTextures[d.descriptor?.texture || d.ref] = Platform.binaryToDataUrl(bytes, Platform.guessMimeType(d.texturePath));
                    }
                }
            }
            for (const miss of (meta.missingDependencies || [])) {
                missingDependencies.push(miss);
            }
        }

        const relPath = state.projectDir && filePath && !Platform.isVirtualPath(filePath)
            ? Platform.relativePath(state.projectDir, filePath)
            : '';
        const contentHash = Platform.sha256(meta.rawText);

        let existingId = filePath
            ? (state.pathIndex.get(Platform.pathKey(filePath)) || (relPath ? state.pathIndex.get(Platform.pathKey(relPath)) : undefined))
            : undefined;
        if (!existingId) {
            for (const rec of state.assets.values()) {
                if (rec.hash && rec.hash === contentHash && (!rec.resolvedPath || !filePath || Platform.pathKey(rec.resolvedPath) === Platform.pathKey(filePath))) {
                    existingId = rec.id;
                    break;
                }
            }
        }

        const defaultExt = meta.format === 'photon_fx' ? '.fx' : (meta.format === 'bedrock_snowstorm' ? '.particle.json' : '.json');
        const record = upsertAsset(project, {
            id: existingId,
            format: meta.format,
            originKind: meta.originKind || '',
            fileName: Platform.basename(filePath || '') || `${Platform.sanitizeFilename(meta.identifier || 'particle')}${defaultExt}`,
            originalPath: filePath || '',
            relativePath: relPath,
            resolvedPath: filePath || '',
            rawText: meta.rawText,
            hash: contentHash,
            identifier: meta.identifier,
            textureRef: meta.textureRef || '',
            isBuiltinTexture: Boolean(meta.isBuiltinTexture),
            texturePath: texPath || '',
            textureDataUrl: texDataUrl,
            textureHash: texHash,
            textureDimensions: texDims,
            embeddedTextures,
            embeddedMeshes,
            embeddedShaders,
            embeddedModels,
            status: state.mode === 'embedded' ? 'embedded' : 'resolved',
            missingDependencies
        });

        if (filePath) {
            const pKey = Platform.pathKey(filePath);
            for (const entry of collectParticleDataPoints(project)) {
                if (entry.dataPoint?.file && Platform.pathKey(entry.dataPoint.file) === pKey) {
                    bindDataPoint(project, entry.animationUuid, entry.keyframeUuid, entry.dataPointIndex, record.id);
                }
            }
        }
        return record;
    }

    /**
     * Create a new in-project or on-disk particle asset and bind it to a particle keyframe
     * on the active (or specified) animation at the given time.
     */
    function createAndBindEffect(project, options = {}) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        if (!p) throw new Error('No active Blockbench project');
        let anim = options.animation || (typeof Animation !== 'undefined' ? Animation.selected : null);
        if (!anim && typeof Animation !== 'undefined' && Array.isArray(Animation.all) && Animation.all.length) {
            anim = Animation.all[0];
        }
        if (!anim) throw new Error('No animation found in current project');
        if (!anim.animators?.effects && typeof anim.getBoneAnimator === 'function') {
            anim.animators.effects = new EffectAnimator(anim);
        }
        const effects = anim.animators?.effects;
        if (!effects) throw new Error('Effects animator unavailable on animation');

        const state = getState(p, true);
        const rawText = options.rawText || '';
        const filePath = options.filePath || '';
        const meta = inspectAnyAsset(rawText, filePath || options.fileName, state.projectDir ? [state.projectDir] : []);
        if (!meta) throw new Error('Unable to parse created particle content');

        const hash = Platform.sha256(meta.rawText);
        const defaultExt = meta.format === 'photon_fx' ? '.fx' : '.json';
        const fileName = options.fileName || Platform.basename(filePath) || `${Platform.sanitizeFilename(meta.identifier || 'effect')}${defaultExt}`;
        const assetId = makeAssetId(fileName, hash);
        const virtualPath = makeVirtualPath(assetId, fileName);

        const record = upsertAsset(p, {
            id: assetId,
            format: meta.format,
            originKind: meta.originKind || '',
            fileName,
            originalPath: filePath || virtualPath,
            resolvedPath: filePath || '',
            virtualPath,
            rawText: meta.rawText,
            hash,
            identifier: meta.identifier,
            textureRef: meta.textureRef || '',
            isBuiltinTexture: Boolean(meta.isBuiltinTexture),
            texturePath: options.texturePath || meta.texturePath || '',
            textureDataUrl: options.textureDataUrl || '',
            embeddedModels: options.embeddedModels || {},
            embeddedTextures: options.embeddedTextures || {},
            embeddedMeshes: options.embeddedMeshes || {},
            status: filePath ? 'resolved' : 'embedded'
        });

        const time = Number.isFinite(Number(options.time))
            ? Number(options.time)
            : (typeof Timeline !== 'undefined' ? (Number(Timeline.time) || 0) : 0);
        const dp = {
            effect: options.effectName || record.identifier || fileName,
            locator: options.locator || '',
            script: options.script || '',
            file: filePath || record.virtualPath
        };
        const kf = effects.addKeyframe({
            channel: 'particle',
            time,
            data_points: [dp]
        });
        const dpIdx = Math.max(0, (kf.data_points?.length || 1) - 1);
        bindDataPoint(p, anim.uuid, kf.uuid, dpIdx, record.id);
        if (options.participantRole || options.locatorUuid) {
            setBindingMeta(p, anim.uuid, kf.uuid, dpIdx, {
                participantRole: options.participantRole || 'primary',
                locatorUuid: options.locatorUuid || ''
            });
        }

        if (typeof AssetResolver !== 'undefined' && typeof AssetResolver.scanProject === 'function') {
            AssetResolver.scanProject(p, {notify: false});
        }
        if (typeof Animator !== 'undefined' && Animator.open && typeof Animator.preview === 'function') {
            Animator.preview();
        }
        if (typeof ParticleCuePanel !== 'undefined' && typeof ParticleCuePanel.refresh === 'function') {
            ParticleCuePanel.refresh();
        }
        return {record, keyframe: kf, dataPointIndex: dpIdx};
    }

    function serializeProjectMetadata(project, options = {}) {
        const state = getState(project, false);
        const entries = collectParticleDataPoints(project);
        if (!state || (!entries.length && !state.assets.size)) return null;

        const embed = options.embed !== undefined ? Boolean(options.embed) : (state.mode === 'embedded');
        const usedAssetIds = new Set();
        const bindings = {};
        const bindingMetaOut = {};

        for (const item of entries) {
            const assetId = resolveAssetKeyForDataPoint(project, item.keyframe, item.dataPointIndex, item.dataPoint);
            if (assetId) {
                usedAssetIds.add(assetId);
                bindings[item.bindingKey] = assetId;
            }
            const bm = state.bindingMeta.get(item.bindingKey);
            if (bm && (bm.participantRole || bm.locatorUuid)) {
                bindingMetaOut[item.bindingKey] = {
                    participantRole: bm.participantRole || 'primary',
                    locatorUuid: bm.locatorUuid || ''
                };
            }
        }

        const assetsOut = {};
        const projDir = options.projectDir || (project?.save_path ? Platform.dirname(project.save_path) : state.projectDir);

        for (const assetId of usedAssetIds) {
            const rec = state.assets.get(assetId);
            if (!rec) continue;
            const relFromSave = (!embed && projDir && rec.resolvedPath && !Platform.isVirtualPath(rec.resolvedPath))
                ? Platform.relativePath(projDir, rec.resolvedPath)
                : rec.relativePath;
            const texRelFromSave = (!embed && projDir && rec.texturePath && !Platform.isVirtualPath(rec.texturePath))
                ? Platform.relativePath(projDir, rec.texturePath)
                : rec.textureRelativePath;

            const serialized = {
                id: rec.id,
                format: rec.format,
                originKind: rec.originKind || undefined,
                fileName: rec.fileName,
                identifier: rec.identifier,
                hash: rec.hash,
                textureRef: rec.textureRef,
                isBuiltinTexture: rec.isBuiltinTexture,
                textureHash: rec.textureHash,
                textureDimensions: rec.textureDimensions || undefined,
                relativePath: !embed ? (relFromSave || undefined) : undefined,
                textureRelativePath: !embed ? (texRelFromSave || undefined) : undefined,
                originalPathHint: !embed ? (rec.originalPath || undefined) : undefined,
                virtualPath: embed ? rec.virtualPath : undefined
            };

            if (embed || !rec.resolvedPath) {
                serialized.rawText = rec.rawText;
                if (rec.textureDataUrl) {
                    serialized.textureDataUrl = rec.textureDataUrl;
                } else if (rec.texturePath && Platform.fileExists(rec.texturePath)) {
                    const bytes = Platform.readBinaryFile(rec.texturePath);
                    if (bytes) {
                        serialized.textureDataUrl = Platform.binaryToDataUrl(bytes, Platform.guessMimeType(rec.texturePath));
                        serialized.textureHash = Platform.sha256(bytes);
                        serialized.textureDimensions = Platform.readPngDimensions(bytes) || undefined;
                    }
                }
                if (rec.embeddedTextures && Object.keys(rec.embeddedTextures).length) {
                    serialized.embeddedTextures = rec.embeddedTextures;
                }
                if (rec.embeddedMeshes && Object.keys(rec.embeddedMeshes).length) {
                    serialized.embeddedMeshes = rec.embeddedMeshes;
                }
                const embeddedShadersOut = Object.assign({}, rec.embeddedShaders || {});
                if (rec.format === 'lumenfx_json' && typeof LumenFxSchema !== 'undefined' && rec.rawText) {
                    const lm = LumenFxSchema.inspect(rec.rawText, rec.resolvedPath || rec.originalPath || '', projDir ? [projDir] : []);
                    if (lm?.dependencies?.shaders) {
                        for (const s of lm.dependencies.shaders) {
                            if (!embeddedShadersOut[s.ref] && s.resolvedPath && Platform.fileExists(s.resolvedPath)) {
                                const txt = Platform.readTextFile(s.resolvedPath);
                                if (txt) embeddedShadersOut[s.ref] = txt;
                            }
                        }
                    }
                }
                if (Object.keys(embeddedShadersOut).length) {
                    serialized.embeddedShaders = embeddedShadersOut;
                }
                if (rec.embeddedModels && Object.keys(rec.embeddedModels).length) {
                    serialized.embeddedModels = rec.embeddedModels;
                }
                if (Array.isArray(rec.models) && rec.models.length) {
                    serialized.models = rec.models;
                }
            }
            assetsOut[assetId] = serialized;
        }

        if (!Object.keys(assetsOut).length && !Object.keys(bindings).length && !Object.keys(bindingMetaOut).length) {
            return null;
        }

        return {
            schemaVersion: SCHEMA_VERSION,
            mode: embed ? 'embedded' : (options.mode || state.mode || 'linked'),
            assets: assetsOut,
            bindings,
            bindingMeta: Object.keys(bindingMetaOut).length ? bindingMetaOut : undefined
        };
    }

    function hydrateFromMetadata(project, meta, projectPath) {
        const state = getState(project, true);
        if (projectPath && !Platform.isVirtualPath(projectPath)) {
            state.projectDir = Platform.dirname(projectPath);
        }
        if (!meta || typeof meta !== 'object') return;

        state.mode = meta.mode || 'linked';
        if (meta.bindings && typeof meta.bindings === 'object') {
            for (const [bKey, assetId] of Object.entries(meta.bindings)) {
                if (typeof assetId === 'string') {
                    state.bindings.set(bKey, assetId);
                }
            }
        }
        if (meta.bindingMeta && typeof meta.bindingMeta === 'object') {
            for (const [bKey, bm] of Object.entries(meta.bindingMeta)) {
                if (bm && typeof bm === 'object') {
                    state.bindingMeta.set(bKey, {
                        participantRole: bm.participantRole || 'primary',
                        locatorUuid: bm.locatorUuid || ''
                    });
                }
            }
        }
        if (meta.assets && typeof meta.assets === 'object') {
            for (const [assetId, info] of Object.entries(meta.assets)) {
                if (!info || typeof info !== 'object') continue;
                const resolvedFromRel = (state.projectDir && info.relativePath)
                    ? Platform.resolvePath(state.projectDir, info.relativePath)
                    : '';
                const resolvedTexFromRel = (state.projectDir && info.textureRelativePath)
                    ? Platform.resolvePath(state.projectDir, info.textureRelativePath)
                    : '';

                let rawText = typeof info.rawText === 'string' ? info.rawText : '';
                let resolvedPath = '';
                if (!rawText && resolvedFromRel && Platform.fileExists(resolvedFromRel)) {
                    rawText = readFileForInspection(resolvedFromRel) || '';
                    resolvedPath = resolvedFromRel;
                }
                const texturePath = (resolvedTexFromRel && Platform.fileExists(resolvedTexFromRel))
                    ? resolvedTexFromRel
                    : '';

                const hydratedShaders = Object.assign({}, info.embeddedShaders || {});
                if (state.projectDir && info.shaderRelativePaths && typeof info.shaderRelativePaths === 'object') {
                    for (const [sRef, sRel] of Object.entries(info.shaderRelativePaths)) {
                        if (!hydratedShaders[sRef] && typeof sRel === 'string') {
                            const fullSh = Platform.resolvePath(state.projectDir, sRel);
                            if (Platform.fileExists(fullSh)) {
                                const sTxt = Platform.readTextFile(fullSh);
                                if (sTxt) hydratedShaders[sRef] = sTxt;
                            }
                        }
                    }
                }

                const hydratedTextures = Object.assign({}, info.embeddedTextures || {});
                if (state.projectDir && info.extraTextureRelativePaths && typeof info.extraTextureRelativePaths === 'object') {
                    for (const [tRef, tRel] of Object.entries(info.extraTextureRelativePaths)) {
                        if (!hydratedTextures[tRef] && typeof tRel === 'string') {
                            const fullTx = Platform.resolvePath(state.projectDir, tRel);
                            if (Platform.fileExists(fullTx)) {
                                const tBytes = Platform.readBinaryFile(fullTx);
                                if (tBytes) hydratedTextures[tRef] = Platform.binaryToDataUrl(tBytes, Platform.guessMimeType(fullTx));
                            }
                        }
                    }
                }

                const hydratedMeshes = Object.assign({}, info.embeddedMeshes || {});
                if (state.projectDir && info.meshRelativePaths && typeof info.meshRelativePaths === 'object') {
                    for (const [mRef, mRel] of Object.entries(info.meshRelativePaths)) {
                        if (!hydratedMeshes[mRef] && typeof mRel === 'string') {
                            const fullMesh = Platform.resolvePath(state.projectDir, mRel);
                            if (Platform.fileExists(fullMesh)) {
                                const mBytes = Platform.readBinaryFile(fullMesh);
                                if (mBytes) hydratedMeshes[mRef] = Platform.bytesToBase64(mBytes);
                            }
                        }
                    }
                }

                const hydratedModels = Object.assign({}, info.embeddedModels || {});
                if (state.projectDir && info.modelRelativePaths && typeof info.modelRelativePaths === 'object') {
                    for (const [mRef, mPaths] of Object.entries(info.modelRelativePaths)) {
                        const entryObj = Object.assign({}, hydratedModels[mRef] || {});
                        if (mPaths?.descriptorPath && !entryObj.descriptor) {
                            const fullDesc = Platform.resolvePath(state.projectDir, mPaths.descriptorPath);
                            if (Platform.fileExists(fullDesc)) {
                                try { entryObj.descriptor = JSON.parse(Platform.readTextFile(fullDesc)); } catch (_e) {}
                            }
                        }
                        if (mPaths?.geometryPath && !entryObj.geometryJson) {
                            const fullGeo = Platform.resolvePath(state.projectDir, mPaths.geometryPath);
                            if (Platform.fileExists(fullGeo)) {
                                try { entryObj.geometryJson = JSON.parse(Platform.readTextFile(fullGeo)); } catch (_e) {}
                            }
                        }
                        if (entryObj.descriptor || entryObj.geometryJson) {
                            hydratedModels[mRef] = entryObj;
                        }
                    }
                }

                upsertAsset(project, {
                    id: info.id || assetId,
                    format: info.format || 'bedrock_snowstorm',
                    originKind: info.originKind || '',
                    fileName: info.fileName || 'particle.json',
                    originalPath: info.originalPathHint || '',
                    relativePath: info.relativePath || '',
                    resolvedPath,
                    virtualPath: info.virtualPath || makeVirtualPath(info.id || assetId, info.fileName),
                    rawText,
                    hash: info.hash || (rawText ? Platform.sha256(rawText) : ''),
                    identifier: info.identifier || '',
                    textureRef: info.textureRef || '',
                    isBuiltinTexture: Boolean(info.isBuiltinTexture),
                    texturePath,
                    textureRelativePath: info.textureRelativePath || '',
                    textureDataUrl: info.textureDataUrl || '',
                    textureHash: info.textureHash || '',
                    textureDimensions: info.textureDimensions || null,
                    embeddedTextures: hydratedTextures,
                    embeddedMeshes: hydratedMeshes,
                    embeddedShaders: hydratedShaders,
                    embeddedModels: hydratedModels,
                    models: Array.isArray(info.models) ? info.models : [],
                    status: rawText ? (state.mode === 'embedded' ? 'embedded' : 'resolved') : 'missing'
                });
            }
        }
    }

    function disposeProject(project) {
        const id = projectId(project);
        states.delete(id);
    }

    function installHooks() {
        if (hooksInstalled) return;
        hooksInstalled = true;

        // 0. Wrap KeyframeDataPoint.prototype.extend so virtual particlecue:// paths, non-Snowstorm files (.fx/LumenFX/KBR),
        //    and missing legacy paths are preserved without spamming native Blockbench ENOENT/JSON errors.
        if (typeof KeyframeDataPoint !== 'undefined' && KeyframeDataPoint.prototype?.extend) {
            originals.dpExtend = KeyframeDataPoint.prototype.extend;
            KeyframeDataPoint.prototype.extend = function (data) {
                if (this.keyframe?.channel === 'particle' && data && typeof data.file === 'string' && data.file.trim()) {
                    const rawFile = data.file.trim();
                    if (Platform.isVirtualPath(rawFile) || rawFile.toLowerCase().endsWith('.fx')) {
                        const cloned = Object.assign({}, data, {file: ''});
                        const res = originals.dpExtend.call(this, cloned);
                        this.file = rawFile;
                        return res;
                    }
                    const projDir = (typeof Project !== 'undefined' && Project?.save_path) ? Platform.dirname(Project.save_path) : '';
                    const candidate = (!Platform.isAbsolutePath(rawFile) && projDir)
                        ? Platform.resolvePath(projDir, rawFile)
                        : rawFile;
                    if (typeof isApp !== 'undefined' && isApp && !Platform.fileExists(candidate)) {
                        const cloned = Object.assign({}, data, {file: ''});
                        const res = originals.dpExtend.call(this, cloned);
                        this.file = rawFile;
                        return res;
                    }
                }
                return originals.dpExtend.call(this, data);
            };
        }

        // 1. Wrap Animator.loadParticleEmitter to support Snowstorm + LumenFX + KBR 3D + Photon .fx
        if (typeof Animator !== 'undefined' && typeof Animator.loadParticleEmitter === 'function') {
            originals.loadParticleEmitter = Animator.loadParticleEmitter;
            Animator.loadParticleEmitter = function (filePath, content) {
                const project = typeof Project !== 'undefined' ? Project : null;
                const record = registerUploadedFile(project, filePath, content);

                // For non-Snowstorm formats, bypass native Wintersky parser (which only understands Snowstorm)
                if (record && record.format !== 'bedrock_snowstorm') {
                    if (typeof ParticleCuePanel !== 'undefined' && typeof ParticleCuePanel.refresh === 'function') {
                        ParticleCuePanel.refresh();
                    }
                    return null;
                }

                const result = originals.loadParticleEmitter.call(this, filePath, content);
                if (result?.config && record) {
                    const resolvedTex = record.textureDataUrl || (record.texturePath ? Platform.toFileUrl(record.texturePath) : '');
                    if (resolvedTex && (!result.config.texture_source_category || result.config.texture_source_category === 'placeholder')) {
                        result.config.preview_texture = record.texturePath || record.textureDataUrl;
                        result.config.updateTexture();
                    }
                    const origUpdateTex = result.config.updateTexture.bind(result.config);
                    result.config.updateTexture = function () {
                        const out = origUpdateTex();
                        if (this.preview_texture && project) {
                            const texVal = this.preview_texture;
                            if (typeof texVal === 'string' && texVal.length) {
                                if (texVal.startsWith('data:')) {
                                    record.textureDataUrl = texVal;
                                } else {
                                    record.texturePath = texVal;
                                }
                                SnowstormPreview.updateAssetTexture(project, record.id, texVal);
                            }
                        }
                        return out;
                    };
                }
                if (typeof ParticleCuePanel !== 'undefined' && typeof ParticleCuePanel.refresh === 'function') {
                    ParticleCuePanel.refresh();
                }
                return result;
            };
        }

        // 2. Hook load_project (runs BEFORE animations parse in bbmodel.js:444)
        const onLoadProject = ({model, path}) => {
            const project = typeof Project !== 'undefined' ? Project : null;
            if (!project) return;
            const state = getState(project, true);
            if (path && !Platform.isVirtualPath(path)) {
                state.projectDir = Platform.dirname(path);
            }
            if (model && model.particlecue_studio) {
                state.pendingMeta = model.particlecue_studio;
                hydrateFromMetadata(project, model.particlecue_studio, path || project.save_path);
            } else {
                state.pendingMeta = null;
            }
        };

        // 3. Hook Codecs.project parsed (runs AFTER animations/locators are fully built)
        const onParsed = ({model}) => {
            const project = typeof Project !== 'undefined' ? Project : null;
            if (!project) return;
            const state = getState(project, true);
            if (project.save_path && !Platform.isVirtualPath(project.save_path)) {
                state.projectDir = Platform.dirname(project.save_path);
            }
            if (model?.particlecue_studio && !state.assets.size) {
                hydrateFromMetadata(project, model.particlecue_studio, project.save_path);
            }
            const report = AssetResolver.scanProject(project, {notify: true});
            state.lastDiagnostics = report;
            if (typeof Animator !== 'undefined' && Animator.open && typeof Animator.preview === 'function') {
                Animator.preview();
            }
            if (typeof ParticleCuePanel !== 'undefined' && typeof ParticleCuePanel.refresh === 'function') {
                ParticleCuePanel.refresh();
            }
        };

        // 4. Hook save_project (bbmodel.js:397)
        const onSaveProject = ({model, options}) => {
            if (!model || options?.backup) return;
            const project = typeof Project !== 'undefined' ? Project : null;
            if (!project) return;
            const state = getState(project, false);
            if (!state) return;

            const isEmbedded = state.mode === 'embedded';
            const payload = serializeProjectMetadata(project, {embed: isEmbedded});
            if (payload) {
                model.particlecue_studio = payload;
                if (isEmbedded && Array.isArray(model.animations)) {
                    for (const anim of model.animations) {
                        const kfs = anim?.animators?.effects?.keyframes;
                        if (!Array.isArray(kfs)) continue;
                        for (const kf of kfs) {
                            if (kf.channel !== 'particle' || !Array.isArray(kf.data_points)) continue;
                            kf.data_points.forEach((dp, dpIdx) => {
                                const bKey = makeBindingKey(anim.uuid, kf.uuid, dpIdx);
                                const assetId = payload.bindings[bKey];
                                const asset = assetId && payload.assets[assetId];
                                if (asset && asset.virtualPath) {
                                    dp.file = asset.virtualPath;
                                }
                            });
                        }
                    }
                }
            }
        };

        const onCloseProject = ({project}) => {
            disposeProject(project);
        };

        Blockbench.on('load_project', onLoadProject);
        Blockbench.on('save_project', onSaveProject);
        Blockbench.on('close_project', onCloseProject);
        if (typeof Codecs !== 'undefined' && Codecs.project && typeof Codecs.project.on === 'function') {
            Codecs.project.on('parsed', onParsed);
            cleanups.push(() => Codecs.project.removeListener('parsed', onParsed));
        }
        cleanups.push(
            () => Blockbench.removeListener('load_project', onLoadProject),
            () => Blockbench.removeListener('save_project', onSaveProject),
            () => Blockbench.removeListener('close_project', onCloseProject)
        );
    }

    function uninstallHooks() {
        if (!hooksInstalled) return;
        hooksInstalled = false;
        if (originals.dpExtend && typeof KeyframeDataPoint !== 'undefined') {
            KeyframeDataPoint.prototype.extend = originals.dpExtend;
        }
        if (originals.loadParticleEmitter && typeof Animator !== 'undefined') {
            Animator.loadParticleEmitter = originals.loadParticleEmitter;
        }
        while (cleanups.length) {
            try { cleanups.pop()(); } catch (_err) {}
        }
        states.clear();
    }

    return {
        SCHEMA_VERSION,
        getState,
        makeBindingKey,
        makeAssetId,
        makeVirtualPath,
        inspectAnyAsset,
        readFileForInspection,
        collectParticleDataPoints,
        syncPreviewForRecord,
        upsertAsset,
        bindDataPoint,
        setBindingMeta,
        getBindingMeta,
        resolveAssetKeyForDataPoint,
        getAssetById,
        updateAssetContent,
        registerUploadedFile,
        createAndBindEffect,
        serializeProjectMetadata,
        hydrateFromMetadata,
        disposeProject,
        installHooks,
        uninstallHooks
    };
})();
