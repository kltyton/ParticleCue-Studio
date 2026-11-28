const ParticleCueStyles = (() => {
    let cssHandle = null;

    const STYLES = `
        /* === ParticleCue Studio — Native Blockbench Design System (aligned with AnimCue Studio & PAL) === */
        .pc-panel {
            display: flex;
            flex-direction: column;
            height: 100%;
            min-height: 0;
            font-size: 12px;
            color: var(--color-text);
        }
        .pc-bar {
            display: flex;
            align-items: center;
            height: 34px;
            padding: 0 6px;
            gap: 4px;
            border-bottom: 1px solid var(--color-border);
            flex-shrink: 0;
        }
        .pc-bar .pc-spacer { flex: 1; }
        .pc-action-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 3px;
            height: 24px;
            padding: 0 7px;
            border-radius: 4px;
            border: 1px solid var(--color-border);
            background: var(--color-button);
            color: var(--color-text);
            font-size: 11.5px;
            cursor: pointer;
            white-space: nowrap;
            user-select: none;
            transition: background 0.12s ease, border-color 0.12s ease;
        }
        .pc-action-btn:hover {
            background: var(--color-selected);
            color: var(--color-light);
        }
        .pc-action-btn.primary {
            background: var(--color-accent);
            border-color: var(--color-accent);
            color: var(--color-accent_text);
            font-weight: 500;
        }
        .pc-action-btn.primary:hover { filter: brightness(1.08); }
        .pc-action-btn.warn {
            border-color: rgba(255, 123, 114, 0.55);
            color: #ff8b82;
        }
        .pc-action-btn i { font-size: 15px; }
        .pc-tool {
            position: relative;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 24px;
            height: 24px;
            cursor: pointer;
            color: var(--color-subtle_text);
            border-radius: 4px;
            user-select: none;
            transition: background 0.12s ease, color 0.12s ease;
        }
        .pc-tool:hover {
            color: var(--color-light);
            background: var(--color-selected);
        }
        .pc-tool.warn { color: #ff8b82; }
        .pc-tool i { font-size: 17px; }
        .pc-badge-dot {
            position: absolute;
            top: 2px;
            right: 2px;
            min-width: 12px;
            height: 12px;
            padding: 0 3px;
            border-radius: 6px;
            background: #ef4444;
            color: #fff;
            font-size: 9px;
            font-weight: 700;
            line-height: 12px;
            text-align: center;
        }

        /* Segmented Tab Strip */
        .pc-tabs {
            display: flex;
            align-items: stretch;
            height: 28px;
            padding: 0 6px;
            gap: 2px;
            background: var(--color-back);
            border-bottom: 1px solid var(--color-border);
            flex-shrink: 0;
        }
        .pc-tab {
            flex: 1;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            font-size: 11.5px;
            color: var(--color-subtle_text);
            cursor: pointer;
            border-bottom: 2px solid transparent;
            user-select: none;
            transition: color 0.12s ease, border-color 0.12s ease;
        }
        .pc-tab:hover { color: var(--color-text); }
        .pc-tab.active {
            color: var(--color-light);
            border-bottom-color: var(--color-accent);
            font-weight: 500;
        }
        .pc-tab i { font-size: 14px; }

        /* Scrollable Body */
        .pc-body {
            flex: 1;
            overflow-y: auto;
            padding: 6px;
            display: flex;
            flex-direction: column;
            gap: 5px;
            min-height: 0;
        }
        .pc-group-label {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 2px 2px 0;
            font-size: 11px;
            color: var(--color-subtle_text);
        }
        .pc-empty-box {
            padding: 14px 10px;
            text-align: center;
            color: var(--color-subtle_text);
            font-size: 11.5px;
            line-height: 1.5;
            background: var(--color-back);
            border: 1px dashed var(--color-border);
            border-radius: 5px;
        }

        /* AnimCue-style Cards */
        .pc-card {
            display: flex;
            align-items: center;
            gap: 7px;
            padding: 5px 8px;
            background: var(--color-back);
            border: 1px solid var(--color-border);
            border-radius: 5px;
            cursor: pointer;
            user-select: none;
            transition: border-color 0.12s ease, background 0.12s ease;
        }
        .pc-card:hover {
            border-color: var(--color-subtle_text);
            background: var(--color-ui);
        }
        .pc-card.selected {
            border-color: var(--color-accent);
            box-shadow: inset 3px 0 0 var(--color-accent);
            background: var(--color-ui);
        }
        .pc-card.missing {
            border-color: rgba(255, 123, 114, 0.45);
        }
        .pc-avatar {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 22px;
            height: 22px;
            border-radius: 4px;
            background: var(--color-button);
            color: var(--color-subtle_text);
            font-size: 11px;
            font-weight: 600;
            flex-shrink: 0;
        }
        .pc-card.selected .pc-avatar {
            background: var(--color-accent);
            color: var(--color-accent_text);
        }
        .pc-avatar i { font-size: 15px; }
        .pc-info {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 1px;
        }
        .pc-name-line {
            display: flex;
            align-items: center;
            gap: 5px;
            min-width: 0;
        }
        .pc-name {
            font-size: 12.5px;
            font-weight: 500;
            color: var(--color-text);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .pc-sub {
            font-size: 10.5px;
            color: var(--color-subtle_text);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .pc-chip {
            display: inline-flex;
            align-items: center;
            height: 16px;
            padding: 0 5px;
            border-radius: 3px;
            font-size: 10px;
            font-weight: 500;
            background: var(--color-button);
            color: var(--color-subtle_text);
            flex-shrink: 0;
        }
        .pc-chip.accent {
            background: rgba(62, 144, 255, 0.16);
            color: var(--color-accent);
            border: 1px solid rgba(62, 144, 255, 0.35);
        }
        .pc-chip.ok {
            background: rgba(74, 222, 128, 0.13);
            color: #6ee7b7;
            border: 1px solid rgba(74, 222, 128, 0.3);
        }
        .pc-chip.warn {
            background: rgba(248, 113, 113, 0.14);
            color: #fca5a5;
            border: 1px solid rgba(248, 113, 113, 0.35);
        }
        .pc-row-btns {
            display: flex;
            align-items: center;
            gap: 2px;
            flex-shrink: 0;
        }
        .pc-row-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 22px;
            height: 22px;
            color: var(--color-subtle_text);
            border-radius: 4px;
            transition: background 0.1s ease, color 0.1s ease;
        }
        .pc-row-btn:hover {
            color: var(--color-light);
            background: var(--color-button);
        }
        .pc-row-btn i { font-size: 15px; }

        /* Photon-style Emitter Chips & Collapsible Modules */
        .pc-pill-strip {
            display: flex;
            align-items: center;
            gap: 4px;
            flex-wrap: wrap;
            padding: 4px;
            background: var(--color-back);
            border: 1px solid var(--color-border);
            border-radius: 5px;
        }
        .pc-pill {
            display: inline-flex;
            align-items: center;
            gap: 3px;
            height: 22px;
            padding: 0 7px;
            border-radius: 4px;
            font-size: 11px;
            background: var(--color-button);
            color: var(--color-subtle_text);
            border: 1px solid transparent;
            cursor: pointer;
            max-width: 140px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .pc-pill:hover { color: var(--color-text); }
        .pc-pill.active {
            background: var(--color-accent);
            color: var(--color-accent_text);
            font-weight: 500;
        }
        .pc-mod {
            background: var(--color-back);
            border: 1px solid var(--color-border);
            border-radius: 5px;
            overflow: hidden;
            flex-shrink: 0;
        }
        .pc-mod-head {
            display: flex;
            align-items: center;
            gap: 6px;
            height: 26px;
            padding: 0 7px;
            background: var(--color-ui);
            cursor: pointer;
            user-select: none;
            font-size: 11.5px;
            font-weight: 500;
            color: var(--color-text);
        }
        .pc-mod-head:hover { background: var(--color-button); }
        .pc-mod-head i { font-size: 15px; color: var(--color-subtle_text); }
        .pc-mod-head .pc-mod-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .pc-mod-body {
            padding: 6px 7px;
            display: flex;
            flex-direction: column;
            gap: 5px;
            border-top: 1px solid var(--color-border);
        }

        /* Compact Inspector Form Controls */
        .pc-grid-2 {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 5px;
        }
        .pc-field {
            display: flex;
            flex-direction: column;
            gap: 2px;
            min-width: 0;
        }
        .pc-field-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            min-height: 22px;
        }
        .pc-label {
            font-size: 10.5px;
            color: var(--color-subtle_text);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .pc-input, .pc-select {
            width: 100%;
            height: 22px;
            padding: 0 5px;
            font-size: 11.5px;
            color: var(--color-text);
            background: var(--color-dark);
            border: 1px solid var(--color-border);
            border-radius: 3px;
            box-sizing: border-box;
            outline: none;
        }
        .pc-input:focus, .pc-select:focus {
            border-color: var(--color-accent);
        }
        .pc-vec3 {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 3px;
        }
        .pc-check {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            font-size: 11px;
            color: var(--color-text);
            cursor: pointer;
            user-select: none;
        }
        .pc-check input { margin: 0; accent-color: var(--color-accent); }
        .pc-color-row {
            display: flex;
            align-items: center;
            gap: 5px;
        }
        .pc-color-swatch {
            width: 26px;
            height: 22px;
            padding: 0;
            border: 1px solid var(--color-border);
            border-radius: 3px;
            background: transparent;
            cursor: pointer;
            flex-shrink: 0;
        }

        /* Curve & Gradient Trigger Previews */
        .pc-curve-btn {
            display: flex;
            align-items: center;
            gap: 6px;
            height: 28px;
            padding: 2px 6px;
            background: var(--color-dark);
            border: 1px solid var(--color-border);
            border-radius: 4px;
            cursor: pointer;
            transition: border-color 0.12s ease;
        }
        .pc-curve-btn:hover { border-color: var(--color-accent); }
        .pc-curve-btn svg { flex: 1; height: 22px; display: block; }
        .pc-grad-btn {
            height: 22px;
            border-radius: 4px;
            border: 1px solid var(--color-border);
            cursor: pointer;
            position: relative;
            overflow: hidden;
            background-image: linear-gradient(45deg, #2a2d34 25%, transparent 25%),
                              linear-gradient(-45deg, #2a2d34 25%, transparent 25%),
                              linear-gradient(45deg, transparent 75%, #2a2d34 75%),
                              linear-gradient(-45deg, transparent 75%, #2a2d34 75%);
            background-size: 8px 8px;
            background-position: 0 0, 0 4px, 4px -4px, -4px 0;
        }
        .pc-grad-btn:hover { border-color: var(--color-accent); }
        .pc-grad-fill { position: absolute; inset: 0; }

        /* Burst / Attachment Mini Rows */
        .pc-mini-row {
            display: flex;
            align-items: center;
            gap: 4px;
            padding: 3px 4px;
            background: var(--color-ui);
            border: 1px solid var(--color-border);
            border-radius: 3px;
        }

        /* 24px Native Footer */
        .pc-footer {
            display: flex;
            align-items: center;
            justify-content: space-between;
            height: 24px;
            padding: 0 8px;
            border-top: 1px solid var(--color-border);
            font-size: 11px;
            color: var(--color-subtle_text);
            flex-shrink: 0;
            gap: 6px;
        }
        .pc-footer-left {
            display: flex;
            align-items: center;
            gap: 8px;
            min-width: 0;
            overflow: hidden;
        }
        .pc-dot {
            display: inline-block;
            width: 6px;
            height: 6px;
            border-radius: 50%;
            margin-right: 4px;
            background: var(--color-subtle_text);
            vertical-align: middle;
        }
        .pc-dot.on {
            background: #4ade80;
            box-shadow: 0 0 5px rgba(74, 222, 128, 0.5);
        }
        .pc-dot.warn {
            background: #f87171;
            box-shadow: 0 0 5px rgba(248, 113, 113, 0.5);
        }

        /* === Interactive Curve & Gradient Editor Dialogs === */
        .pc-editor-wrap {
            display: flex;
            flex-direction: column;
            gap: 8px;
            font-size: 12px;
        }
        .pc-curve-stage {
            position: relative;
            width: 100%;
            height: 220px;
            background: #14171d;
            border: 1px solid var(--color-border);
            border-radius: 5px;
            overflow: hidden;
            user-select: none;
        }
        .pc-curve-stage svg { width: 100%; height: 100%; display: block; cursor: crosshair; }
        .pc-preset-row {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
            align-items: center;
        }
        .pc-grad-track-wrap {
            position: relative;
            padding: 14px 4px 20px;
            user-select: none;
        }
        .pc-grad-track {
            position: relative;
            height: 36px;
            border-radius: 4px;
            border: 1px solid var(--color-border);
            cursor: copy;
            background-image: linear-gradient(45deg, #2a2d34 25%, transparent 25%),
                              linear-gradient(-45deg, #2a2d34 25%, transparent 25%),
                              linear-gradient(45deg, transparent 75%, #2a2d34 75%),
                              linear-gradient(-45deg, transparent 75%, #2a2d34 75%);
            background-size: 10px 10px;
            background-position: 0 0, 0 5px, 5px -5px, -5px 0;
        }
        .pc-grad-stop {
            position: absolute;
            bottom: -14px;
            width: 12px;
            height: 14px;
            margin-left: -6px;
            border-radius: 2px;
            border: 2px solid #cbd5e1;
            cursor: ew-resize;
            box-shadow: 0 1px 4px rgba(0,0,0,0.6);
        }
        .pc-grad-stop.selected {
            border-color: var(--color-accent);
            transform: scale(1.18);
            z-index: 3;
        }

        /* === KilaGraph Visual Shader Node Editor === */
        .pc-kg-shell {
            display: flex;
            flex-direction: column;
            height: 600px;
            border: 1px solid var(--color-border);
            border-radius: 5px;
            overflow: hidden;
            background: #12151b;
            font-size: 12px;
        }
        .pc-kg-toolbar {
            display: flex;
            align-items: center;
            gap: 5px;
            height: 36px;
            padding: 0 8px;
            background: var(--color-ui);
            border-bottom: 1px solid var(--color-border);
            flex-shrink: 0;
        }
        .pc-kg-main {
            flex: 1;
            display: flex;
            min-height: 0;
            position: relative;
        }
        .pc-kg-palette {
            width: 148px;
            background: var(--color-back);
            border-right: 1px solid var(--color-border);
            overflow-y: auto;
            padding: 6px;
            flex-shrink: 0;
        }
        .pc-kg-cat {
            font-size: 10px;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: var(--color-subtle_text);
            margin: 6px 2px 3px;
        }
        .pc-kg-pal-item {
            display: flex;
            align-items: center;
            gap: 5px;
            padding: 3px 6px;
            border-radius: 3px;
            cursor: pointer;
            font-size: 11px;
            color: var(--color-text);
            margin-bottom: 2px;
        }
        .pc-kg-pal-item:hover { background: var(--color-selected); color: var(--color-light); }
        .pc-kg-pal-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
        .pc-kg-canvas {
            flex: 1;
            position: relative;
            overflow: hidden;
            background-color: #11141a;
            background-image:
                linear-gradient(to right, rgba(255,255,255,0.035) 1px, transparent 1px),
                linear-gradient(to bottom, rgba(255,255,255,0.035) 1px, transparent 1px);
            background-size: 24px 24px;
            user-select: none;
        }
        .pc-kg-world {
            position: absolute;
            top: 0;
            left: 0;
            transform-origin: 0 0;
            width: 1px;
            height: 1px;
        }
        .pc-kg-wires {
            position: absolute;
            top: -2000px;
            left: -2000px;
            width: 6000px;
            height: 6000px;
            pointer-events: none;
            overflow: visible;
        }
        .pc-kg-wire {
            fill: none;
            stroke: #60a5fa;
            stroke-width: 2.2;
            pointer-events: stroke;
            cursor: pointer;
            opacity: 0.88;
        }
        .pc-kg-wire:hover { stroke: #f87171; stroke-width: 3.2; }
        .pc-kg-node {
            position: absolute;
            min-width: 152px;
            background: #1d222c;
            border: 1px solid #353d4f;
            border-radius: 6px;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
            color: #e5e7eb;
            font-size: 11px;
        }
        .pc-kg-node.selected {
            border-color: var(--color-accent);
            box-shadow: 0 0 0 1px var(--color-accent), 0 6px 18px rgba(0,0,0,0.55);
        }
        .pc-kg-node-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 4px 7px;
            border-radius: 5px 5px 0 0;
            font-weight: 600;
            font-size: 11px;
            cursor: grab;
            color: #fff;
        }
        .pc-kg-node-head:active { cursor: grabbing; }
        .pc-kg-node-body {
            padding: 5px 6px;
            display: flex;
            flex-direction: column;
            gap: 4px;
        }
        .pc-kg-ports {
            display: flex;
            justify-content: space-between;
            gap: 10px;
        }
        .pc-kg-port-col {
            display: flex;
            flex-direction: column;
            gap: 4px;
        }
        .pc-kg-port {
            display: flex;
            align-items: center;
            gap: 5px;
            height: 16px;
            cursor: pointer;
            font-size: 10.5px;
            color: #cbd5e1;
        }
        .pc-kg-port.out { justify-content: flex-end; }
        .pc-kg-sock {
            width: 10px;
            height: 10px;
            border-radius: 50%;
            border: 1.5px solid #e2e8f0;
            background: #1e293b;
            flex-shrink: 0;
        }
        .pc-kg-sock.vec2 { border-color: #22d3ee; }
        .pc-kg-sock.vec3 { border-color: #facc15; }
        .pc-kg-sock.float { border-color: #4ade80; }
        .pc-kg-sock.connected { background: #60a5fa; }
        .pc-kg-sock.active { background: #f97316; transform: scale(1.25); }
        .pc-kg-inspector {
            width: 205px;
            background: var(--color-back);
            border-left: 1px solid var(--color-border);
            padding: 8px;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 6px;
            flex-shrink: 0;
        }
        .pc-kg-code {
            width: 100%;
            flex: 1;
            min-height: 220px;
            font-family: Consolas, monospace;
            font-size: 11px;
            line-height: 1.4;
            color: #d1fae5;
            background: #0d1117;
            border: 1px solid var(--color-border);
            border-radius: 4px;
            padding: 6px;
            box-sizing: border-box;
            resize: none;
        }
    `;

    function install() {
        if (cssHandle) return cssHandle;
        if (typeof Blockbench !== 'undefined' && typeof Blockbench.addCSS === 'function') {
            cssHandle = Blockbench.addCSS(STYLES);
        }
        return cssHandle;
    }

    function uninstall() {
        if (cssHandle && typeof cssHandle.delete === 'function') {
            try { cssHandle.delete(); } catch (_err) {}
        }
        cssHandle = null;
    }

    return {install, uninstall, STYLES};
})();
