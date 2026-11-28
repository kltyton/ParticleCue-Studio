const ParticleCueGradientEditor = (() => {
    const PRESETS = [
        {
            id: 'fire', label: 'Fire',
            stops: [[0, 1, 0.96, 0.72, 1], [0.35, 1, 0.55, 0.12, 0.95], [0.75, 0.82, 0.14, 0.04, 0.65], [1, 0.18, 0.03, 0.02, 0]]
        },
        {
            id: 'plasma', label: 'Plasma Cyan',
            stops: [[0, 0.9, 0.98, 1, 1], [0.35, 0.22, 0.88, 1, 0.95], [0.75, 0.42, 0.2, 0.95, 0.65], [1, 0.25, 0.08, 0.65, 0]]
        },
        {
            id: 'arcane', label: 'Arcane Gold',
            stops: [[0, 1, 0.96, 0.7, 1], [0.45, 1, 0.78, 0.2, 0.92], [0.85, 0.22, 0.85, 0.95, 0.5], [1, 0.1, 0.5, 0.7, 0]]
        },
        {
            id: 'void', label: 'Void Purple',
            stops: [[0, 0.95, 0.7, 1, 1], [0.4, 0.65, 0.2, 0.98, 0.9], [0.8, 0.25, 0.06, 0.45, 0.55], [1, 0.08, 0.02, 0.18, 0]]
        },
        {
            id: 'frost', label: 'Frost Ice',
            stops: [[0, 0.96, 0.99, 1, 1], [0.45, 0.58, 0.9, 1, 0.9], [0.85, 0.2, 0.55, 0.95, 0.45], [1, 0.12, 0.35, 0.7, 0]]
        },
        {
            id: 'fade_io', label: 'Fade In/Out',
            stops: [[0, 1, 1, 1, 0], [0.18, 1, 1, 1, 1], [0.8, 1, 1, 1, 1], [1, 1, 1, 1, 0]]
        }
    ];

    function normalizeStops(spec) {
        if (Array.isArray(spec) && spec.length > 0) {
            if (typeof spec[0] === 'number') {
                const c = [spec[0] ?? 1, spec[1] ?? 1, spec[2] ?? 1, spec[3] ?? 1];
                return [[0, ...c], [1, ...c]];
            }
            if (Array.isArray(spec[0]) && spec[0].length >= 4) {
                return spec.map(s => [
                    Math.max(0, Math.min(1, Number(s[0]) || 0)),
                    Number(s[1]) ?? 1, Number(s[2]) ?? 1, Number(s[3]) ?? 1,
                    s[4] !== undefined ? Number(s[4]) : 1
                ]).sort((a, b) => a[0] - b[0]);
            }
            if (typeof spec[0] === 'object' && spec[0] !== null) {
                return spec.map(s => {
                    const col = Array.isArray(s.color) ? s.color : [1, 1, 1, 1];
                    return [
                        Math.max(0, Math.min(1, Number(s.time ?? s.t ?? 0) || 0)),
                        col[0] ?? 1, col[1] ?? 1, col[2] ?? 1, col[3] ?? 1
                    ];
                }).sort((a, b) => a[0] - b[0]);
            }
        }
        if (spec && typeof spec === 'object') {
            if (Array.isArray(spec.stops)) return normalizeStops(spec.stops);
            if (Array.isArray(spec.keys)) return normalizeStops(spec.keys);
        }
        return [[0, 1, 1, 1, 1], [1, 1, 1, 1, 0]];
    }

    function buildCssGradient(spec) {
        const stops = normalizeStops(spec);
        const parts = stops.map(s => {
            const r = Math.max(0, Math.min(255, Math.round(s[1] * 255)));
            const g = Math.max(0, Math.min(255, Math.round(s[2] * 255)));
            const b = Math.max(0, Math.min(255, Math.round(s[3] * 255)));
            const a = Math.max(0, Math.min(1, s[4] ?? 1));
            return `rgba(${r},${g},${b},${a.toFixed(2)}) ${(s[0] * 100).toFixed(1)}%`;
        });
        return `linear-gradient(90deg, ${parts.join(', ')})`;
    }

    function open(options = {}) {
        const title = options.title || 'Gradient Color Editor';
        let stops = normalizeStops(options.value);
        let selectedIdx = 0;
        let winMove = null;
        let winUp = null;

        const emitLive = () => {
            if (typeof options.onChange === 'function') {
                const sorted = stops.slice().sort((a, b) => a[0] - b[0])
                    .map(s => s.map(v => Number(Number(v).toFixed(3))));
                options.onChange(sorted);
            }
        };

        const dialog = new Dialog({
            id: 'particlecue_gradient_editor_dialog',
            title,
            width: 560,
            lines: ['<div id="pc_grad_dialog_mount" class="pc-editor-wrap"></div>'],
            buttons: [Locale.t('dialog_inspect_save'), 'dialog.cancel'],
            onOpen() {
                const mount = document.getElementById('pc_grad_dialog_mount');
                if (!mount) return;
                let draggingIdx = -1;

                const render = () => {
                    stops.sort((a, b) => a[0] - b[0]);
                    if (selectedIdx >= stops.length) selectedIdx = Math.max(0, stops.length - 1);
                    const sel = stops[selectedIdx] || [0, 1, 1, 1, 1];
                    const hex = KilaMaterialCompiler.rgb01ToHex([sel[1], sel[2], sel[3]]);
                    const cssGrad = buildCssGradient(stops);

                    const handles = stops.map((s, idx) => {
                        const hHex = KilaMaterialCompiler.rgb01ToHex([s[1], s[2], s[3]]);
                        return `<div class="pc-grad-stop ${idx === selectedIdx ? 'selected' : ''}" data-idx="${idx}" style="left:${(s[0] * 100).toFixed(2)}%;background:${hHex};" title="t=${s[0].toFixed(2)} a=${s[4].toFixed(2)}"></div>`;
                    }).join('');

                    const presetBtns = PRESETS.map(pr =>
                        `<span class="pc-action-btn pc-grad-preset" data-preset="${pr.id}">${pr.label}</span>`
                    ).join('');

                    mount.innerHTML = `
                        <div class="pc-preset-row">
                            <span class="pc-label" style="margin-right:4px;">Presets:</span>
                            ${presetBtns}
                        </div>
                        <div class="pc-grad-track-wrap">
                            <div id="pc_grad_track" class="pc-grad-track">
                                <div class="pc-grad-fill" style="background:${cssGrad};"></div>
                                ${handles}
                            </div>
                        </div>
                        <div class="pc-grid-2">
                            <div class="pc-field">
                                <span class="pc-label">Stop Color & Time (0..1)</span>
                                <div class="pc-color-row">
                                    <input id="pc_ge_col" class="pc-color-swatch" type="color" value="${hex}" />
                                    <input id="pc_ge_t" class="pc-input" type="number" step="0.01" min="0" max="1" value="${sel[0].toFixed(3)}" />
                                </div>
                            </div>
                            <div class="pc-field">
                                <span class="pc-label">Alpha (${sel[4].toFixed(2)})</span>
                                <div style="display:flex;gap:6px;align-items:center;">
                                    <input id="pc_ge_a" type="range" min="0" max="1" step="0.01" value="${sel[4]}" style="flex:1;accent-color:var(--color-accent);" />
                                    <span id="pc_ge_del" class="pc-action-btn warn">Delete</span>
                                </div>
                            </div>
                        </div>
                        <div class="pc-label">Click gradient bar to insert stop · Drag handle to move · Selected stop #${selectedIdx + 1}/${stops.length}</div>
                    `;

                    const track = document.getElementById('pc_grad_track');
                    track.querySelectorAll('.pc-grad-stop').forEach(el => {
                        el.onmousedown = (ev) => {
                            ev.stopPropagation();
                            selectedIdx = Number(el.getAttribute('data-idx'));
                            draggingIdx = selectedIdx;
                            render();
                        };
                    });

                    track.onmousedown = (ev) => {
                        if (ev.target.classList?.contains('pc-grad-stop')) return;
                        const rect = track.getBoundingClientRect();
                        const t = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
                        const sampled = LumenFxSchema.evalColorCurve(stops, t, 1);
                        stops.push([Number(t.toFixed(3)), sampled[0], sampled[1], sampled[2], sampled[3]]);
                        stops.sort((a, b) => a[0] - b[0]);
                        selectedIdx = stops.findIndex(s => Math.abs(s[0] - Number(t.toFixed(3))) < 0.002);
                        draggingIdx = selectedIdx;
                        render();
                        emitLive();
                    };

                    if (winMove) window.removeEventListener('mousemove', winMove);
                    if (winUp) window.removeEventListener('mouseup', winUp);
                    winMove = (ev) => {
                        if (draggingIdx < 0 || !stops[draggingIdx]) return;
                        const rect = track.getBoundingClientRect();
                        const t = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
                        stops[draggingIdx][0] = Number(t.toFixed(3));
                        render();
                        emitLive();
                    };
                    winUp = () => { draggingIdx = -1; };
                    window.addEventListener('mousemove', winMove);
                    window.addEventListener('mouseup', winUp);

                    const inCol = document.getElementById('pc_ge_col');
                    const inT = document.getElementById('pc_ge_t');
                    const inA = document.getElementById('pc_ge_a');
                    const delBtn = document.getElementById('pc_ge_del');

                    if (inCol) inCol.oninput = () => {
                        const rgb = KilaMaterialCompiler.hexToRgb01(inCol.value);
                        stops[selectedIdx][1] = rgb[0];
                        stops[selectedIdx][2] = rgb[1];
                        stops[selectedIdx][3] = rgb[2];
                        render(); emitLive();
                    };
                    if (inT) inT.onchange = () => {
                        stops[selectedIdx][0] = Math.max(0, Math.min(1, Number(inT.value) || 0));
                        render(); emitLive();
                    };
                    if (inA) inA.oninput = () => {
                        stops[selectedIdx][4] = Math.max(0, Math.min(1, Number(inA.value)));
                        render(); emitLive();
                    };
                    if (delBtn) delBtn.onclick = () => {
                        if (stops.length > 2) {
                            stops.splice(selectedIdx, 1);
                            selectedIdx = Math.max(0, selectedIdx - 1);
                            render(); emitLive();
                        }
                    };
                    mount.querySelectorAll('.pc-grad-preset').forEach(btn => {
                        btn.onclick = () => {
                            const pr = PRESETS.find(x => x.id === btn.getAttribute('data-preset'));
                            if (!pr) return;
                            stops = pr.stops.map(s => s.slice());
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
                const sorted = stops.slice().sort((a, b) => a[0] - b[0])
                    .map(s => s.map(v => Number(Number(v).toFixed(3))));
                if (typeof options.onConfirm === 'function') {
                    options.onConfirm(sorted);
                }
                return true;
            }
        });
        dialog.show();
        return dialog;
    }

    return {PRESETS, normalizeStops, buildCssGradient, open};
})();
