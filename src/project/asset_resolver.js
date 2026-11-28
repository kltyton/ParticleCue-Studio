const AssetResolver = (() => {
    function scanProject(project, options = {}) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        if (!p) {
            return {totalBindings: 0, resolvedCount: 0, embeddedCount: 0, missingCount: 0, items: [], missingItems: []};
        }

        const state = KeyframeStore.getState(p, true);
        if (p.save_path && !Platform.isVirtualPath(p.save_path)) {
            state.projectDir = Platform.dirname(p.save_path);
        }

        const dataPoints = KeyframeStore.collectParticleDataPoints(p);
        const items = [];
        const missingItems = [];
        let resolvedCount = 0;
        let embeddedCount = 0;

        for (const entry of dataPoints) {
            const dp = entry.dataPoint;
            const rawFile = typeof dp.file === 'string' ? dp.file.trim() : '';
            const boundAssetId = KeyframeStore.resolveAssetKeyForDataPoint(p, entry.keyframe, entry.dataPointIndex, dp);
            let record = boundAssetId ? state.assets.get(boundAssetId) : null;

            // 1. Embedded asset already hydrated in memory
            if (record && record.rawText && (state.mode === 'embedded' || Platform.isVirtualPath(rawFile) || (!record.resolvedPath && record.status === 'embedded'))) {
                KeyframeStore.syncPreviewForRecord(p, record, state.projectDir ? [state.projectDir] : []);
                KeyframeStore.bindDataPoint(p, entry.animationUuid, entry.keyframeUuid, entry.dataPointIndex, record.id);
                embeddedCount++;
                const texResolved = record.format === 'photon_fx'
                    ? true
                    : Boolean(
                        record.isBuiltinTexture
                        || record.textureDataUrl
                        || record.texturePath
                        || (record.embeddedTextures && Object.keys(record.embeddedTextures).length > 0)
                    );
                const embeddedModels = record?.embeddedModels || {};
                const embeddedTextures = record?.embeddedTextures || {};
                const embeddedMeshes = record?.embeddedMeshes || {};
                const embeddedShaders = record?.embeddedShaders || {};
                let embMissing = Array.isArray(record.missingDependencies) ? record.missingDependencies.slice() : [];
                if (record.format === 'lumenfx_json' && typeof LumenFxSchema !== 'undefined') {
                    const lmEmb = LumenFxSchema.inspect(record.rawText, record.resolvedPath || record.virtualPath || '', state.projectDir ? [state.projectDir] : []);
                    if (lmEmb?.dependencies?.missing) {
                        embMissing = lmEmb.dependencies.missing.filter(m => {
                            if (m.type === 'shader' && embeddedShaders[m.ref]) return false;
                            if (m.type === 'texture' && embeddedTextures[m.ref]) return false;
                            if (m.type === 'mesh' && embeddedMeshes[m.ref]) return false;
                            return true;
                        });
                    }
                    record.missingDependencies = embMissing;
                }
                items.push({
                    ...entry,
                    effect: dp.effect || '',
                    locator: dp.locator || '',
                    assetId: record.id,
                    format: record.format,
                    originKind: record.originKind || '',
                    status: 'embedded',
                    file: rawFile || record.virtualPath,
                    identifier: record.identifier,
                    textureRef: record.textureRef,
                    textureResolved: texResolved,
                    missingDependencies: embMissing
                });
                continue;
            }

            // 2. Resolve from disk: project-relative hint -> direct rawFile -> record.resolvedPath
            const candidatePaths = [];
            if (record?.relativePath && state.projectDir) {
                candidatePaths.push(Platform.resolvePath(state.projectDir, record.relativePath));
            }
            if (rawFile && !Platform.isVirtualPath(rawFile)) {
                if (!Platform.isAbsolutePath(rawFile) && state.projectDir) {
                    candidatePaths.push(Platform.resolvePath(state.projectDir, rawFile));
                }
                candidatePaths.push(Platform.normalizeFsPath(rawFile));
            }
            if (record?.resolvedPath && !Platform.isVirtualPath(record.resolvedPath)) {
                candidatePaths.push(Platform.normalizeFsPath(record.resolvedPath));
            }

            let foundPath = '';
            for (const cPath of candidatePaths) {
                if (cPath && Platform.fileExists(cPath)) {
                    foundPath = cPath;
                    break;
                }
            }

            if (foundPath) {
                const rawPayload = KeyframeStore.readFileForInspection(foundPath);
                const extraRoots = state.projectDir ? [state.projectDir] : [];
                const meta = rawPayload ? KeyframeStore.inspectAnyAsset(rawPayload, foundPath, extraRoots) : null;
                if (meta) {
                    let texPath = '';
                    let texHash = record?.textureHash || '';
                    let texDims = record?.textureDimensions || null;
                    const missingDependencies = [];
                    const embeddedModels = record?.embeddedModels || {};
                    const embeddedTextures = record?.embeddedTextures || {};
                    const embeddedMeshes = record?.embeddedMeshes || {};
                    const embeddedShaders = record?.embeddedShaders || {};

                    if (meta.format === 'bedrock_snowstorm') {
                        if (record?.textureRelativePath && state.projectDir) {
                            const relTex = Platform.resolvePath(state.projectDir, record.textureRelativePath);
                            if (Platform.fileExists(relTex)) texPath = relTex;
                        }
                        if (!texPath && record?.texturePath && Platform.fileExists(record.texturePath)) {
                            texPath = record.texturePath;
                        }
                        if (!texPath && meta.textureRef && !meta.isBuiltinTexture) {
                            texPath = SnowstormParser.resolveTextureOnDisk(meta.textureRef, foundPath, extraRoots) || '';
                        }
                        if (texPath) {
                            const bytes = Platform.readBinaryFile(texPath);
                            if (bytes) {
                                texHash = Platform.sha256(bytes);
                                texDims = Platform.readPngDimensions(bytes);
                            }
                        }
                        if (meta.textureRef && !meta.isBuiltinTexture && !texPath && !record?.textureDataUrl) {
                            missingDependencies.push({type: 'texture', ref: meta.textureRef});
                        }
                    } else if (meta.format === 'lumenfx_json') {
                        for (const t of (meta.dependencies?.textures || [])) {
                            if (t.resolvedPath && !texPath) texPath = t.resolvedPath;
                        }
                        for (const miss of (meta.dependencies?.missing || [])) {
                            if (miss.type === 'shader' && embeddedShaders[miss.ref]) continue;
                            if (miss.type === 'texture' && embeddedTextures[miss.ref]) continue;
                            if (miss.type === 'mesh' && embeddedMeshes[miss.ref]) continue;
                            missingDependencies.push(miss);
                        }
                    } else if (meta.format === 'kbr_3d_particle') {
                        texPath = meta.texturePath || '';
                        for (const d of (meta.descriptors || [])) {
                            if (d.descriptor && !embeddedModels[d.ref]) {
                                const geomText = d.geometryPath ? Platform.readTextFile(d.geometryPath) : '';
                                embeddedModels[d.ref] = {
                                    descriptor: d.descriptor.raw || d.descriptor,
                                    geometryJson: geomText ? KbrModelSchema.safeParseJson(geomText) : null
                                };
                            }
                            if (d.texturePath && !texPath) texPath = d.texturePath;
                        }
                        for (const miss of (meta.missingDependencies || [])) {
                            missingDependencies.push(miss);
                        }
                    }

                    record = KeyframeStore.upsertAsset(p, {
                        id: record?.id,
                        format: meta.format,
                        originKind: meta.originKind || '',
                        fileName: Platform.basename(foundPath),
                        originalPath: record?.originalPath || rawFile || foundPath,
                        relativePath: state.projectDir ? Platform.relativePath(state.projectDir, foundPath) : (record?.relativePath || ''),
                        resolvedPath: foundPath,
                        rawText: meta.rawText,
                        hash: Platform.sha256(meta.rawText),
                        identifier: meta.identifier,
                        textureRef: meta.textureRef || '',
                        isBuiltinTexture: Boolean(meta.isBuiltinTexture),
                        texturePath: texPath,
                        textureRelativePath: (texPath && state.projectDir) ? Platform.relativePath(state.projectDir, texPath) : (record?.textureRelativePath || ''),
                        textureDataUrl: record?.textureDataUrl || '',
                        textureHash: texHash,
                        textureDimensions: texDims,
                        embeddedModels,
                        embeddedTextures,
                        embeddedMeshes,
                        embeddedShaders,
                        status: 'resolved',
                        missingDependencies
                    });
                    KeyframeStore.bindDataPoint(p, entry.animationUuid, entry.keyframeUuid, entry.dataPointIndex, record.id);

                    if (rawFile && !Platform.isAbsolutePath(rawFile) && !Platform.isVirtualPath(rawFile)) {
                        dp.file = foundPath;
                    }

                    const texResolved = record.format === 'photon_fx'
                        ? true
                        : Boolean(record.isBuiltinTexture || record.textureDataUrl || record.texturePath || !missingDependencies.some(m => m.type === 'texture'));

                    resolvedCount++;
                    items.push({
                        ...entry,
                        effect: dp.effect || '',
                        locator: dp.locator || '',
                        assetId: record.id,
                        format: record.format,
                        originKind: record.originKind || '',
                        status: 'resolved',
                        file: foundPath,
                        identifier: record.identifier,
                        textureRef: record.textureRef,
                        textureResolved: texResolved,
                        missingDependencies
                    });
                    continue;
                }
            }

            // 3. Missing file (e.g., Q:\ drive path not present on receiver machine)
            if (rawFile || record) {
                const missingPath = rawFile || record?.originalPath || record?.relativePath || '';
                const missingItem = {
                    ...entry,
                    assetId: record?.id || '',
                    status: 'missing',
                    file: missingPath,
                    fileName: Platform.basename(missingPath) || record?.fileName || '',
                    expectedHash: record?.hash || '',
                    expectedIdentifier: record?.identifier || '',
                    effect: dp.effect || '',
                    locator: dp.locator || '',
                    missingDependencies: [{type: 'particle', ref: missingPath}]
                };
                missingItems.push(missingItem);
                items.push(missingItem);
            }
        }

        const report = {
            totalBindings: items.length,
            resolvedCount,
            embeddedCount,
            missingCount: missingItems.length,
            items,
            missingItems
        };
        state.lastDiagnostics = report;

        if (options.notify && typeof Blockbench !== 'undefined' && typeof Blockbench.showQuickMessage === 'function') {
            if (missingItems.length > 0) {
                Blockbench.showQuickMessage(Locale.t('msg_missing_toast', {count: missingItems.length}), 5000);
            } else if (embeddedCount > 0 && state.mode === 'embedded') {
                Blockbench.showQuickMessage(Locale.t('msg_embedded_restored', {count: embeddedCount}), 3500);
            }
        }
        return report;
    }

    function countCommonSuffixSegments(pathA, pathB) {
        const segA = Platform.toPosixPath(pathA || '').toLowerCase().split('/').filter(Boolean);
        const segB = Platform.toPosixPath(pathB || '').toLowerCase().split('/').filter(Boolean);
        let matches = 0;
        let i = segA.length - 1;
        let j = segB.length - 1;
        while (i >= 0 && j >= 0 && segA[i] === segB[j]) {
            matches++;
            i--;
            j--;
        }
        return matches;
    }

    function planRelinkFromRoot(project, rootDir) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        const report = scanProject(p, {notify: false});
        const cleanRoot = Platform.normalizeFsPath(rootDir);

        // Scan once recursively for JSON / .fx particle files and image textures
        const allFiles = Platform.listFilesRecursive(cleanRoot, {
            extensions: ['.json', '.fx', '.png', '.jpg', '.jpeg', '.webp', '.tga']
        });
        const jsonFiles = allFiles.filter(f => f.lowerName.endsWith('.json') || f.lowerName.endsWith('.fx'));
        const imageFiles = allFiles.filter(f => !f.lowerName.endsWith('.json') && !f.lowerName.endsWith('.fx'));

        // Lazy cache for parsed particle candidate metadata + SHA-256 hash
        const candidateCache = new Map();
        const inspectCandidate = (fileEntry) => {
            if (candidateCache.has(fileEntry.fullPath)) return candidateCache.get(fileEntry.fullPath);
            const rawPayload = KeyframeStore.readFileForInspection(fileEntry.fullPath, cleanRoot);
            if (!rawPayload) {
                candidateCache.set(fileEntry.fullPath, null);
                return null;
            }
            const meta = KeyframeStore.inspectAnyAsset(rawPayload, fileEntry.fullPath, [cleanRoot]);
            if (!meta) {
                candidateCache.set(fileEntry.fullPath, null);
                return null;
            }
            const info = {
                fullPath: fileEntry.fullPath,
                relPath: fileEntry.relPath,
                name: fileEntry.name,
                lowerName: fileEntry.lowerName,
                format: meta.format,
                hash: Platform.sha256(meta.rawText),
                identifier: meta.identifier,
                textureRef: meta.textureRef || '',
                isBuiltinTexture: Boolean(meta.isBuiltinTexture),
                rawText: meta.rawText
            };
            candidateCache.set(fileEntry.fullPath, info);
            return info;
        };

        // Group missing bindings by distinct missing source key so same-named different paths remain independent!
        const groupsMap = new Map();
        for (const m of report.missingItems) {
            const groupKey = m.assetId ? `id:${m.assetId}` : `path:${Platform.pathKey(m.file)}::effect:${m.effect}`;
            if (!groupsMap.has(groupKey)) {
                groupsMap.set(groupKey, {
                    groupKey,
                    assetId: m.assetId,
                    originalFile: m.file,
                    fileName: m.fileName || Platform.basename(m.file),
                    expectedHash: m.expectedHash || '',
                    expectedIdentifier: m.expectedIdentifier || '',
                    effects: new Set(),
                    keyframes: []
                });
            }
            const g = groupsMap.get(groupKey);
            if (m.effect) g.effects.add(m.effect);
            g.keyframes.push({
                animationUuid: m.animationUuid,
                animationName: m.animationName,
                keyframeUuid: m.keyframeUuid,
                time: m.time,
                dataPointIndex: m.dataPointIndex,
                effect: m.effect,
                locator: m.locator
            });
        }

        const groups = [];
        for (const g of groupsMap.values()) {
            const targetLowerName = (g.fileName || '').toLowerCase();
            const scored = [];

            for (const f of jsonFiles) {
                const nameMatches = targetLowerName && f.lowerName === targetLowerName;
                // Only inspect files that match filename OR if we have an expected hash/identifier to match by content
                if (!nameMatches && !g.expectedHash && !g.expectedIdentifier) continue;

                const cand = inspectCandidate(f);
                if (!cand) continue;

                const hashExact = Boolean(g.expectedHash && cand.hash === g.expectedHash);
                const idExact = Boolean(g.expectedIdentifier && cand.identifier && cand.identifier === g.expectedIdentifier);
                const effectExact = Boolean(
                    cand.identifier &&
                    Array.from(g.effects).some(eff => eff === cand.identifier || cand.identifier.endsWith(`:${eff}`))
                );

                if (!nameMatches && !hashExact && !idExact && !effectExact) continue;

                const suffixDepth = countCommonSuffixSegments(g.originalFile, cand.fullPath);
                let score = 0;
                const reasons = [];
                if (hashExact) { score += 1000; reasons.push('exact_hash'); }
                if (suffixDepth >= 2) { score += 300 + suffixDepth * 25; reasons.push(`path_suffix(${suffixDepth})`); }
                if (idExact) { score += 250; reasons.push('identifier'); }
                if (effectExact) { score += 120; reasons.push('effect'); }
                if (nameMatches) { score += 100; reasons.push('filename'); }

                scored.push({
                    fullPath: cand.fullPath,
                    relPath: cand.relPath,
                    name: cand.name,
                    hash: cand.hash,
                    identifier: cand.identifier,
                    textureRef: cand.textureRef,
                    score,
                    reasons
                });
            }

            scored.sort((a, b) => b.score - a.score || a.relPath.localeCompare(b.relPath));

            let status = 'unmatched';
            let selectedPath = '';
            if (scored.length === 1) {
                status = 'matched';
                selectedPath = scored[0].fullPath;
            } else if (scored.length > 1) {
                const top = scored[0];
                const second = scored[1];
                // Unambiguous ONLY if top wins by exact content hash or unique directory path suffix
                const topHasStrongKey = top.reasons.includes('exact_hash')
                    || top.reasons.some(r => r.startsWith('path_suffix'));
                if (top.score > second.score && topHasStrongKey) {
                    status = 'matched';
                    selectedPath = top.fullPath;
                } else {
                    // Ambiguous: artist MUST explicitly choose
                    status = 'ambiguous';
                    selectedPath = '';
                }
            }

            groups.push({
                groupKey: g.groupKey,
                assetId: g.assetId,
                originalFile: g.originalFile,
                fileName: g.fileName,
                expectedHash: g.expectedHash,
                expectedIdentifier: g.expectedIdentifier,
                effects: Array.from(g.effects),
                keyframes: g.keyframes,
                candidates: scored,
                status,
                selectedPath
            });
        }

        return {
            rootDir: cleanRoot,
            scannedJsonCount: jsonFiles.length,
            scannedImageCount: imageFiles.length,
            groups,
            imageFiles
        };
    }

    function applyRelinkPlan(project, plan, userChoices = {}) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        if (!p || !plan || !Array.isArray(plan.groups)) {
            return {relinkedBindings: 0, skippedGroups: 0, unresolvedAmbiguous: []};
        }

        const unresolvedAmbiguous = [];
        const resolvedSelections = new Map();

        for (const group of plan.groups) {
            const hasExplicitChoice = Object.prototype.hasOwnProperty.call(userChoices, group.groupKey);
            const chosen = hasExplicitChoice ? userChoices[group.groupKey] : group.selectedPath;
            if (chosen === '__skip__') {
                continue;
            }
            if (!chosen) {
                if (group.status === 'ambiguous') {
                    unresolvedAmbiguous.push(group);
                }
                continue;
            }
            resolvedSelections.set(group.groupKey, chosen);
        }

        if (unresolvedAmbiguous.length > 0) {
            return {relinkedBindings: 0, skippedGroups: 0, unresolvedAmbiguous};
        }

        const dataPoints = KeyframeStore.collectParticleDataPoints(p);
        const affectedKeyframes = [];
        const updates = [];

        for (const group of plan.groups) {
            const targetPath = resolvedSelections.get(group.groupKey);
            if (!targetPath) continue;
            for (const kfRef of group.keyframes) {
                const match = dataPoints.find(d =>
                    d.animationUuid === kfRef.animationUuid &&
                    d.keyframeUuid === kfRef.keyframeUuid &&
                    d.dataPointIndex === kfRef.dataPointIndex
                );
                if (match) {
                    if (!affectedKeyframes.includes(match.keyframe)) {
                        affectedKeyframes.push(match.keyframe);
                    }
                    updates.push({group, match, targetPath});
                }
            }
        }

        if (!updates.length) {
            return {relinkedBindings: 0, skippedGroups: plan.groups.length, unresolvedAmbiguous: []};
        }

        const state = KeyframeStore.getState(p, true);
        if (typeof Undo !== 'undefined' && typeof Undo.initEdit === 'function') {
            Undo.initEdit({keyframes: affectedKeyframes});
        }

        const extraRoots = [plan.rootDir];
        if (state.projectDir) extraRoots.push(state.projectDir);

        for (const item of updates) {
            const {match, targetPath} = item;
            const rawPayload = KeyframeStore.readFileForInspection(targetPath, plan.rootDir);
            if (!rawPayload) continue;
            const meta = KeyframeStore.inspectAnyAsset(rawPayload, targetPath, extraRoots);
            if (!meta) continue;

            // Preserve native effect, locator, script, time, order — update ONLY data_point.file!
            match.dataPoint.file = targetPath;

            let texPath = '';
            if (meta.format === 'bedrock_snowstorm' && meta.textureRef && !meta.isBuiltinTexture) {
                texPath = SnowstormParser.resolveTextureOnDisk(meta.textureRef, targetPath, extraRoots) || '';
                if (!texPath && Array.isArray(plan.imageFiles)) {
                    const ref = SnowstormParser.parseTextureReference(meta.textureRef);
                    const targetTexName = `${ref.stem}.png`.toLowerCase();
                    const texMatches = plan.imageFiles.filter(img => img.lowerName === targetTexName);
                    if (texMatches.length === 1) {
                        texPath = texMatches[0].fullPath;
                    } else if (texMatches.length > 1) {
                        const pDir = Platform.toPosixPath(Platform.dirname(targetPath)).toLowerCase();
                        texMatches.sort((a, b) => {
                            const commonA = commonPrefixLength(pDir, Platform.toPosixPath(a.fullPath).toLowerCase());
                            const commonB = commonPrefixLength(pDir, Platform.toPosixPath(b.fullPath).toLowerCase());
                            return commonB - commonA;
                        });
                        texPath = texMatches[0].fullPath;
                    }
                }
            } else if (meta.format === 'kbr_3d_particle') {
                texPath = meta.texturePath || '';
            } else if (meta.format === 'lumenfx_json') {
                texPath = meta.dependencies?.textures?.find(t => t.resolvedPath)?.resolvedPath || '';
            }

            let texHash = '';
            let texDims = null;
            if (texPath) {
                const bytes = Platform.readBinaryFile(texPath, plan.rootDir);
                if (bytes) {
                    texHash = Platform.sha256(bytes);
                    texDims = Platform.readPngDimensions(bytes);
                }
            }

            const missingDependencies = [];
            if (meta.format === 'bedrock_snowstorm' && meta.textureRef && !meta.isBuiltinTexture && !texPath) {
                missingDependencies.push({type: 'texture', ref: meta.textureRef});
            }

            const assetRecord = KeyframeStore.upsertAsset(p, {
                format: meta.format,
                originKind: meta.originKind || '',
                fileName: Platform.basename(targetPath),
                originalPath: targetPath,
                relativePath: state.projectDir ? Platform.relativePath(state.projectDir, targetPath) : '',
                resolvedPath: targetPath,
                rawText: meta.rawText,
                hash: Platform.sha256(meta.rawText),
                identifier: meta.identifier,
                textureRef: meta.textureRef || '',
                isBuiltinTexture: Boolean(meta.isBuiltinTexture),
                texturePath: texPath,
                textureRelativePath: (texPath && state.projectDir) ? Platform.relativePath(state.projectDir, texPath) : '',
                textureHash: texHash,
                textureDimensions: texDims,
                status: 'resolved',
                missingDependencies
            });
            KeyframeStore.bindDataPoint(p, match.animationUuid, match.keyframeUuid, match.dataPointIndex, assetRecord.id);

            if (meta.format === 'bedrock_snowstorm' && typeof Animator !== 'undefined' && typeof Animator.loadParticleEmitter === 'function') {
                try {
                    Animator.loadParticleEmitter(targetPath, rawPayload);
                } catch (_err) {}
            }
        }

        if (typeof Undo !== 'undefined' && typeof Undo.finishEdit === 'function') {
            Undo.finishEdit('ParticleCue: Batch relink particle assets');
        }

        const refreshed = scanProject(p, {notify: false});
        if (typeof Animator !== 'undefined' && Animator.open && typeof Animator.preview === 'function') {
            Animator.preview();
        }
        if (typeof ParticleCuePanel !== 'undefined' && typeof ParticleCuePanel.refresh === 'function') {
            ParticleCuePanel.refresh();
        }

        return {
            relinkedBindings: updates.length,
            skippedGroups: plan.groups.length - resolvedSelections.size,
            unresolvedAmbiguous: [],
            report: refreshed
        };
    }

    function commonPrefixLength(a, b) {
        const len = Math.min(a.length, b.length);
        let i = 0;
        while (i < len && a[i] === b[i]) i++;
        return i;
    }

    return {
        scanProject,
        planRelinkFromRoot,
        applyRelinkPlan
    };
})();
