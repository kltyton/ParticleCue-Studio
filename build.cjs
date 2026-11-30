const fs = require('node:fs');
const path = require('node:path');

const sources = [
    'src/core/locale.js',
    'src/core/platform.js',
    'src/core/format_registry.js',
    'src/bedrock/snowstorm_parser.js',
    'src/bedrock/snowstorm_editor.js',
    'src/bedrock/snowstorm_preview.js',
    'src/lumenfx/lumenfx_schema.js',
    'src/lumenfx/lumenfx_preview.js',
    'src/lumenfx/engine_override.js',
    'src/lumenfx/photon_fx_adapter.js',
    'src/effekseer/efkefc_adapter.js',
    'src/unreal/uasset_adapter.js',
    'src/vibrant/texture_set_adapter.js',
    'src/kbr/kbr_model_schema.js',
    'src/kbr/kbr_3d_preview.js',
    'src/compat/animcue_bridge.js',
    'src/compat/pal_bridge.js',
    'src/project/keyframe_store.js',
    'src/project/asset_resolver.js',
    'src/project/portable_zip.js',
    'src/project/self_contained.js',
    'src/project/live_sync.js',
    'src/editor/kila_material_compiler.js',
    'src/ui/styles.js',
    'src/ui/curve_editor.js',
    'src/ui/gradient_editor.js',
    'src/ui/shader_graph_editor.js',
    'src/ui/dialogs.js',
    'src/ui/panel.js',
    'src/ui/menus.js',
    'src/entry.js'
];

const body = sources
    .map(file => {
        const full = path.join(__dirname, file);
        const content = fs.readFileSync(full, 'utf8');
        return `/* === ${file} === */\n${content}`;
    })
    .join('\n\n');

const output = path.join(__dirname, 'dist');
fs.mkdirSync(output, {recursive: true});

const header = [
    '/* SPDX-License-Identifier: LGPL-3.0-or-later */',
    '(function(requireNativeModuleArg, requireArg) {',
    '"use strict";',
    'const __pcRequireNative = typeof requireNativeModuleArg === "function" ? requireNativeModuleArg : (typeof requireNativeModule === "function" ? requireNativeModule : undefined);',
    'const __pcRequire = typeof requireArg === "function" ? requireArg : (typeof require === "function" ? require : undefined);'
].join('\n');

const footer = '\n})(typeof requireNativeModule === "function" ? requireNativeModule : undefined, typeof require === "function" ? require : undefined);\n';

fs.writeFileSync(
    path.join(output, 'particlecue_studio.js'),
    `${header}\n${body}${footer}`,
    'utf8'
);

const iconSource = path.join(__dirname, 'artwork', 'icon.png');
if (fs.existsSync(iconSource)) {
    fs.copyFileSync(iconSource, path.join(output, 'icon.png'));
}

console.log(`Built dist/particlecue_studio.js (${sources.length} modules)`);
