const SelfContainedProject = (() => {
    function inspectExternalDependencies(project) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        const scan = AssetResolver.scanProject(p, {notify: false});
        const state = KeyframeStore.getState(p, true);

        const missing = [];
        const embeddedSummary = [];
        const seenAssets = new Set();

        for (const item of scan.items) {
            if (item.status === 'missing') {
                missing.push({
                    type: 'particle',
                    ref: item.file || item.effect,
                    animation: item.animationName,
                    time: item.time
                });
                continue;
            }
            const rec = state.assets.get(item.assetId);
            if (!rec || seenAssets.has(rec.id)) continue;
            seenAssets.add(rec.id);

            const hasParticleContent = Boolean(rec.rawText);
            if (!hasParticleContent) {
                missing.push({
                    type: 'particle',
                    ref: rec.originalPath || rec.fileName,
                    animation: item.animationName,
                    time: item.time
                });
                continue;
            }

            let texReady = Boolean(rec.isBuiltinTexture || rec.textureDataUrl);
            if (!texReady && rec.texturePath && Platform.fileExists(rec.texturePath)) {
                texReady = true;
            }
            if (!texReady && rec.textureRef) {
                missing.push({
                    type: 'texture',
                    ref: rec.textureRef,
                    particle: rec.identifier || rec.fileName
                });
            }

            embeddedSummary.push({
                id: rec.id,
                fileName: rec.fileName,
                identifier: rec.identifier,
                hash: rec.hash,
                hasTexture: Boolean(!rec.isBuiltinTexture && texReady),
                isBuiltinTexture: Boolean(rec.isBuiltinTexture)
            });
        }

        return {missing, embeddedSummary, scan};
    }

    function saveSelfContainedBbmodel(project, outputPath, options = {}) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        if (!p) throw new Error('No active Blockbench project');

        const check = inspectExternalDependencies(p);
        if (check.missing.length > 0 && !options.allowMissing) {
            const lines = check.missing.map(m =>
                m.type === 'particle'
                    ? `- Particle missing: ${m.ref} (${m.animation} @ ${m.time}s)`
                    : `- Texture missing: ${m.ref} (required by ${m.particle})`
            );
            throw new Error(Locale.t('dialog_embedded_missing_warn', {details: lines.join('\n')}));
        }

        const state = KeyframeStore.getState(p, true);

        // Materialize all resolved on-disk textures into base64 data URLs before serializing
        for (const rec of state.assets.values()) {
            if (!rec.textureDataUrl && rec.texturePath && Platform.fileExists(rec.texturePath)) {
                const bytes = Platform.readBinaryFile(rec.texturePath);
                if (bytes) {
                    rec.textureDataUrl = Platform.binaryToDataUrl(bytes, Platform.guessMimeType(rec.texturePath));
                    rec.textureHash = Platform.sha256(bytes);
                    rec.textureDimensions = Platform.readPngDimensions(bytes);
                }
            }
        }

        const prevMode = state.mode;
        // Compile a standard Blockbench .bbmodel with model textures embedded too (`bitmaps: true`)
        const model = Codecs.project.compile({raw: true, bitmaps: true, absolute_paths: false});
        const embeddedPayload = KeyframeStore.serializeProjectMetadata(p, {embed: true});

        if (embeddedPayload) {
            model.particlecue_studio = embeddedPayload;
            // Rewrite particle data_point.file to portable virtual references while preserving native effect/locator/script/time/order
            if (Array.isArray(model.animations)) {
                for (const anim of model.animations) {
                    delete anim.path;
                    const kfs = anim?.animators?.effects?.keyframes;
                    if (!Array.isArray(kfs)) continue;
                    for (const kf of kfs) {
                        if (kf.channel !== 'particle' || !Array.isArray(kf.data_points)) continue;
                        kf.data_points.forEach((dp, dpIdx) => {
                            const bKey = KeyframeStore.makeBindingKey(anim.uuid, kf.uuid, dpIdx);
                            const assetId = embeddedPayload.bindings[bKey];
                            const asset = assetId && embeddedPayload.assets[assetId];
                            if (asset && asset.virtualPath) {
                                dp.file = asset.virtualPath;
                            }
                        });
                    }
                }
            }
        }

        // Remove machine-specific paths from model textures (bitmaps are already embedded via data URLs)
        if (Array.isArray(model.textures)) {
            for (const tex of model.textures) {
                delete tex.path;
                delete tex.relative_path;
            }
        }

        const serialized = JSON.stringify(model, null, '\t');
        Platform.writeTextFile(outputPath, serialized, Platform.dirname(outputPath));

        if (options.switchActiveProjectToEmbedded) {
            state.mode = 'embedded';
            p.save_path = outputPath;
            p.name = Platform.basename(outputPath).replace(/\.bbmodel$/i, '');
            p.saved = true;
        } else {
            state.mode = prevMode;
        }

        return {
            outputPath,
            bytes: serialized.length,
            embeddedAssetCount: embeddedPayload ? Object.keys(embeddedPayload.assets).length : 0,
            bindingsCount: embeddedPayload ? Object.keys(embeddedPayload.bindings).length : 0
        };
    }

    function exportSingleEmbeddedAsset(project, assetId, targetPath) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        const asset = KeyframeStore.getAssetById(p, assetId);
        if (!asset || !asset.rawText) {
            throw new Error(`Particle asset not found or has no loaded content: ${assetId}`);
        }
        if (asset.format === 'photon_fx' && typeof PhotonFxAdapter !== 'undefined') {
            const bytes = PhotonFxAdapter.toUint8Array(asset.rawText);
            if (!bytes) throw new Error('Invalid Photon .fx binary payload');
            Platform.writeBinaryFile(targetPath, bytes, Platform.dirname(targetPath));
            return {jsonPath: targetPath, texturePath: ''};
        }
        Platform.writeTextFile(targetPath, asset.rawText, Platform.dirname(targetPath));
        let exportedTexturePath = '';
        if (asset.textureDataUrl) {
            const decoded = Platform.dataUrlToBinary(asset.textureDataUrl);
            if (decoded) {
                const ref = SnowstormParser.parseTextureReference(asset.textureRef);
                const texFileName = `${Platform.sanitizeFilename(ref.stem || 'texture')}.png`;
                exportedTexturePath = Platform.joinPath(Platform.dirname(targetPath), texFileName);
                Platform.writeBinaryFile(exportedTexturePath, decoded.bytes, Platform.dirname(targetPath));
            }
        }
        return {jsonPath: targetPath, texturePath: exportedTexturePath};
    }

    return {
        inspectExternalDependencies,
        saveSelfContainedBbmodel,
        exportSingleEmbeddedAsset
    };
})();
