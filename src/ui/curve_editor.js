const ParticleCueCurveEditor = (() => {
    const PRESETS = [
        {id: 'const_1', label: 'Constant 1', keys: [{t: 0, v: 1}, {t: 1, v: 1}]},
        {id: 'linear_up', label: 'Linear Up', keys: [{t: 0, v: 0}, {t: 1, v: 1}]},
        {id: 'fade_out', label: 'Fade Out', keys: [{t: 0, v: 1}, {t: 0.7, v: 0.85}, {t: 1, v: 0}]},
        {id: 'bell', label: 'Bell Pulse', keys: [{t: 0, v: 0}, {t: 0.25, v: 1}, {t: 0.75, v: 0.9}, {t: 1, v: 0}]},
        {id: 'ease_out', label: 'Ease Out', keys: [{t: 0, v: 1}, {t: 0.2, v: 0.55}, {t: 0.55, v: 0.2}, {t: 1, v: 0}]},
        {id: 'sine_hover', label: 'Sine Hover', keys: [{t: 0, v: 0}, {t: 0.25, v: 0.25}, {t: 0.5, v: 0}, {t: 0.75, v: -0.25}, {t: 1, v: 0}]},
        {id: 'pop', label: 'Pop Burst', keys: [{t: 0, v: 0.2}, {t: 0.12, v: 1.25}, {t: 0.4, v: 0.95}, {t: 1, v: 0}]}
    ];

    function normalizeKeys(curveSpec, fallbackVal = 1) {
        if (typeof curveSpec === 'number' && Number.isFinite(curveSpec)) {
            return [{t: 0, v: curveSpec}, {t: 1, v: curveSpec}];
        }
        if (curveSpec && typeof curveSpec === 'object') {
            if (Array.isArray(curveSpec.keys) && curveSpec.keys.length) {
                return curveSpec.keys
                    .map(k => Array.isArray(k)
                        ? {t: Number(k[0]) || 0, v: Number(k[1]) || 0}
                        : {t: Number(k?.t ?? k?.time ?? 0) || 0, v: Number(k?.v ?? k?.value ?? 0) || 0})
                    .sort((a, b) => a.t - b.t);
            }
            if (Array.isArray(curveSpec.stops) && curveSpec.stops.length) {
                return curveSpec.stops
                    .map(s => ({t: Number(s?.t ?? s?.time ?? 0) || 0, v: Number(s?.v ?? s?.value ?? 0) || 0}))
                    .sort((a, b) => a.t - b.t);
            }
            if (typeof curveSpec.value === 'number') {
                return [{t: 0, v: curveSpec.value}, {t: 1, v: curveSpec.value}];
            }
        }
        return [{t: 0, v: fallbackVal}, {t: 1, v: fallbackVal}];
    }

    function buildMiniSvgPath(curveSpec, width = 96, height = 22, fallbackVal = 1) {
        const keys = normalizeKeys(curveSpec, fallbackVal);
        let minV = Infinity, maxV = -Infinity;
        for (const k of keys) {
            minV = Math.min(minV, k.v);
            maxV = Math.max(maxV, k.v);
        }
        if (!Number.isFinite(minV)) { minV = 0; maxV = 1; }
        if (Math.abs(maxV - minV) < 1e-4) { minV -= 0.5; maxV += 0.5; }
        const pad = 2;
        const pts = keys.map(k => {
            const x = pad + Math.max(0, Math.min(1, k.t)) * (width - pad * 2);
            const y = height - pad - ((k.v - minV) / (maxV - minV)) * (height - pad * 2);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        });
        return `M ${pts.join(' L ')}`;
    }

    function open(options = {}) {
        const title = options.title || 'Curve Editor';
        let keys = normalizeKeys(options.value, options.fallback ?? 1);
        let minV = Number.isFinite(Number(options.min)) ? Number(options.min) : Math.min(0, ...keys.map(k => k.v));
        let maxV = Number.isFinite(Number(options.max)) ? Number(options.max) : Math.max(1.5, ...keys.map(k => k.v * 1.1));
        for (const k of keys) {
            if (k.v < minV) minV = Math.floor(k.v * 10) / 10;
            if (k.v > maxV) maxV = Math.ceil(k.v * 10) / 10;
        }
        if (maxV - minV < 0.2) maxV = minV + 1;
        let selectedIdx = 0;
        let winMove = null;
        let winUp = null;
        const W = 540, H = 220, PAD_L = 38, PAD_R = 14, PAD_T = 14, PAD_B = 22;

        const emitLive = () => {
            if (typeof options.onChange === 'function') {
                const sorted = keys.slice().sort((a, b) => a.t - b.t);
                options.onChange({keys: sorted.map(k => ({t: Number(k.t.toFixed(3)), v: Number(k.v.toFixed(4))}))});
            }
        };

        const toX = (t) => PAD_L + Math.max(0, Math.min(1, t)) * (W - PAD_L - PAD_R);
        const toY = (v) => PAD_T + (1 - (v - minV) / Math.max(1e-5, maxV - minV)) * (H - PAD_T - PAD_B);
        const fromX = (x) => Math.max(0, Math.min(1, (x - PAD_L) / (W - PAD_L - PAD_R)));
        const fromY = (y) => minV + (1 - (y - PAD_T) / (H - PAD_T - PAD_B)) * (maxV - minV);

        const dialog = new Dialog({
            id: 'particlecue_curve_editor_dialog',
            title,
            width: 600,
            lines: ['<div id="pc_curve_dialog_mount" class="pc-editor-wrap"></div>'],
            buttons: [Locale.t('dialog_inspect_save'), 'dialog.cancel'],
            onOpen() {
                const mount = document.getElementById('pc_curve_dialog_mount');
                if (!mount) return;
                let draggingIdx = -1;

                const render = () => {
                    keys.sort((a, b) => a.t - b.t);
                    if (selectedIdx >= keys.length) selectedIdx = Math.max(0, keys.length - 1);
                    const sel = keys[selectedIdx] || {t: 0, v: 0};

                    const gridLines = [];
                    for (let i = 0; i <= 4; i++) {
                        const gy = PAD_T + (i / 4) * (H - PAD_T - PAD_B);
                        const val = maxV - (i / 4) * (maxV - minV);
                        gridLines.push(`<line x1="${PAD_L}" y1="${gy}" x2="${W - PAD_R}" y2="${gy}" stroke="rgba(255,255,255,0.08)" />`);
                        gridLines.push(`<text x="${PAD_L - 5}" y="${gy + 3}" text-anchor="end" fill="#8b949e" font-size="10">${val.toFixed(2)}</text>`);
                        const gx = PAD_L + (i / 4) * (W - PAD_L - PAD_R);
                        gridLines.push(`<line x1="${gx}" y1="${PAD_T}" x2="${gx}" y2="${H - PAD_B}" stroke="rgba(255,255,255,0.06)" />`);
                        gridLines.push(`<text x="${gx}" y="${H - 6}" text-anchor="middle" fill="#8b949e" font-size="10">${(i * 0.25).toFixed(2)}</text>`);
                    }
                    if (minV < 0 && maxV > 0) {
                        const y0 = toY(0);
                        gridLines.push(`<line x1="${PAD_L}" y1="${y0}" x2="${W - PAD_R}" y2="${y0}" stroke="rgba(250,204,21,0.3)" stroke-dasharray="4 3" />`);
                    }

                    const polyPts = keys.map(k => `${toX(k.t).toFixed(1)},${toY(k.v).toFixed(1)}`).join(' ');
                    const areaPts = `${toX(keys[0].t).toFixed(1)},${toY(Math.max(minV, Math.min(maxV, 0))).toFixed(1)} ${polyPts} ${toX(keys[keys.length - 1].t).toFixed(1)},${toY(Math.max(minV, Math.min(maxV, 0))).toFixed(1)}`;
                    const handles = keys.map((k, idx) => {
                        const cx = toX(k.t).toFixed(1);
                        const cy = toY(k.v).toFixed(1);
                        const active = idx === selectedIdx;
                        return `<circle class="pc-curve-pt" data-idx="${idx}" cx="${cx}" cy="${cy}" r="${active ? 6 : 4.5}" fill="${active ? '#38bdf8' : '#e2e8f0'}" stroke="#0f172a" stroke-width="1.8" style="cursor:grab;" />`;
                    }).join('');

                    const presetBtns = PRESETS.map(pr =>
                        `<span class="pc-action-btn pc-curve-preset" data-preset="${pr.id}">${pr.label}</span>`
                    ).join('');

                    mount.innerHTML = `
                        <div class="pc-preset-row">
                            <span class="pc-label" style="margin-right:4px;">Presets:</span>
                            ${presetBtns}
                        </div>
                        <div class="pc-curve-stage">
                            <svg id="pc_curve_svg" viewBox="0 0 ${W} ${H}">
                                ${gridLines.join('')}
                                <polygon points="${areaPts}" fill="rgba(56,189,248,0.12)" />
                                <polyline points="${polyPts}" fill="none" stroke="#38bdf8" stroke-width="2.2" />
                                ${handles}
                            </svg>
                        </div>
                        <div class="pc-grid-2">
                            <div class="pc-grid-2">
                                <div class="pc-field">
                                    <span class="pc-label">Selected Time (0..1)</span>
                                    <input id="pc_ce_t" class="pc-input" type="number" step="0.01" min="0" max="1" value="${sel.t.toFixed(3)}" />
                                </div>
                                <div class="pc-field">
                                    <span class="pc-label">Selected Value</span>
                                    <input id="pc_ce_v" class="pc-input" type="number" step="0.05" value="${sel.v.toFixed(3)}" />
                                </div>
                            </div>
                            <div class="pc-grid-2">
                                <div class="pc-field">
                                    <span class="pc-label">Axis Min / Max</span>
                                    <div style="display:flex;gap:4px;">
                                        <input id="pc_ce_min" class="pc-input" type="number" step="0.5" value="${minV}" />
                                        <input id="pc_ce_max" class="pc-input" type="number" step="0.5" value="${maxV}" />
                                    </div>
                                </div>
                                <div class="pc-field" style="justify-content:flex-end;">
                                    <span class="pc-label">Click canvas: add · Right-click pt: delete</span>
                                    <span id="pc_ce_del" class="pc-action-btn warn">Delete Point</span>
                                </div>
                            </div>
                        </div>
                    `;

                    const svg = document.getElementById('pc_curve_svg');
                    const getSvgCoords = (ev) => {
                        const rect = svg.getBoundingClientRect();
                        return {
                            x: ((ev.clientX - rect.left) / rect.width) * W,
                            y: ((ev.clientY - rect.top) / rect.height) * H
                        };
                    };

                    svg.querySelectorAll('.pc-curve-pt').forEach(el => {
                        el.onmousedown = (ev) => {
                            ev.stopPropagation();
                            const idx = Number(el.getAttribute('data-idx'));
                            if (ev.button === 2) {
                                if (keys.length > 2) {
                                    keys.splice(idx, 1);
                                    selectedIdx = Math.max(0, idx - 1);
                                    render();
                                    emitLive();
                                }
                                return;
                            }
                            selectedIdx = idx;
                            draggingIdx = idx;
                            render();
                        };
                        el.oncontextmenu = (ev) => {
                            ev.preventDefault();
                            const idx = Number(el.getAttribute('data-idx'));
                            if (keys.length > 2) {
                                keys.splice(idx, 1);
                                selectedIdx = Math.max(0, idx - 1);
                                render();
                                emitLive();
                            }
                        };
                    });

                    svg.onmousedown = (ev) => {
                        if (ev.button !== 0 || ev.target.classList?.contains('pc-curve-pt')) return;
                        const pt = getSvgCoords(ev);
                        const nt = Number(fromX(pt.x).toFixed(3));
                        const nv = Number(fromY(pt.y).toFixed(3));
                        keys.push({t: nt, v: nv});
                        keys.sort((a, b) => a.t - b.t);
                        selectedIdx = keys.findIndex(k => k.t === nt && k.v === nv);
                        draggingIdx = selectedIdx;
                        render();
                        emitLive();
                    };

                    if (winMove) window.removeEventListener('mousemove', winMove);
                    if (winUp) window.removeEventListener('mouseup', winUp);
                    winMove = (ev) => {
                        if (draggingIdx < 0 || !keys[draggingIdx]) return;
                        const pt = getSvgCoords(ev);
                        keys[draggingIdx].t = Number(fromX(pt.x).toFixed(3));
                        keys[draggingIdx].v = Number(fromY(pt.y).toFixed(3));
                        render();
                        emitLive();
                    };
                    winUp = () => { draggingIdx = -1; };
                    window.addEventListener('mousemove', winMove);
                    window.addEventListener('mouseup', winUp);

                    const inT = document.getElementById('pc_ce_t');
                    const inV = document.getElementById('pc_ce_v');
                    const inMin = document.getElementById('pc_ce_min');
                    const inMax = document.getElementById('pc_ce_max');
                    const delBtn = document.getElementById('pc_ce_del');

                    if (inT) inT.onchange = () => {
                        keys[selectedIdx].t = Math.max(0, Math.min(1, Number(inT.value) || 0));
                        render(); emitLive();
                    };
                    if (inV) inV.onchange = () => {
                        const nv = Number(inV.value) || 0;
                        keys[selectedIdx].v = nv;
                        if (nv < minV) minV = nv;
                        if (nv > maxV) maxV = nv;
                        render(); emitLive();
                    };
                    if (inMin) inMin.onchange = () => { minV = Number(inMin.value); if (maxV <= minV) maxV = minV + 1; render(); };
                    if (inMax) inMax.onchange = () => { maxV = Number(inMax.value); if (maxV <= minV) minV = maxV - 1; render(); };
                    if (delBtn) delBtn.onclick = () => {
                        if (keys.length > 2) {
                            keys.splice(selectedIdx, 1);
                            selectedIdx = Math.max(0, selectedIdx - 1);
                            render(); emitLive();
                        }
                    };
                    mount.querySelectorAll('.pc-curve-preset').forEach(btn => {
                        btn.onclick = () => {
                            const pr = PRESETS.find(x => x.id === btn.getAttribute('data-preset'));
                            if (!pr) return;
                            keys = pr.keys.map(k => ({t: k.t, v: k.v}));
                            minV = Math.min(0, ...keys.map(k => k.v));
                            maxV = Math.max(1.2, ...keys.map(k => k.v));
                            selectedIdx = 0;
                            render(); emitLive();
                        };
                    });
                };

                render();
            },
            onCancel() {
                if (winMove) window.removeEventListener('mousemove', winMove);
                if (winUp) window.removeEventListener('mouseup', winUp);
            },
            onConfirm() {
                if (winMove) window.removeEventListener('mousemove', winMove);
                if (winUp) window.removeEventListener('mouseup', winUp);
                const sorted = keys.slice().sort((a, b) => a.t - b.t)
                    .map(k => ({t: Number(k.t.toFixed(3)), v: Number(k.v.toFixed(4))}));
                if (typeof options.onConfirm === 'function') {
                    options.onConfirm({keys: sorted});
                }
                return true;
            }
        });
        dialog.show();
        return dialog;
    }

    return {PRESETS, normalizeKeys, buildMiniSvgPath, open};
})();
