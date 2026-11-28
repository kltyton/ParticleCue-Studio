const PortableZip = (() => {
    const MANIFEST_NAME = 'particlecue_manifest.json';

    async function exportPortableZip(project, zipOutputPath, options = {}) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        if (!p) throw new Error('No active Blockbench project');
        if (typeof JSZip === 'undefined') throw new Error('JSZip is unavailable in this host');

        const scan = AssetResolver.scanProject(p, {notify: false});
        const state = KeyframeStore.getState(p, true);

        // Check for missing particles or missing non-builtin textures
        const missingErrors = [];
        for (const item of scan.items) {
            if (item.status === 'missing') {
                missingErrors.push(`Particle: ${item.file || item.effect} (${item.animationName} @ ${item.time}s)`);
            } else if (!item.textureResolved && item.textureRef) {
                missingErrors.push(`Texture: ${item.textureRef} (for ${item.identifier || item.file})`);
            }
        }
        if (missingErrors.length > 0 && !options.allowMissing) {
            throw new Error(Locale.t('dialog_embedded_missing_warn', {details: missingErrors.join('\n')}));
        }

        // Compile a fresh snapshot WITHOUT mutating the active open project or its save_path!
        const snapshot = Codecs.project.compile({raw: true, bitmaps: true, absolute_paths: true});
        const archive = new JSZip();
        const usedArchivePaths = new Set();

        const reserveUniqueEntry = (folder, hash, rawName) => {
            const safeBase = Platform.sanitizeFilename(rawName || 'asset');
            const prefix = String(hash || '00000000').slice(0, 8);
            let candidate = `${folder}/${prefix}_${safeBase}`;
            let counter = 1;
            while (usedArchivePaths.has(candidate.toLowerCase())) {
                candidate = `${folder}/${prefix}_${counter}_${safeBase}`;
                counter++;
            }
            usedArchivePaths.add(candidate.toLowerCase());
            return candidate;
        };

        const dataPoints = KeyframeStore.collectParticleDataPoints(p);
        const bindings = {};
        const assetsMeta = {};
        const manifestAssets = [];

        // Deduplicate by assetId so identical content shares one entry, while same-named distinct content gets distinct entries!
        const processedAssetIds = new Set();
        const assetArchivePathMap = new Map();

        for (const item of dataPoints) {
            const assetId = KeyframeStore.resolveAssetKeyForDataPoint(p, item.keyframe, item.dataPointIndex, item.dataPoint);
            if (!assetId) continue;
            const rec = state.assets.get(assetId);
            if (!rec || !rec.rawText) continue;

            bindings[item.bindingKey] = assetId;
            if (processedAssetIds.has(assetId)) continue;
            processedAssetIds.add(assetId);

            const particleHash = rec.hash || Platform.sha256(rec.rawText);
            const particleEntryPath = reserveUniqueEntry('particlecue_assets/particles', particleHash, rec.fileName || 'particle.json');
            if (rec.format === 'photon_fx' && typeof PhotonFxAdapter !== 'undefined') {
                const fxBytes = PhotonFxAdapter.toUint8Array(rec.rawText);
                archive.file(particleEntryPath, fxBytes || rec.rawText);
            } else {
                archive.file(particleEntryPath, rec.rawText);
            }
            assetArchivePathMap.set(assetId, particleEntryPath);

            let texEntryPath = '';
            let texHash = rec.textureHash || '';
            let texDims = rec.textureDimensions || null;

            if (!rec.isBuiltinTexture) {
                let texBytes = null;
                let texName = '';
                if (rec.texturePath && Platform.fileExists(rec.texturePath)) {
                    texBytes = Platform.readBinaryFile(rec.texturePath);
                    texName = Platform.basename(rec.texturePath);
                } else if (rec.textureDataUrl) {
                    const decoded = Platform.dataUrlToBinary(rec.textureDataUrl);
                    if (decoded) {
                        texBytes = decoded.bytes;
                        const refParsed = SnowstormParser.parseTextureReference(rec.textureRef);
                        texName = `${refParsed.stem || 'texture'}.png`;
                    }
                }
                if (texBytes) {
                    texHash = Platform.sha256(texBytes);
                    texDims = Platform.readPngDimensions(texBytes) || texDims;
                    texEntryPath = reserveUniqueEntry('particlecue_assets/textures', texHash, texName || 'texture.png');
                    archive.file(texEntryPath, texBytes);
                }
            }

            const shaderRelativePaths = {};
            const extraTextureRelativePaths = {};
            const meshRelativePaths = {};
            const modelRelativePaths = {};

            const projDir = (p.save_path && !Platform.isVirtualPath(p.save_path))
                ? Platform.dirname(p.save_path)
                : (state.projectDir || '');

            if (rec.format === 'lumenfx_json' && typeof LumenFxSchema !== 'undefined') {
                const lm = LumenFxSchema.inspect(
                    rec.rawText,
                    rec.resolvedPath || rec.originalPath || '',
                    projDir ? [projDir] : []
                );
                // 1. Archive all external & embedded .fsh shaders
                const shaderTexts = Object.assign({}, rec.embeddedShaders || {});
                if (lm?.dependencies?.shaders) {
                    for (const s of lm.dependencies.shaders) {
                        if (!shaderTexts[s.ref] && s.resolvedPath && Platform.fileExists(s.resolvedPath)) {
                            const txt = Platform.readTextFile(s.resolvedPath);
                            if (txt) shaderTexts[s.ref] = txt;
                        }
                    }
                }
                for (const [sRef, sText] of Object.entries(shaderTexts)) {
                    if (typeof sText !== 'string' || !sText.length) continue;
                    const sHash = Platform.sha256(sText);
                    const rawName = String(sRef).split(':').pop().split('/').pop() || 'shader';
                    const sFile = rawName.toLowerCase().endsWith('.fsh') ? rawName : `${rawName}.fsh`;
                    const sEntryPath = reserveUniqueEntry('particlecue_assets/shaders', sHash, sFile);
                    archive.file(sEntryPath, sText);
                    shaderRelativePaths[sRef] = sEntryPath;
                }

                // 2. Archive all multi-textures / decals referenced by LumenFX
                const texSources = new Map();
                if (rec.embeddedTextures) {
                    for (const [tRef, tDataUrl] of Object.entries(rec.embeddedTextures)) {
                        if (typeof tDataUrl === 'string' && tDataUrl.startsWith('data:')) {
                            const dec = Platform.dataUrlToBinary(tDataUrl);
                            if (dec?.bytes) texSources.set(tRef, {bytes: dec.bytes, name: `${String(tRef).split(':').pop().split('/').pop() || 'texture'}.png`});
                        }
                    }
                }
                if (lm?.dependencies?.textures) {
                    for (const t of lm.dependencies.textures) {
                        if (!texSources.has(t.ref) && t.resolvedPath && Platform.fileExists(t.resolvedPath)) {
                            const tBytes = Platform.readBinaryFile(t.resolvedPath);
                            if (tBytes) texSources.set(t.ref, {bytes: tBytes, name: Platform.basename(t.resolvedPath)});
                        }
                    }
                }
                for (const [tRef, tObj] of texSources.entries()) {
                    const tHash = Platform.sha256(tObj.bytes);
                    const tPath = reserveUniqueEntry('particlecue_assets/textures', tHash, tObj.name || 'texture.png');
                    archive.file(tPath, tObj.bytes);
                    extraTextureRelativePaths[tRef] = tPath;
                }

                // 3. Archive all .lfmesh binary meshes
                const meshSources = new Map();
                if (rec.embeddedMeshes) {
                    for (const [mRef, mB64] of Object.entries(rec.embeddedMeshes)) {
                        if (typeof mB64 === 'string' && mB64.length) {
                            const mBytes = Platform.base64ToUint8Array(mB64);
                            if (mBytes) meshSources.set(mRef, {bytes: mBytes, name: `${String(mRef).split(':').pop().split('/').pop() || 'mesh'}.lfmesh`});
                        }
                    }
                }
                if (lm?.dependencies?.meshes) {
                    for (const m of lm.dependencies.meshes) {
                        if (!meshSources.has(m.ref) && m.lfmeshPath && Platform.fileExists(m.lfmeshPath)) {
                            const mBytes = Platform.readBinaryFile(m.lfmeshPath);
                            if (mBytes) meshSources.set(m.ref, {bytes: mBytes, name: Platform.basename(m.lfmeshPath)});
                        }
                    }
                }
                for (const [mRef, mObj] of meshSources.entries()) {
                    const mHash = Platform.sha256(mObj.bytes);
                    const mPath = reserveUniqueEntry('particlecue_assets/meshes', mHash, mObj.name || 'mesh.lfmesh');
                    archive.file(mPath, mObj.bytes);
                    meshRelativePaths[mRef] = mPath;
                }
            } else if (rec.format === 'kbr_3d_particle') {
                if (rec.embeddedModels && typeof rec.embeddedModels === 'object') {
                    for (const [mRef, mVal] of Object.entries(rec.embeddedModels)) {
                        if (!mVal || typeof mVal !== 'object') continue;
                        const stem = Platform.sanitizeFilename(String(mRef).split(':').pop().split('/').pop() || 'model');
                        const entryInfo = {};
                        if (mVal.descriptor) {
                            const dText = typeof mVal.descriptor === 'string' ? mVal.descriptor : JSON.stringify(mVal.descriptor, null, 2);
                            const dPath = reserveUniqueEntry('particlecue_assets/models', Platform.sha256(dText), `${stem}.desc.json`);
                            archive.file(dPath, dText);
                            entryInfo.descriptorPath = dPath;
                        }
                        if (mVal.geometryJson) {
                            const gText = typeof mVal.geometryJson === 'string' ? mVal.geometryJson : JSON.stringify(mVal.geometryJson, null, 2);
                            const gPath = reserveUniqueEntry('particlecue_assets/models', Platform.sha256(gText), `${stem}.geo.json`);
                            archive.file(gPath, gText);
                            entryInfo.geometryPath = gPath;
                        }
                        if (entryInfo.descriptorPath || entryInfo.geometryPath) {
                            modelRelativePaths[mRef] = entryInfo;
                        }
                    }
                }
                if (rec.embeddedTextures && typeof rec.embeddedTextures === 'object') {
                    for (const [tRef, tDataUrl] of Object.entries(rec.embeddedTextures)) {
                        if (typeof tDataUrl === 'string' && tDataUrl.startsWith('data:')) {
                            const dec = Platform.dataUrlToBinary(tDataUrl);
                            if (dec?.bytes) {
                                const tPath = reserveUniqueEntry('particlecue_assets/textures', Platform.sha256(dec.bytes), `${Platform.sanitizeFilename(String(tRef).split(':').pop().split('/').pop() || 'texture')}.png`);
                                archive.file(tPath, dec.bytes);
                                extraTextureRelativePaths[tRef] = tPath;
                            }
                        }
                    }
                }
            }

            assetsMeta[assetId] = {
                id: assetId,
                format: rec.format,
                fileName: rec.fileName,
                identifier: rec.identifier,
                hash: particleHash,
                textureRef: rec.textureRef,
                isBuiltinTexture: rec.isBuiltinTexture,
                relativePath: particleEntryPath,
                textureRelativePath: texEntryPath || undefined,
                textureHash: texHash || undefined,
                textureDimensions: texDims || undefined,
                shaderRelativePaths: Object.keys(shaderRelativePaths).length ? shaderRelativePaths : undefined,
                extraTextureRelativePaths: Object.keys(extraTextureRelativePaths).length ? extraTextureRelativePaths : undefined,
                meshRelativePaths: Object.keys(meshRelativePaths).length ? meshRelativePaths : undefined,
                modelRelativePaths: Object.keys(modelRelativePaths).length ? modelRelativePaths : undefined
            };
            manifestAssets.push(assetsMeta[assetId]);
        }

        // Rewrite ONLY the snapshot .bbmodel's animation particle data_point.file to clean archive-relative paths
        if (Array.isArray(snapshot.animations)) {
            for (const anim of snapshot.animations) {
                const kfs = anim?.animators?.effects?.keyframes;
                if (!Array.isArray(kfs)) continue;
                for (const kf of kfs) {
                    if (kf.channel !== 'particle' || !Array.isArray(kf.data_points)) continue;
                    kf.data_points.forEach((dp, dpIdx) => {
                        const bKey = KeyframeStore.makeBindingKey(anim.uuid, kf.uuid, dpIdx);
                        const assetId = bindings[bKey];
                        const relEntry = assetId && assetArchivePathMap.get(assetId);
                        if (relEntry) {
                            dp.file = relEntry;
                        }
                    });
                }
            }
        }

        // Strip machine-specific absolute paths from snapshot textures/animations while preserving embedded bitmaps
        if (Array.isArray(snapshot.textures)) {
            for (const tex of snapshot.textures) {
                delete tex.path;
                delete tex.relative_path;
            }
        }
        if (Array.isArray(snapshot.animations)) {
            for (const anim of snapshot.animations) {
                delete anim.path;
            }
        }

        const bindingMetaOut = {};
        for (const item of dataPoints) {
            const bm = state.bindingMeta?.get(item.bindingKey);
            if (bm && (bm.participantRole || bm.locatorUuid)) {
                bindingMetaOut[item.bindingKey] = {
                    participantRole: bm.participantRole || 'primary',
                    locatorUuid: bm.locatorUuid || ''
                };
            }
        }

        snapshot.particlecue_studio = {
            schemaVersion: KeyframeStore.SCHEMA_VERSION,
            mode: 'portable_zip',
            assets: assetsMeta,
            bindings,
            bindingMeta: Object.keys(bindingMetaOut).length ? bindingMetaOut : undefined
        };

        const projectFileName = `${Platform.sanitizeFilename(p.name || 'project')}.bbmodel`;
        usedArchivePaths.add(projectFileName.toLowerCase());
        archive.file(projectFileName, JSON.stringify(snapshot, null, '\t'));

        const manifest = {
            schemaVersion: KeyframeStore.SCHEMA_VERSION,
            generator: 'particlecue_studio',
            bbmodel: projectFileName,
            projectName: p.name || 'project',
            assets: manifestAssets
        };
        archive.file(MANIFEST_NAME, JSON.stringify(manifest, null, '\t'));

        const zipBuffer = await archive.generateAsync({
            type: 'uint8array',
            compression: 'DEFLATE',
            compressionOptions: {level: 6}
        });

        Platform.writeBinaryFile(zipOutputPath, zipBuffer, Platform.dirname(zipOutputPath));
        return {
            zipPath: zipOutputPath,
            bbmodelEntry: projectFileName,
            assetCount: manifestAssets.length,
            manifest
        };
    }

    async function validateZipArchive(zipBytes) {
        if (typeof JSZip === 'undefined') {
            return {ok: false, reason: 'JSZip is unavailable in this host'};
        }
        let zip;
        try {
            zip = await JSZip.loadAsync(zipBytes);
        } catch (err) {
            return {ok: false, reason: `Corrupt or unreadable ZIP: ${err.message || err}`};
        }

        const seenLower = new Map();
        const fileEntries = new Map();
        const bbmodelCandidates = [];

        for (const [rawName, entry] of Object.entries(zip.files)) {
            const check = Platform.validateArchiveEntryPath(rawName);
            if (!check.ok) {
                return {ok: false, reason: check.reason};
            }
            const lower = check.normalized.toLowerCase();
            if (!entry.dir) {
                if (seenLower.has(lower)) {
                    return {ok: false, reason: `Case-insensitive entry path collision: "${seenLower.get(lower)}" vs "${rawName}"`};
                }
                seenLower.set(lower, rawName);
                fileEntries.set(check.normalized, entry);
                if (lower.endsWith('.bbmodel')) {
                    bbmodelCandidates.push(check.normalized);
                }
            }
        }

        let manifest = null;
        if (fileEntries.has(MANIFEST_NAME)) {
            try {
                const manifestText = await fileEntries.get(MANIFEST_NAME).async('string');
                manifest = JSON.parse(manifestText);
            } catch (err) {
                return {ok: false, reason: `Invalid ${MANIFEST_NAME}: ${err.message || err}`};
            }
        }

        let bbmodelEntryName = '';
        if (manifest && typeof manifest.bbmodel === 'string') {
            const check = Platform.validateArchiveEntryPath(manifest.bbmodel);
            if (!check.ok || !fileEntries.has(check.normalized)) {
                return {ok: false, reason: `Manifest bbmodel entry missing or unsafe: ${manifest.bbmodel}`};
            }
            bbmodelEntryName = check.normalized;
        } else if (bbmodelCandidates.length === 1) {
            bbmodelEntryName = bbmodelCandidates[0];
        } else if (bbmodelCandidates.length === 0) {
            return {ok: false, reason: 'No .bbmodel project file found inside ZIP archive'};
        } else {
            return {ok: false, reason: `Multiple .bbmodel files found without manifest: ${bbmodelCandidates.join(', ')}`};
        }

        let modelJson;
        try {
            const modelText = await fileEntries.get(bbmodelEntryName).async('string');
            modelJson = JSON.parse(modelText);
        } catch (err) {
            return {ok: false, reason: `Failed to parse ${bbmodelEntryName}: ${err.message || err}`};
        }

        if (!modelJson || typeof modelJson !== 'object' || !modelJson.meta) {
            return {ok: false, reason: `Invalid Blockbench model structure in ${bbmodelEntryName}`};
        }

        const bbmodelDir = bbmodelEntryName.includes('/')
            ? bbmodelEntryName.slice(0, bbmodelEntryName.lastIndexOf('/'))
            : '';

        const resolveZipRel = (rel) => {
            if (!rel || typeof rel !== 'string') return '';
            const norm = Platform.toPosixPath(rel).replace(/^\.\//, '');
            const combined = bbmodelDir ? `${bbmodelDir}/${norm}` : norm;
            const check = Platform.validateArchiveEntryPath(combined);
            return check.ok ? check.normalized : '';
        };

        // Validate every declared asset dependency exists inside the ZIP
        const missingDeps = [];
        const pcMeta = modelJson.particlecue_studio;
        if (pcMeta && pcMeta.assets && typeof pcMeta.assets === 'object') {
            for (const [assetId, asset] of Object.entries(pcMeta.assets)) {
                if (asset.relativePath) {
                    const target = resolveZipRel(asset.relativePath);
                    if (!target || !fileEntries.has(target)) {
                        missingDeps.push(`Particle (${assetId}): ${asset.relativePath}`);
                    }
                }
                if (asset.textureRelativePath) {
                    const targetTex = resolveZipRel(asset.textureRelativePath);
                    if (!targetTex || !fileEntries.has(targetTex)) {
                        missingDeps.push(`Texture (${assetId}): ${asset.textureRelativePath}`);
                    }
                }
                if (asset.shaderRelativePaths && typeof asset.shaderRelativePaths === 'object') {
                    for (const [sRef, sRel] of Object.entries(asset.shaderRelativePaths)) {
                        const targetSh = resolveZipRel(sRel);
                        if (!targetSh || !fileEntries.has(targetSh)) {
                            missingDeps.push(`Shader (${assetId}/${sRef}): ${sRel}`);
                        }
                    }
                }
                if (asset.extraTextureRelativePaths && typeof asset.extraTextureRelativePaths === 'object') {
                    for (const [tRef, tRel] of Object.entries(asset.extraTextureRelativePaths)) {
                        const targetExTex = resolveZipRel(tRel);
                        if (!targetExTex || !fileEntries.has(targetExTex)) {
                            missingDeps.push(`Extra Texture (${assetId}/${tRef}): ${tRel}`);
                        }
                    }
                }
                if (asset.meshRelativePaths && typeof asset.meshRelativePaths === 'object') {
                    for (const [mRef, mRel] of Object.entries(asset.meshRelativePaths)) {
                        const targetMesh = resolveZipRel(mRel);
                        if (!targetMesh || !fileEntries.has(targetMesh)) {
                            missingDeps.push(`Mesh (${assetId}/${mRef}): ${mRel}`);
                        }
                    }
                }
                if (asset.modelRelativePaths && typeof asset.modelRelativePaths === 'object') {
                    for (const [mRef, mPaths] of Object.entries(asset.modelRelativePaths)) {
                        if (mPaths?.descriptorPath) {
                            const td = resolveZipRel(mPaths.descriptorPath);
                            if (!td || !fileEntries.has(td)) {
                                missingDeps.push(`Model Descriptor (${assetId}/${mRef}): ${mPaths.descriptorPath}`);
                            }
                        }
                        if (mPaths?.geometryPath) {
                            const tg = resolveZipRel(mPaths.geometryPath);
                            if (!tg || !fileEntries.has(tg)) {
                                missingDeps.push(`Model Geometry (${assetId}/${mRef}): ${mPaths.geometryPath}`);
                            }
                        }
                    }
                }
            }
        }
        // Also check raw particle keyframe file references for plain ZIPs created outside ParticleCue
        if (Array.isArray(modelJson.animations)) {
            for (const anim of modelJson.animations) {
                const kfs = anim?.animators?.effects?.keyframes;
                if (!Array.isArray(kfs)) continue;
                for (const kf of kfs) {
                    if (kf.channel !== 'particle' || !Array.isArray(kf.data_points)) continue;
                    for (const dp of kf.data_points) {
                        if (dp.file && !Platform.isAbsolutePath(dp.file) && !Platform.isVirtualPath(dp.file)) {
                            const target = resolveZipRel(dp.file);
                            if (!target || !fileEntries.has(target)) {
                                missingDeps.push(`Keyframe particle file: ${dp.file}`);
                            }
                        }
                    }
                }
            }
        }

        if (missingDeps.length > 0) {
            return {ok: false, reason: `Missing archive dependencies:\n${missingDeps.join('\n')}`};
        }

        return {
            ok: true,
            zip,
            fileEntries,
            manifest,
            bbmodelEntryName,
            bbmodelDir,
            modelJson,
            resolveZipRel
        };
    }

    async function importPortableZip(zipPath, options = {}) {
        const bytes = options.zipBytes || Platform.readBinaryFile(zipPath, Platform.dirname(zipPath));
        if (!bytes) {
            throw new Error(`Unable to read ZIP archive: ${zipPath}`);
        }

        const validation = await validateZipArchive(bytes);
        if (!validation.ok) {
            throw new Error(Locale.t('msg_zip_invalid', {reason: validation.reason}));
        }

        const {fileEntries, bbmodelEntryName, modelJson, resolveZipRel} = validation;

        // Hydrate particle definitions and textures directly from the validated ZIP entries
        const hydratedAssets = {};
        const bindings = Object.assign({}, modelJson.particlecue_studio?.bindings || {});

        // 1. Hydrate declared particlecue_studio assets
        if (modelJson.particlecue_studio?.assets) {
            for (const [assetId, info] of Object.entries(modelJson.particlecue_studio.assets)) {
                const pEntryName = info.relativePath ? resolveZipRel(info.relativePath) : '';
                const pEntry = pEntryName ? fileEntries.get(pEntryName) : null;
                let rawText = info.rawText || '';
                if (pEntry) {
                    if (info.format === 'photon_fx' || pEntryName.toLowerCase().endsWith('.fx')) {
                        const fxBytes = await pEntry.async('uint8array');
                        rawText = PhotonFxAdapter.encodeBinaryString(fxBytes);
                    } else {
                        rawText = await pEntry.async('string');
                    }
                }
                const meta = rawText ? KeyframeStore.inspectAnyAsset(rawText, pEntryName) : null;

                let textureDataUrl = info.textureDataUrl || '';
                let textureHash = info.textureHash || '';
                let textureDims = info.textureDimensions || null;

                if (!textureDataUrl && info.textureRelativePath) {
                    const tEntryName = resolveZipRel(info.textureRelativePath);
                    const tEntry = tEntryName ? fileEntries.get(tEntryName) : null;
                    if (tEntry) {
                        const tBytes = await tEntry.async('uint8array');
                        textureHash = Platform.sha256(tBytes);
                        textureDims = Platform.readPngDimensions(tBytes);
                        textureDataUrl = Platform.binaryToDataUrl(tBytes, Platform.guessMimeType(tEntryName));
                    }
                }

                // Fallback texture search inside ZIP if not explicitly declared
                if (!textureDataUrl && meta && meta.textureRef && !meta.isBuiltinTexture) {
                    const ref = SnowstormParser.parseTextureReference(meta.textureRef);
                    const wanted = `${ref.stem}.png`.toLowerCase();
                    for (const [entryPath, entry] of fileEntries.entries()) {
                        if (Platform.basename(entryPath).toLowerCase() === wanted) {
                            const tBytes = await entry.async('uint8array');
                            textureHash = Platform.sha256(tBytes);
                            textureDims = Platform.readPngDimensions(tBytes);
                            textureDataUrl = Platform.binaryToDataUrl(tBytes, Platform.guessMimeType(entryPath));
                            break;
                        }
                    }
                }

                const embeddedShaders = Object.assign({}, info.embeddedShaders || {});
                if (info.shaderRelativePaths && typeof info.shaderRelativePaths === 'object') {
                    for (const [sRef, sRel] of Object.entries(info.shaderRelativePaths)) {
                        const sEntryName = resolveZipRel(sRel);
                        const sEntry = sEntryName ? fileEntries.get(sEntryName) : null;
                        if (sEntry) {
                            embeddedShaders[sRef] = await sEntry.async('string');
                        }
                    }
                }

                const embeddedTextures = Object.assign({}, info.embeddedTextures || {});
                if (info.extraTextureRelativePaths && typeof info.extraTextureRelativePaths === 'object') {
                    for (const [tRef, tRel] of Object.entries(info.extraTextureRelativePaths)) {
                        const exEntryName = resolveZipRel(tRel);
                        const exEntry = exEntryName ? fileEntries.get(exEntryName) : null;
                        if (exEntry) {
                            const exBytes = await exEntry.async('uint8array');
                            embeddedTextures[tRef] = Platform.binaryToDataUrl(exBytes, Platform.guessMimeType(exEntryName));
                        }
                    }
                }

                const embeddedMeshes = Object.assign({}, info.embeddedMeshes || {});
                if (info.meshRelativePaths && typeof info.meshRelativePaths === 'object') {
                    for (const [mRef, mRel] of Object.entries(info.meshRelativePaths)) {
                        const mEntryName = resolveZipRel(mRel);
                        const mEntry = mEntryName ? fileEntries.get(mEntryName) : null;
                        if (mEntry) {
                            const mBytes = await mEntry.async('uint8array');
                            embeddedMeshes[mRef] = Platform.bytesToBase64(mBytes);
                        }
                    }
                }

                const embeddedModels = Object.assign({}, info.embeddedModels || {});
                if (info.modelRelativePaths && typeof info.modelRelativePaths === 'object') {
                    for (const [mRef, mPaths] of Object.entries(info.modelRelativePaths)) {
                        const itemModel = Object.assign({}, embeddedModels[mRef] || {});
                        if (mPaths?.descriptorPath) {
                            const dName = resolveZipRel(mPaths.descriptorPath);
                            const dEntry = dName ? fileEntries.get(dName) : null;
                            if (dEntry) {
                                try { itemModel.descriptor = JSON.parse(await dEntry.async('string')); } catch (_e) {}
                            }
                        }
                        if (mPaths?.geometryPath) {
                            const gName = resolveZipRel(mPaths.geometryPath);
                            const gEntry = gName ? fileEntries.get(gName) : null;
                            if (gEntry) {
                                try { itemModel.geometryJson = JSON.parse(await gEntry.async('string')); } catch (_e) {}
                            }
                        }
                        if (itemModel.descriptor || itemModel.geometryJson) {
                            embeddedModels[mRef] = itemModel;
                        }
                    }
                }

                const hash = rawText ? Platform.sha256(rawText) : (info.hash || '');
                hydratedAssets[assetId] = {
                    ...info,
                    id: assetId,
                    rawText,
                    hash,
                    identifier: meta?.identifier || info.identifier || '',
                    textureRef: meta?.textureRef || info.textureRef || '',
                    isBuiltinTexture: meta ? meta.isBuiltinTexture : Boolean(info.isBuiltinTexture),
                    textureDataUrl,
                    textureHash,
                    textureDimensions: textureDims,
                    embeddedShaders,
                    embeddedTextures,
                    embeddedMeshes,
                    embeddedModels,
                    virtualPath: KeyframeStore.makeVirtualPath(assetId, info.fileName || Platform.basename(pEntryName))
                };
            }
        }

        // 2. Also handle plain ZIPs without particlecue_studio metadata
        if (Array.isArray(modelJson.animations)) {
            for (const anim of modelJson.animations) {
                const kfs = anim?.animators?.effects?.keyframes;
                if (!Array.isArray(kfs)) continue;
                for (const kf of kfs) {
                    if (kf.channel !== 'particle' || !Array.isArray(kf.data_points)) continue;
                    for (let dpIdx = 0; dpIdx < kf.data_points.length; dpIdx++) {
                        const dp = kf.data_points[dpIdx];
                        const bKey = KeyframeStore.makeBindingKey(anim.uuid, kf.uuid, dpIdx);
                        if (bindings[bKey] && hydratedAssets[bindings[bKey]]) {
                            dp.file = hydratedAssets[bindings[bKey]].virtualPath;
                            continue;
                        }
                        if (dp.file && !Platform.isAbsolutePath(dp.file) && !Platform.isVirtualPath(dp.file)) {
                            const entryPath = resolveZipRel(dp.file);
                            const entry = entryPath ? fileEntries.get(entryPath) : null;
                            if (!entry) continue;
                            const rawText = await entry.async('string');
                            const meta = SnowstormParser.inspect(rawText, entryPath);
                            if (!meta) continue;
                            const hash = Platform.sha256(meta.rawText);
                            const fileName = Platform.basename(entryPath);
                            const assetId = KeyframeStore.makeAssetId(fileName, hash);
                            if (!hydratedAssets[assetId]) {
                                let textureDataUrl = '';
                                let textureHash = '';
                                let textureDims = null;
                                if (meta.textureRef && !meta.isBuiltinTexture) {
                                    const ref = SnowstormParser.parseTextureReference(meta.textureRef);
                                    const wanted = `${ref.stem}.png`.toLowerCase();
                                    for (const [ePath, eObj] of fileEntries.entries()) {
                                        if (Platform.basename(ePath).toLowerCase() === wanted) {
                                            const tBytes = await eObj.async('uint8array');
                                            textureHash = Platform.sha256(tBytes);
                                            textureDims = Platform.readPngDimensions(tBytes);
                                            textureDataUrl = Platform.binaryToDataUrl(tBytes, Platform.guessMimeType(ePath));
                                            break;
                                        }
                                    }
                                }
                                hydratedAssets[assetId] = {
                                    id: assetId,
                                    format: meta.format,
                                    fileName,
                                    relativePath: dp.file,
                                    rawText: meta.rawText,
                                    hash,
                                    identifier: meta.identifier,
                                    textureRef: meta.textureRef,
                                    isBuiltinTexture: meta.isBuiltinTexture,
                                    textureDataUrl,
                                    textureHash,
                                    textureDimensions: textureDims,
                                    virtualPath: KeyframeStore.makeVirtualPath(assetId, fileName)
                                };
                            }
                            bindings[bKey] = assetId;
                            dp.file = hydratedAssets[assetId].virtualPath;
                        }
                    }
                }
            }
        }

        // Attach hydrated embedded payload to the clone passed into Codecs.project.load
        const loadModel = Object.assign({}, modelJson, {
            particlecue_studio: {
                schemaVersion: KeyframeStore.SCHEMA_VERSION,
                mode: 'embedded',
                assets: hydratedAssets,
                bindings,
                bindingMeta: modelJson.particlecue_studio?.bindingMeta || undefined
            }
        });

        // Open in a new project tab without touching existing open projects or writing over source files
        Codecs.project.load(loadModel, {
            path: bbmodelEntryName,
            name: Platform.basename(bbmodelEntryName),
            no_file: true
        });

        const openedProject = typeof Project !== 'undefined' ? Project : null;
        if (openedProject) {
            openedProject.saved = false;
            AssetResolver.scanProject(openedProject, {notify: false});
            if (typeof Animator !== 'undefined' && Animator.open && typeof Animator.preview === 'function') {
                Animator.preview();
            }
            if (typeof ParticleCuePanel !== 'undefined' && typeof ParticleCuePanel.refresh === 'function') {
                ParticleCuePanel.refresh();
            }
        }

        return {
            project: openedProject,
            bbmodelEntry: bbmodelEntryName,
            assetCount: Object.keys(hydratedAssets).length,
            bindingsCount: Object.keys(bindings).length
        };
    }

    return {
        MANIFEST_NAME,
        exportPortableZip,
        validateZipArchive,
        importPortableZip
    };
})();
