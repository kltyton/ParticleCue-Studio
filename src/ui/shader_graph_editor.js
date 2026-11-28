const ParticleCueShaderGraphEditor = (() => {
    const CATEGORIES = ['Input', 'Procedural', 'Kila', 'Math'];

    function cloneGraph(g) {
        return JSON.parse(JSON.stringify(g));
    }

    function open(options = {}) {
        const title = options.title || 'KilaGraph — Visual Shader Node Editor';
        let graph = (options.graph && Array.isArray(options.graph.nodes) && options.graph.nodes.length)
            ? cloneGraph(options.graph)
            : KilaMaterialCompiler.createGraphPreset(options.preset || 'dissolve_fire');

        let selectedNodeId = graph.nodes[0]?.id || '';
        let activeOutPort = null; // { nodeId, portId }
        let panX = 16;
        let panY = 24;
        let zoom = 0.62;
        let showGlsl = false;
        let liveSync = true;
        let nextSeq = graph.nodes.length + 10;
        let winMoveHandler = null;
        let winUpHandler = null;

        const computeAutoFit = (canvasW = 580, canvasH = 540) => {
            if (!graph.nodes.length) { panX = 16; panY = 20; zoom = 0.72; return; }
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (const n of graph.nodes) {
                minX = Math.min(minX, n.x);
                minY = Math.min(minY, n.y);
                maxX = Math.max(maxX, n.x + 170);
                maxY = Math.max(maxY, n.y + 110);
            }
            const spanW = Math.max(200, maxX - minX + 48);
            const spanH = Math.max(160, maxY - minY + 48);
            zoom = Number(Math.max(0.45, Math.min(0.95, Math.min(canvasW / spanW, canvasH / spanH))).toFixed(2));
            panX = Math.round((canvasW - (maxX - minX) * zoom) * 0.5 - minX * zoom);
            panY = Math.round((canvasH - (maxY - minY) * zoom) * 0.5 - minY * zoom);
        };
        computeAutoFit();

        const catalog = KilaMaterialCompiler.NODE_CATALOG;

        const compileAndValidate = () => {
            const compiled = KilaMaterialCompiler.compileShaderGraph(graph);
            if (!compiled.ok) return {ok: false, glsl: '', error: compiled.error};
            const gpu = KilaMaterialCompiler.validateGlslInWebGL2(compiled.glsl);
            return {
                ok: gpu.ok,
                glsl: compiled.glsl,
                error: gpu.error || ''
            };
        };

        const emitLive = () => {
            if (!liveSync || typeof options.onApply !== 'function') return;
            const res = compileAndValidate();
            if (res.ok && res.glsl) {
                options.onApply({graph: cloneGraph(graph), glsl: res.glsl, live: true});
            }
        };

        const dialog = new Dialog({
            id: 'particlecue_kilagraph_dialog',
            title,
            width: 1080,
            lines: ['<div id="pc_kg_mount"></div>'],
            buttons: [Locale.t('dialog_inspect_save'), 'dialog.cancel'],
            onOpen() {
                const mount = document.getElementById('pc_kg_mount');
                if (!mount) return;

                let dragNode = null; // { id, startX, startY, origX, origY }
                let dragPan = null;  // { startX, startY, origPanX, origPanY }

                const getPortAnchor = (node, portId, isOutput) => {
                    const def = catalog[node.type];
                    if (!def) return {x: node.x, y: node.y};
                    const list = isOutput ? def.outputs : def.inputs;
                    const idx = Math.max(0, list.findIndex(p => p.id === portId));
                    const nodeW = 160;
                    const headerH = 26;
                    const rowH = 20;
                    return {
                        x: node.x + (isOutput ? nodeW : 0),
                        y: node.y + headerH + 10 + idx * rowH
                    };
                };

                const escapeHtml = (s) => String(s ?? '')
                    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

                const renderInspectorParams = (node) => {
                    if (!node) return '<div class="pc-label">Select a node to inspect or click palette to add.</div>';
                    const def = catalog[node.type];
                    if (!def) return '';
                    const params = Object.assign({}, def.defaults || {}, node.params || {});
                    const keys = Object.keys(params);
                    let rows = '';
                    for (const k of keys) {
                        const val = params[k];
                        if (k === 'hex' || k === 'edgeHex') {
                            rows += `
                                <div class="pc-field">
                                    <span class="pc-label">${escapeHtml(k)}</span>
                                    <div class="pc-color-row">
                                        <input class="pc-color-swatch pc-kg-param" data-param="${escapeHtml(k)}" type="color" value="${escapeHtml(val)}" />
                                        <span class="pc-label">${escapeHtml(val)}</span>
                                    </div>
                                </div>`;
                        } else if (k === 'slot') {
                            rows += `
                                <div class="pc-field">
                                    <span class="pc-label">Texture Slot</span>
                                    <select class="pc-select pc-kg-param" data-param="slot">
                                        <option value="uTex" ${val === 'uTex' ? 'selected' : ''}>uTex (Sampler0)</option>
                                        <option value="uTex1" ${val === 'uTex1' ? 'selected' : ''}>uTex1 (Sampler1)</option>
                                    </select>
                                </div>`;
                        } else if (typeof val === 'number') {
                            rows += `
                                <div class="pc-field">
                                    <span class="pc-label">${escapeHtml(k)}</span>
                                    <input class="pc-input pc-kg-param" data-param="${escapeHtml(k)}" data-num="1" type="number" step="0.05" value="${val}" />
                                </div>`;
                        }
                    }
                    const delBtn = node.type !== 'fragment_output'
                        ? `<span id="pc_kg_del_node" class="pc-action-btn warn" style="margin-top:6px;"><i class="material-icons">delete_outline</i>Delete Node</span>`
                        : '';
                    return `
                        <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
                            <span class="pc-kg-pal-dot" style="background:${def.color};"></span>
                            <strong style="font-size:12px;">${escapeHtml(def.label)}</strong>
                            <span class="pc-chip">${escapeHtml(node.id)}</span>
                        </div>
                        ${rows || '<div class="pc-label">No adjustable parameters. Connect sockets on canvas.</div>'}
                        ${delBtn}
                    `;
                };

                const render = () => {
                    const status = compileAndValidate();
                    const connectedIn = new Set(graph.links.map(l => `${l.toNode}::${l.toPort}`));
                    const connectedOut = new Set(graph.links.map(l => `${l.fromNode}::${l.fromPort}`));
                    const nodeMap = new Map(graph.nodes.map(n => [n.id, n]));

                    // Palette HTML
                    let paletteHtml = '';
                    for (const cat of CATEGORIES) {
                        paletteHtml += `<div class="pc-kg-cat">${cat}</div>`;
                        for (const [typeId, def] of Object.entries(catalog)) {
                            if (def.category !== cat) continue;
                            paletteHtml += `
                                <div class="pc-kg-pal-item" data-add-type="${typeId}">
                                    <span class="pc-kg-pal-dot" style="background:${def.color};"></span>
                                    <span>${escapeHtml(def.label)}</span>
                                </div>`;
                        }
                    }

                    // Wires SVG (offset +2000 because svg sits at -2000,-2000)
                    const wirePaths = graph.links.map((lk, idx) => {
                        const fromN = nodeMap.get(lk.fromNode);
                        const toN = nodeMap.get(lk.toNode);
                        if (!fromN || !toN) return '';
                        const a = getPortAnchor(fromN, lk.fromPort, true);
                        const b = getPortAnchor(toN, lk.toPort, false);
                        const dx = Math.max(40, Math.abs(b.x - a.x) * 0.5);
                        const x1 = a.x + 2000, y1 = a.y + 2000;
                        const x2 = b.x + 2000, y2 = b.y + 2000;
                        return `<path class="pc-kg-wire" data-link-idx="${idx}" d="M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}" />`;
                    }).join('');

                    // Nodes HTML
                    const nodesHtml = graph.nodes.map(node => {
                        const def = catalog[node.type];
                        if (!def) return '';
                        const inHtml = def.inputs.map(p => {
                            const key = `${node.id}::${p.id}`;
                            const cls = `pc-kg-sock ${p.type} ${connectedIn.has(key) ? 'connected' : ''}`;
                            return `<div class="pc-kg-port in" data-node="${node.id}" data-port="${p.id}" data-dir="in"><span class="${cls}"></span><span>${escapeHtml(p.label)}</span></div>`;
                        }).join('');
                        const outHtml = def.outputs.map(p => {
                            const key = `${node.id}::${p.id}`;
                            const isAct = activeOutPort && activeOutPort.nodeId === node.id && activeOutPort.portId === p.id;
                            const cls = `pc-kg-sock ${p.type} ${connectedOut.has(key) ? 'connected' : ''} ${isAct ? 'active' : ''}`;
                            return `<div class="pc-kg-port out" data-node="${node.id}" data-port="${p.id}" data-dir="out"><span>${escapeHtml(p.label)}</span><span class="${cls}"></span></div>`;
                        }).join('');
                        const summary = node.type === 'float' ? `= ${node.params?.value ?? def.defaults.value}`
                            : (node.type === 'color' ? `<span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${escapeHtml(node.params?.hex || def.defaults.hex)};vertical-align:middle;margin-right:3px;"></span>${node.params?.intensity ?? def.defaults.intensity}x` : '');

                        return `
                            <div class="pc-kg-node ${node.id === selectedNodeId ? 'selected' : ''}" data-node-id="${node.id}" style="left:${node.x}px;top:${node.y}px;width:160px;">
                                <div class="pc-kg-node-head" style="background:${def.color};" data-drag-node="${node.id}">
                                    <span>${escapeHtml(def.label)}</span>
                                    <span style="opacity:0.75;font-size:9.5px;">${escapeHtml(node.id)}</span>
                                </div>
                                <div class="pc-kg-node-body">
                                    <div class="pc-kg-ports">
                                        <div class="pc-kg-port-col">${inHtml}</div>
                                        <div class="pc-kg-port-col">${outHtml}</div>
                                    </div>
                                    ${summary ? `<div style="font-size:10px;opacity:0.8;padding-top:2px;">${summary}</div>` : ''}
                                </div>
                            </div>`;
                    }).join('');

                    const selNode = nodeMap.get(selectedNodeId) || null;
                    const rightContent = showGlsl
                        ? `<div class="pc-label">Generated LumenFX GLSL (.fsh)</div>
                           <textarea class="pc-kg-code" readonly>${escapeHtml(status.glsl || status.error)}</textarea>`
                        : `${renderInspectorParams(selNode)}
                           <div style="margin-top:auto;padding-top:8px;border-top:1px solid var(--color-border);font-size:10.5px;color:var(--color-subtle_text);line-height:1.45;">
                               • Click output socket → click input socket to wire<br>
                               • Click wire to disconnect<br>
                               • Drag empty canvas to pan · Wheel to zoom
                           </div>`;

                    mount.innerHTML = `
                        <div class="pc-kg-shell">
                            <div class="pc-kg-toolbar">
                                <span class="pc-label">Preset:</span>
                                <select id="pc_kg_preset" class="pc-select" style="width:155px;">
                                    <option value="dissolve_fire" ${graph.preset === 'dissolve_fire' ? 'selected' : ''}>Dissolve Fire</option>
                                    <option value="hologram_scanline" ${graph.preset === 'hologram_scanline' ? 'selected' : ''}>Hologram Scanline</option>
                                    <option value="fresnel_orb" ${graph.preset === 'fresnel_orb' ? 'selected' : ''}>Fresnel Energy Orb</option>
                                    <option value="astral_vortex" ${graph.preset === 'astral_vortex' ? 'selected' : ''}>Astral Vortex</option>
                                </select>
                                <span id="pc_kg_reset_view" class="pc-action-btn"><i class="material-icons">center_focus_strong</i>Reset View</span>
                                <span id="pc_kg_toggle_glsl" class="pc-action-btn ${showGlsl ? 'primary' : ''}"><i class="material-icons">code</i>GLSL</span>
                                <label class="pc-check" style="margin-left:4px;"><input id="pc_kg_live" type="checkbox" ${liveSync ? 'checked' : ''} />Live Sync</label>
                                <div style="flex:1;"></div>
                                <span class="pc-chip ${status.ok ? 'ok' : 'warn'}" title="${escapeHtml(status.error || 'WebGL2 GLSL3 valid')}">
                                    ${status.ok ? 'GLSL OK' : 'GLSL ERR'}
                                </span>
                                <span id="pc_kg_export_fsh" class="pc-action-btn"><i class="material-icons">file_download</i>.fsh</span>
                            </div>
                            <div class="pc-kg-main">
                                <div class="pc-kg-palette">${paletteHtml}</div>
                                <div id="pc_kg_canvas" class="pc-kg-canvas">
                                    <div id="pc_kg_world" class="pc-kg-world" style="transform:translate(${panX}px, ${panY}px) scale(${zoom});">
                                        <svg class="pc-kg-wires">${wirePaths}</svg>
                                        ${nodesHtml}
                                    </div>
                                </div>
                                <div class="pc-kg-inspector">
                                    ${rightContent}
                                </div>
                            </div>
                        </div>
                    `;

                    // Bind toolbar
                    const presetSel = document.getElementById('pc_kg_preset');
                    if (presetSel) presetSel.onchange = () => {
                        graph = KilaMaterialCompiler.createGraphPreset(presetSel.value);
                        selectedNodeId = graph.nodes[0]?.id || '';
                        activeOutPort = null;
                        const cv = document.getElementById('pc_kg_canvas');
                        computeAutoFit(cv?.clientWidth || 580, cv?.clientHeight || 540);
                        render(); emitLive();
                    };
                    const resetBtn = document.getElementById('pc_kg_reset_view');
                    if (resetBtn) resetBtn.onclick = () => {
                        const cv = document.getElementById('pc_kg_canvas');
                        computeAutoFit(cv?.clientWidth || 580, cv?.clientHeight || 540);
                        render();
                    };
                    const glslBtn = document.getElementById('pc_kg_toggle_glsl');
                    if (glslBtn) glslBtn.onclick = () => { showGlsl = !showGlsl; render(); };
                    const liveCb = document.getElementById('pc_kg_live');
                    if (liveCb) liveCb.onchange = () => { liveSync = liveCb.checked; if (liveSync) emitLive(); };
                    const expBtn = document.getElementById('pc_kg_export_fsh');
                    if (expBtn) expBtn.onclick = () => {
                        const res = compileAndValidate();
                        if (!res.ok) {
                            Blockbench.showQuickMessage(`Cannot export: ${res.error}`, 3500);
                            return;
                        }
                        Blockbench.export({
                            type: 'LumenFX Fragment Shader',
                            extensions: ['fsh'],
                            name: `${Platform.sanitizeFilename(options.materialName || 'kilagraph_shader')}`,
                            content: res.glsl
                        });
                    };

                    // Bind palette add
                    mount.querySelectorAll('.pc-kg-pal-item').forEach(item => {
                        item.onclick = () => {
                            const typeId = item.getAttribute('data-add-type');
                            const def = catalog[typeId];
                            if (!def) return;
                            const id = `n${nextSeq++}`;
                            const nx = Math.round((260 - panX) / zoom + (nextSeq % 4) * 24);
                            const ny = Math.round((160 - panY) / zoom + (nextSeq % 4) * 20);
                            graph.nodes.push({
                                id,
                                type: typeId,
                                x: nx,
                                y: ny,
                                params: JSON.parse(JSON.stringify(def.defaults || {}))
                            });
                            selectedNodeId = id;
                            render();
                        };
                    });

                    // Bind node selection & header dragging
                    mount.querySelectorAll('.pc-kg-node').forEach(el => {
                        el.onmousedown = (ev) => {
                            if (ev.target.closest('.pc-kg-port')) return;
                            const nid = el.getAttribute('data-node-id');
                            selectedNodeId = nid;
                            const head = ev.target.closest('.pc-kg-node-head');
                            if (head) {
                                const node = nodeMap.get(nid);
                                dragNode = {id: nid, startX: ev.clientX, startY: ev.clientY, origX: node.x, origY: node.y};
                            }
                            render();
                        };
                    });

                    // Bind sockets
                    mount.querySelectorAll('.pc-kg-port').forEach(el => {
                        el.onclick = (ev) => {
                            ev.stopPropagation();
                            const nid = el.getAttribute('data-node');
                            const pid = el.getAttribute('data-port');
                            const dir = el.getAttribute('data-dir');
                            if (dir === 'out') {
                                if (activeOutPort && activeOutPort.nodeId === nid && activeOutPort.portId === pid) {
                                    activeOutPort = null;
                                } else {
                                    activeOutPort = {nodeId: nid, portId: pid};
                                }
                                render();
                            } else if (dir === 'in') {
                                if (activeOutPort && activeOutPort.nodeId !== nid) {
                                    // Replace any existing link to this input port
                                    graph.links = graph.links.filter(l => !(l.toNode === nid && l.toPort === pid));
                                    graph.links.push({
                                        fromNode: activeOutPort.nodeId,
                                        fromPort: activeOutPort.portId,
                                        toNode: nid,
                                        toPort: pid
                                    });
                                    activeOutPort = null;
                                    render();
                                    emitLive();
                                } else {
                                    // Disconnect input port if clicked alone
                                    const before = graph.links.length;
                                    graph.links = graph.links.filter(l => !(l.toNode === nid && l.toPort === pid));
                                    if (graph.links.length !== before) {
                                        render();
                                        emitLive();
                                    }
                                }
                            }
                        };
                    });

                    // Bind wire click to disconnect
                    mount.querySelectorAll('.pc-kg-wire').forEach(el => {
                        el.onclick = (ev) => {
                            ev.stopPropagation();
                            const idx = Number(el.getAttribute('data-link-idx'));
                            if (idx >= 0 && idx < graph.links.length) {
                                graph.links.splice(idx, 1);
                                render();
                                emitLive();
                            }
                        };
                    });

                    // Bind canvas pan & zoom
                    const canvas = document.getElementById('pc_kg_canvas');
                    if (canvas) {
                        canvas.onmousedown = (ev) => {
                            if (ev.target.closest('.pc-kg-node') || ev.target.classList?.contains('pc-kg-wire')) return;
                            activeOutPort = null;
                            dragPan = {startX: ev.clientX, startY: ev.clientY, origPanX: panX, origPanY: panY};
                        };
                        canvas.onwheel = (ev) => {
                            ev.preventDefault();
                            const factor = ev.deltaY < 0 ? 1.09 : 0.92;
                            zoom = Math.max(0.45, Math.min(1.6, zoom * factor));
                            const w = document.getElementById('pc_kg_world');
                            if (w) w.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
                        };
                    }

                    // Bind inspector params
                    mount.querySelectorAll('.pc-kg-param').forEach(inp => {
                        const handler = () => {
                            const node = nodeMap.get(selectedNodeId);
                            if (!node) return;
                            const key = inp.getAttribute('data-param');
                            if (!node.params) node.params = {};
                            node.params[key] = inp.getAttribute('data-num') ? (Number(inp.value) || 0) : inp.value;
                            emitLive();
                            if (showGlsl || inp.type === 'color' || inp.tagName === 'SELECT') render();
                        };
                        inp.onchange = handler;
                        if (inp.type === 'color') inp.oninput = handler;
                    });

                    const delBtn = document.getElementById('pc_kg_del_node');
                    if (delBtn) delBtn.onclick = () => {
                        const node = nodeMap.get(selectedNodeId);
                        if (!node || node.type === 'fragment_output') return;
                        graph.nodes = graph.nodes.filter(n => n.id !== selectedNodeId);
                        graph.links = graph.links.filter(l => l.fromNode !== selectedNodeId && l.toNode !== selectedNodeId);
                        selectedNodeId = graph.nodes[0]?.id || '';
                        render();
                        emitLive();
                    };
                };

                winMoveHandler = (ev) => {
                    if (dragNode) {
                        const node = graph.nodes.find(n => n.id === dragNode.id);
                        if (node) {
                            node.x = Math.round(dragNode.origX + (ev.clientX - dragNode.startX) / zoom);
                            node.y = Math.round(dragNode.origY + (ev.clientY - dragNode.startY) / zoom);
                            render();
                        }
                    } else if (dragPan) {
                        panX = Math.round(dragPan.origPanX + (ev.clientX - dragPan.startX));
                        panY = Math.round(dragPan.origPanY + (ev.clientY - dragPan.startY));
                        const w = document.getElementById('pc_kg_world');
                        if (w) w.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
                    }
                };
                winUpHandler = () => {
                    dragNode = null;
                    dragPan = null;
                };
                window.addEventListener('mousemove', winMoveHandler);
                window.addEventListener('mouseup', winUpHandler);

                render();
                const cv = document.getElementById('pc_kg_canvas');
                if (cv && cv.clientWidth > 100) {
                    computeAutoFit(cv.clientWidth, cv.clientHeight || 540);
                    render();
                }
            },
            onCancel() {
                if (winMoveHandler) window.removeEventListener('mousemove', winMoveHandler);
                if (winUpHandler) window.removeEventListener('mouseup', winUpHandler);
            },
            onConfirm() {
                if (winMoveHandler) window.removeEventListener('mousemove', winMoveHandler);
                if (winUpHandler) window.removeEventListener('mouseup', winUpHandler);
                const res = compileAndValidate();
                if (!res.ok) {
                    Blockbench.showQuickMessage(`Shader compile error: ${res.error}`, 4000);
                    return false;
                }
                if (typeof options.onApply === 'function') {
                    options.onApply({graph: cloneGraph(graph), glsl: res.glsl, live: false});
                }
                return true;
            }
        });
        dialog.show();
        return dialog;
    }

    return {open};
})();
