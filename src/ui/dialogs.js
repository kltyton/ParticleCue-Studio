const ParticleCueDialogs = (() => {
    function escapeHtml(text) {
        return String(text ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function guard(fn) {
        return (...args) => {
            try {
                const out = fn(...args);
                if (out && typeof out.catch === 'function') {
                    out.catch(err => showError(err));
                }
                return out;
            } catch (err) {
                showError(err);
                return undefined;
            }
        };
    }

    function showError(err) {
        const msg = err instanceof Error ? err.message : String(err || 'Unknown error');
        console.error('[ParticleCue Studio]', err);
        if (typeof Blockbench !== 'undefined' && typeof Blockbench.showMessageBox === 'function') {
            Blockbench.showMessageBox({
                title: Locale.t('plugin_title'),
                message: msg,
                icon: 'error'
            });
        }
    }

    function ready() {
        return typeof Project !== 'undefined' && Boolean(Project);
    }

    function openNewEffectDialog() {
        if (!ready()) return;
        const project = Project;
        const locEntries = typeof AnimCueBridge !== 'undefined' ? AnimCueBridge.listParticipantLocators() : [];
        const locOptions = {none: '(None / Entity Origin)'};
        for (const loc of locEntries) {
            locOptions[loc.uuid] = `${loc.qualifiedName} (${loc.role})`;
        }

        const dialog = new Dialog({
            id: 'particlecue_new_effect_dialog',
            title: Locale.t('dialog_new_title'),
            form: {
                preset: {
                    label: 'Format / Preset',
                    type: 'select',
                    value: 'lumenfx_sprite',
                    options: {
                        snowstorm: 'Snowstorm / Bedrock Particle',
                        lumenfx_sprite: 'LumenFX JSON — Sprite Burst',
                        lumenfx_ribbon: 'LumenFX JSON — Ribbon Stream',
                        lumenfx_beam: 'LumenFX JSON — Energy Beam',
                        lumenfx_mesh: 'LumenFX JSON — 3D Mesh Crystal',
                        photon_fx: 'Photon .fx (GZIP NBT)',
                        kbr_geckolib: 'KBR 3D Particle — GeckoLib',
                        kbr_geometry: 'KBR 3D Particle — Vanilla Geometry',
                        kbr_poly_mesh: 'KBR 3D Particle — Poly Mesh',
                        kbr_hardcode: 'KBR 3D Particle — Hardcode (Placeholder)'
                    }
                },
                effect_id: {
                    label: 'Effect Identifier',
                    type: 'text',
                    value: 'particlecue:new_effect'
                },
                locator_uuid: {
                    label: 'Locator / Participant Target',
                    type: 'select',
                    value: 'none',
                    options: locOptions
                },
                pre_effect_script: {
                    label: 'Pre-Effect Script (Molang / LumenFX directives)',
                    type: 'text',
                    value: ''
                }
            },
            onConfirm(form) {
                const effId = String(form.effect_id || 'particlecue:new_effect').trim();
                const pickedLoc = locEntries.find(l => l.uuid === form.locator_uuid) || null;
                let rawText = '';
                let fileName = `${Platform.sanitizeFilename(effId.split(':').pop() || 'effect')}.json`;
                let embeddedModels = {};

                if (form.preset === 'snowstorm') {
                    rawText = SnowstormEditor.createPreset({identifier: effId});
                    fileName = `${Platform.sanitizeFilename(effId.split(':').pop() || 'effect')}.particle.json`;
                } else if (form.preset.startsWith('lumenfx_')) {
                    const map = {
                        lumenfx_sprite: 'sprite_burst',
                        lumenfx_ribbon: 'ribbon_stream',
                        lumenfx_beam: 'beam_arc',
                        lumenfx_mesh: 'mesh_crystal'
                    };
                    const presetObj = LumenFxSchema.createPreset(map[form.preset], effId);
                    rawText = JSON.stringify(presetObj, null, 2);
                } else if (form.preset === 'photon_fx') {
                    const nbt = PhotonFxAdapter.createPresetNbt({name: effId.split(':').pop() || 'photon_fx'});
                    const bytes = PhotonFxAdapter.writeNbt(nbt, true);
                    rawText = PhotonFxAdapter.encodeBinaryString(bytes);
                    fileName = `${Platform.sanitizeFilename(effId.split(':').pop() || 'effect')}.fx`;
                } else if (form.preset.startsWith('kbr_')) {
                    const variant = form.preset.replace(/^kbr_/, '');
                    const parts = effId.includes(':') ? effId.split(':') : ['particlecue', effId];
                    const bundle = KbrModelSchema.createPreset({
                        namespace: parts[0],
                        id: parts[1],
                        variant
                    });
                    rawText = JSON.stringify(bundle.particleDefinition, null, 2);
                    embeddedModels = {
                        [bundle.modelDescriptorId]: {
                            descriptor: bundle.modelDescriptor,
                            geometryJson: bundle.geometryJson
                        }
                    };
                }

                KeyframeStore.createAndBindEffect(project, {
                    rawText,
                    fileName,
                    effectName: effId,
                    locator: pickedLoc ? pickedLoc.name : '',
                    participantRole: pickedLoc ? pickedLoc.role : 'primary',
                    locatorUuid: pickedLoc ? pickedLoc.uuid : '',
                    script: String(form.pre_effect_script || '').trim(),
                    embeddedModels
                });
                Blockbench.showQuickMessage(`Created ${effId} (${form.preset})`, 3000);
            }
        });
        dialog.show();
        return dialog;
    }

    function openImportParticleFileDialog() {
        if (!ready()) return;
        const project = Project;
        Blockbench.import({
            resource_id: 'particlecue_import_effect',
            type: 'Particle Effect (.json, .fx)',
            extensions: ['json', 'fx'],
            readtype: 'buffer'
        }, files => {
            if (!files || !files[0]) return;
            const file = files[0];
            const isFx = (file.path || file.name || '').toLowerCase().endsWith('.fx');
            let rawText = '';
            if (isFx) {
                const bytes = file.content instanceof Uint8Array
                    ? file.content
                    : new Uint8Array(file.content);
                rawText = PhotonFxAdapter.encodeBinaryString(bytes);
            } else {
                rawText = typeof file.content === 'string'
                    ? file.content
                    : new TextDecoder('utf-8').decode(new Uint8Array(file.content));
            }
            const res = KeyframeStore.createAndBindEffect(project, {
                rawText,
                filePath: file.path || '',
                fileName: file.name || Platform.basename(file.path || 'effect.json')
            });
            Blockbench.showQuickMessage(`Imported ${res.record.identifier} [${res.record.format}]`, 3000);
        });
    }

    function openExportPalEmoteDialog() {
        if (!ready()) return;
        const anim = typeof Animation !== 'undefined' ? Animation.selected : null;
        if (!anim) {
            Blockbench.showMessageBox({
                title: Locale.t('plugin_title'),
                message: 'Please select an animation first.',
                icon: 'info'
            });
            return;
        }
        Blockbench.export({
            resource_id: 'particlecue_pal_emote',
            type: 'PAL Emote JSON',
            extensions: ['json'],
            name: `${Platform.sanitizeFilename(anim.name || 'emote')}.emote`,
            custom_writer: (_c, savePath) => {
                try {
                    const out = PalBridge.exportEmoteJsonWithParticles(anim, savePath);
                    Blockbench.showQuickMessage(`Exported PAL emote (${out.particleEventCount} particle events): ${savePath}`, 4000);
                } catch (err) {
                    showError(err);
                }
            }
        });
    }

    function openRelinkDialog(initialRootDir) {
        if (!ready()) return;
        const project = Project;
        const report = AssetResolver.scanProject(project, {notify: false});
        if (!report.missingItems.length) {
            Blockbench.showMessageBox({
                title: Locale.t('dialog_relink_title'),
                message: Locale.t('dialog_relink_none_missing'),
                icon: 'check_circle'
            });
            return;
        }

        let currentPlan = initialRootDir ? AssetResolver.planRelinkFromRoot(project, initialRootDir) : null;
        const choices = {};

        const renderBody = () => {
            const rootLabel = currentPlan?.rootDir
                ? `<div style="margin-bottom:8px;font-size:12px;opacity:0.85;">Root: <code>${escapeHtml(currentPlan.rootDir)}</code> (${currentPlan.scannedJsonCount} particle files / ${currentPlan.scannedImageCount} images)</div>`
                : '';

            let rowsHtml = '';
            if (currentPlan) {
                for (const g of currentPlan.groups) {
                    const kfSummary = g.keyframes
                        .map(k => `${k.animationName} @ ${k.time.toFixed(2)}s${k.locator ? ` [${k.locator}]` : ''}`)
                        .join('<br>');
                    let controlHtml = '';
                    if (g.candidates.length === 0) {
                        controlHtml = `<span style="color:#ff7b72;">${escapeHtml(Locale.t('dialog_relink_no_match'))}</span>`;
                    } else if (g.status === 'matched' && g.candidates.length === 1) {
                        const c = g.candidates[0];
                        controlHtml = `<span style="color:#7ee787;">${escapeHtml(Locale.t('dialog_relink_matched'))}:</span> <code>${escapeHtml(c.relPath)}</code>`;
                    } else {
                        const selected = choices[g.groupKey] !== undefined ? choices[g.groupKey] : (g.selectedPath || '');
                        const opts = [
                            `<option value="" ${selected === '' ? 'selected' : ''}>-- ${escapeHtml(Locale.t('dialog_relink_ambiguous'))} --</option>`,
                            ...g.candidates.map(c =>
                                `<option value="${escapeHtml(c.fullPath)}" ${selected === c.fullPath ? 'selected' : ''}>${escapeHtml(c.relPath)} [${c.hash.slice(0, 8)} · ${escapeHtml(c.reasons.join(','))}]</option>`
                            ),
                            `<option value="__skip__" ${selected === '__skip__' ? 'selected' : ''}>[Skip / Keep unchanged]</option>`
                        ].join('');
                        controlHtml = `<select class="pc-relink-select" data-group="${escapeHtml(g.groupKey)}" style="width:100%;max-width:340px;">${opts}</select>`;
                    }

                    rowsHtml += `<tr>
                        <td style="padding:6px;border-bottom:1px solid var(--color-border);vertical-align:top;">${escapeHtml(g.effects.join(', ') || '-')}</td>
                        <td style="padding:6px;border-bottom:1px solid var(--color-border);vertical-align:top;"><code>${escapeHtml(g.originalFile)}</code></td>
                        <td style="padding:6px;border-bottom:1px solid var(--color-border);vertical-align:top;font-size:12px;">${kfSummary}</td>
                        <td style="padding:6px;border-bottom:1px solid var(--color-border);vertical-align:top;">${controlHtml}</td>
                    </tr>`;
                }
            } else {
                for (const m of report.missingItems) {
                    rowsHtml += `<tr>
                        <td style="padding:6px;border-bottom:1px solid var(--color-border);">${escapeHtml(m.effect || '-')}</td>
                        <td style="padding:6px;border-bottom:1px solid var(--color-border);"><code>${escapeHtml(m.file)}</code></td>
                        <td style="padding:6px;border-bottom:1px solid var(--color-border);font-size:12px;">${escapeHtml(m.animationName)} @ ${m.time.toFixed(2)}s${m.locator ? ` [${escapeHtml(m.locator)}]` : ''}</td>
                        <td style="padding:6px;border-bottom:1px solid var(--color-border);opacity:0.75;">-</td>
                    </tr>`;
                }
            }

            return `
                <div style="margin-bottom:10px;display:flex;gap:8px;align-items:center;">
                    <button type="button" id="pc_pick_relink_root">${escapeHtml(Locale.t('dialog_relink_pick_root'))}</button>
                </div>
                ${rootLabel}
                <div style="max-height:360px;overflow:auto;border:1px solid var(--color-border);border-radius:4px;">
                    <table style="width:100%;border-collapse:collapse;font-size:13px;">
                        <thead>
                            <tr style="background:var(--color-back);text-align:left;">
                                <th style="padding:6px;">${escapeHtml(Locale.t('col_effect'))}</th>
                                <th style="padding:6px;">${escapeHtml(Locale.t('col_missing_file'))}</th>
                                <th style="padding:6px;">${escapeHtml(Locale.t('col_keyframes'))}</th>
                                <th style="padding:6px;">${escapeHtml(Locale.t('col_candidate'))}</th>
                            </tr>
                        </thead>
                        <tbody>${rowsHtml}</tbody>
                    </table>
                </div>
            `;
        };

        const dialog = new Dialog({
            id: 'particlecue_relink_dialog',
            title: Locale.t('dialog_relink_title'),
            width: 820,
            lines: ['<div id="pc_relink_container"></div>'],
            buttons: [Locale.t('dialog_relink_apply'), 'dialog.cancel'],
            onOpen() {
                const refreshDom = () => {
                    const container = document.getElementById('pc_relink_container');
                    if (!container) return;
                    container.innerHTML = renderBody();
                    const pickBtn = document.getElementById('pc_pick_relink_root');
                    if (pickBtn) {
                        pickBtn.onclick = () => {
                            const picked = Platform.pickDirectory({title: Locale.t('dialog_relink_pick_root')});
                            if (!picked) return;
                            try {
                                currentPlan = AssetResolver.planRelinkFromRoot(project, picked);
                                for (const k of Object.keys(choices)) delete choices[k];
                                refreshDom();
                            } catch (err) {
                                showError(err);
                            }
                        };
                    }
                    container.querySelectorAll('.pc-relink-select').forEach(sel => {
                        sel.onchange = () => {
                            const gKey = sel.getAttribute('data-group');
                            choices[gKey] = sel.value;
                        };
                    });
                };
                refreshDom();
            },
            onConfirm() {
                if (!currentPlan) return false;
                const result = AssetResolver.applyRelinkPlan(project, currentPlan, choices);
                if (result.unresolvedAmbiguous.length > 0) {
                    Blockbench.showQuickMessage(Locale.t('dialog_relink_need_choice'), 4000);
                    return false;
                }
                Blockbench.showQuickMessage(Locale.t('dialog_relink_applied', {count: result.relinkedBindings}), 3500);
                return true;
            }
        });
        dialog.show();
        return dialog;
    }

    function openExportZipDialog() {
        if (!ready()) return;
        const project = Project;
        const defaultName = `${Platform.sanitizeFilename(project.name || 'project')}_portable`;
        Blockbench.export({
            resource_id: 'particlecue_portable_zip',
            type: 'ParticleCue Portable ZIP',
            extensions: ['zip'],
            name: defaultName,
            savetype: 'zip',
            custom_writer: (_content, savePath) => {
                PortableZip.exportPortableZip(project, savePath)
                    .then(res => {
                        Blockbench.showQuickMessage(Locale.t('dialog_zip_export_ok', {path: res.zipPath}), 4000);
                    })
                    .catch(err => showError(err));
            }
        });
    }

    function openImportZipDialog() {
        Blockbench.import({
            resource_id: 'particlecue_portable_zip',
            type: 'ParticleCue Portable ZIP',
            extensions: ['zip'],
            readtype: 'buffer'
        }, files => {
            if (!files || !files[0]) return;
            const file = files[0];
            const zipBytes = file.content instanceof Uint8Array
                ? file.content
                : (file.content instanceof ArrayBuffer ? new Uint8Array(file.content) : null);
            PortableZip.importPortableZip(file.path || file.name, {zipBytes})
                .then(res => {
                    Blockbench.showQuickMessage(
                        Locale.t('dialog_zip_import_ok', {name: res.project?.name || res.bbmodelEntry}),
                        3500
                    );
                })
                .catch(err => showError(err));
        });
    }

    function openSaveSelfContainedDialog() {
        if (!ready()) return;
        const project = Project;
        const check = SelfContainedProject.inspectExternalDependencies(project);
        if (check.missing.length > 0) {
            const details = check.missing.map(m =>
                m.type === 'particle'
                    ? `- Particle: ${m.ref} (${m.animation} @ ${m.time}s)`
                    : `- Texture: ${m.ref} (for ${m.particle})`
            ).join('\n');
            Blockbench.showMessageBox({
                title: Locale.t('dialog_embedded_title'),
                message: Locale.t('dialog_embedded_missing_warn', {details}),
                icon: 'warning'
            });
            return;
        }

        const defaultName = `${Platform.sanitizeFilename(project.name || 'project')}_self_contained`;
        Blockbench.export({
            resource_id: 'particlecue_self_contained_bbmodel',
            type: 'Blockbench Self-Contained Model',
            extensions: ['bbmodel'],
            name: defaultName,
            custom_writer: (_content, savePath) => {
                try {
                    const res = SelfContainedProject.saveSelfContainedBbmodel(project, savePath, {
                        switchActiveProjectToEmbedded: false
                    });
                    Blockbench.showQuickMessage(Locale.t('dialog_embedded_ok', {path: res.outputPath}), 4000);
                } catch (err) {
                    showError(err);
                }
            }
        });
    }

    function openAssetInspectorDialog() {
        if (!ready()) return;
        const project = Project;
        AssetResolver.scanProject(project, {notify: false});
        const state = KeyframeStore.getState(project, true);
        const assets = Array.from(state.assets.values());

        if (!assets.length) {
            Blockbench.showMessageBox({
                title: Locale.t('dialog_inspect_title'),
                message: Locale.t('panel_no_particles'),
                icon: 'info'
            });
            return;
        }

        let selectedId = assets[0].id;

        const renderInspector = () => {
            const current = state.assets.get(selectedId) || assets[0];
            const optionsHtml = assets.map(a =>
                `<option value="${escapeHtml(a.id)}" ${a.id === current.id ? 'selected' : ''}>[${escapeHtml(a.format)}] ${escapeHtml(a.fileName)} (${escapeHtml(a.identifier || a.id)}) [${escapeHtml(a.status)}]</option>`
            ).join('');
            const texInfo = current.isBuiltinTexture
                ? `Built-in (${current.textureRef || 'none'})`
                : (current.textureDataUrl ? `Embedded (${current.textureRef || 'custom'})` : (current.texturePath ? `Linked: ${current.texturePath}` : `Missing: ${current.textureRef || 'none'}`));

            let editorContent = '';
            if (current.format === 'photon_fx') {
                const meta = PhotonFxAdapter.inspect(current.rawText, current.fileName);
                const summary = meta ? JSON.stringify(meta.objects, null, 2) : 'Unable to decode Photon .fx';
                editorContent = `
                    <div style="font-size:12px;margin-bottom:6px;color:#79c0ff;">Photon .fx Binary NBT (${meta?.objectCount || 0} object(s)) — Summary (edit primary emitter via quick controls or API):</div>
                    <textarea id="pc_inspect_json" readonly style="width:100%;height:300px;font-family:monospace;font-size:12px;box-sizing:border-box;">${escapeHtml(summary)}</textarea>
                `;
            } else {
                const extraHint = current.originKind ? ` · Origin: <code>${escapeHtml(current.originKind)}</code>` : '';
                editorContent = `
                    <div style="font-size:12px;margin-bottom:6px;opacity:0.85;">Format: <code>${escapeHtml(current.format)}</code>${extraHint}</div>
                    <textarea id="pc_inspect_json" style="width:100%;height:320px;font-family:monospace;font-size:12px;box-sizing:border-box;">${escapeHtml(current.rawText || '')}</textarea>
                `;
            }

            return `
                <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
                    <select id="pc_inspect_select" style="flex:1;">${optionsHtml}</select>
                    <button type="button" id="pc_inspect_export_btn">${escapeHtml(Locale.t('dialog_inspect_export_particle'))}</button>
                </div>
                <div style="font-size:12px;opacity:0.85;margin-bottom:8px;">
                    ID: <code>${escapeHtml(current.id)}</code> · SHA-256: <code>${escapeHtml((current.hash || '').slice(0, 16))}</code><br>
                    Texture: <code>${escapeHtml(texInfo)}</code>
                </div>
                ${editorContent}
            `;
        };

        const dialog = new Dialog({
            id: 'particlecue_inspector_dialog',
            title: Locale.t('dialog_inspect_title'),
            width: 780,
            lines: ['<div id="pc_inspect_container"></div>'],
            buttons: [Locale.t('dialog_inspect_save'), 'dialog.cancel'],
            onOpen() {
                const mount = () => {
                    const el = document.getElementById('pc_inspect_container');
                    if (!el) return;
                    el.innerHTML = renderInspector();
                    const sel = document.getElementById('pc_inspect_select');
                    if (sel) {
                        sel.onchange = () => {
                            selectedId = sel.value;
                            mount();
                        };
                    }
                    const expBtn = document.getElementById('pc_inspect_export_btn');
                    if (expBtn) {
                        expBtn.onclick = () => {
                            const cur = state.assets.get(selectedId);
                            if (!cur) return;
                            const isFx = cur.format === 'photon_fx';
                            Blockbench.export({
                                type: isFx ? 'Photon FX' : 'Particle JSON',
                                extensions: [isFx ? 'fx' : 'json'],
                                name: cur.fileName.replace(/\.(json|fx)$/i, ''),
                                custom_writer: (_c, outPath) => {
                                    try {
                                        SelfContainedProject.exportSingleEmbeddedAsset(project, cur.id, outPath);
                                        Blockbench.showQuickMessage(`Exported ${outPath}`, 3000);
                                    } catch (err) {
                                        showError(err);
                                    }
                                }
                            });
                        };
                    }
                };
                mount();
            },
            onConfirm() {
                const cur = state.assets.get(selectedId);
                if (!cur || cur.format === 'photon_fx') return true;
                const ta = document.getElementById('pc_inspect_json');
                if (!ta) return true;
                try {
                    KeyframeStore.updateAssetContent(project, selectedId, ta.value);
                    if (typeof ParticleCuePanel !== 'undefined') ParticleCuePanel.refresh();
                    return true;
                } catch (err) {
                    showError(err);
                    return false;
                }
            }
        });
        dialog.show();
        return dialog;
    }

    function openGlslSourceDialog(matKey, initialSrc, onSave) {
        const dialog = new Dialog({
            id: 'particlecue_glsl_source_dialog',
            title: `GLSL Fragment Shader — ${matKey}`,
            width: 720,
            lines: [
                `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                    <span class="pc-label">LumenFX / WebGL2 Fragment Shader (vUv, vColor, vWorldPos, uTex, uTime, uParams -> fragColor)</span>
                    <span id="pc_glsl_status" class="pc-chip">Checking...</span>
                </div>`,
                `<textarea id="pc_glsl_ta" class="pc-kg-code" style="height:360px;resize:vertical;">${escapeHtml(initialSrc || '')}</textarea>`,
                `<div id="pc_glsl_err" style="margin-top:6px;font-size:11px;color:#fca5a5;white-space:pre-wrap;"></div>`
            ],
            buttons: [Locale.t('dialog_inspect_save'), 'dialog.cancel'],
            onOpen() {
                const ta = document.getElementById('pc_glsl_ta');
                const badge = document.getElementById('pc_glsl_status');
                const errEl = document.getElementById('pc_glsl_err');
                const check = () => {
                    if (!ta || !badge) return;
                    const src = ta.value.trim();
                    if (!src) {
                        badge.className = 'pc-chip';
                        badge.textContent = 'Default';
                        if (errEl) errEl.textContent = '';
                        return;
                    }
                    const res = KilaMaterialCompiler.validateGlslInWebGL2(src);
                    badge.className = res.ok ? 'pc-chip ok' : 'pc-chip warn';
                    badge.textContent = res.ok ? 'GLSL OK' : 'GLSL ERR';
                    if (errEl) errEl.textContent = res.ok ? '' : (res.error || 'Compile error');
                };
                if (ta) ta.oninput = check;
                check();
            },
            onConfirm() {
                const ta = document.getElementById('pc_glsl_ta');
                if (ta && typeof onSave === 'function') {
                    onSave(ta.value);
                }
                return true;
            }
        });
        dialog.show();
        return dialog;
    }

    function openKeyframeBindingDialog(bindingKey) {
        if (!ready()) return;
        const project = Project;
        const list = KeyframeStore.collectParticleDataPoints(project);
        const entry = list.find(x => x.bindingKey === bindingKey);
        if (!entry) return;
        const locEntries = typeof AnimCueBridge !== 'undefined' ? AnimCueBridge.listParticipantLocators() : [];
        const locOptions = {none: '(None / Entity Origin)'};
        for (const loc of locEntries) {
            locOptions[loc.uuid] = `${loc.qualifiedName} (${loc.role})`;
        }
        const curMeta = KeyframeStore.getBindingMeta(project, entry.animationUuid, entry.keyframeUuid, entry.dataPointIndex);
        const initialLocUuid = curMeta?.locatorUuid
            || locEntries.find(l => l.name === entry.dataPoint.locator)?.uuid
            || 'none';

        new Dialog({
            id: 'particlecue_edit_kf_dialog',
            title: 'Edit Particle Keyframe Trigger',
            form: {
                effect: {label: 'Effect Name', type: 'text', value: String(entry.dataPoint.effect || '')},
                time: {label: 'Trigger Time (s)', type: 'number', min: 0, step: 0.05, value: Number(entry.time) || 0},
                locator_uuid: {label: 'Locator / Participant', type: 'select', value: initialLocUuid, options: locOptions},
                script: {label: 'Pre-Effect Script', type: 'text', value: String(entry.dataPoint.script || '')}
            },
            onConfirm(form) {
                const picked = locEntries.find(l => l.uuid === form.locator_uuid) || null;
                entry.dataPoint.effect = String(form.effect || '').trim();
                entry.dataPoint.locator = picked ? picked.name : '';
                entry.dataPoint.script = String(form.script || '').trim();
                if (Number.isFinite(Number(form.time)) && Number(form.time) >= 0) {
                    entry.keyframe.time = Number(form.time);
                }
                KeyframeStore.setBindingMeta(project, entry.animationUuid, entry.keyframeUuid, entry.dataPointIndex, picked ? {
                    participantRole: picked.role,
                    locatorUuid: picked.uuid
                } : null);
                if (typeof Animator !== 'undefined' && Animator.open) Animator.preview();
                if (typeof ParticleCuePanel !== 'undefined') ParticleCuePanel.refresh();
                return true;
            }
        }).show();
    }

    return {
        guard,
        showError,
        ready,
        openNewEffectDialog,
        openImportParticleFileDialog,
        openExportPalEmoteDialog,
        openRelinkDialog,
        openExportZipDialog,
        openImportZipDialog,
        openSaveSelfContainedDialog,
        openAssetInspectorDialog,
        openGlslSourceDialog,
        openKeyframeBindingDialog
    };
})();
