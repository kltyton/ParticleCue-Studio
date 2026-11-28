# Troubleshooting

[简体中文](Troubleshooting-zh)

## Blockbench asks for local file-system permission
- ParticleCue Studio uses Blockbench Desktop's official scoped `fs` API to read external particle JSON, textures, `.fsh` shaders, and `.lfmesh` files and to write exported ZIPs / `.bbmodel` / `.fsh` files.
- Approve the scoped directory prompt when opening an external resource pack folder.

## KBR 3D panel shows "Model Variant Mismatch"
- This warning means the selected **Model Variant** (`geckolib`, `geometry`, or `poly_mesh`) does not match the structure of the currently loaded model JSON (for example, choosing Vanilla `geometry` on a Bedrock `minecraft:geometry` cube file).
- Switch **Model Variant** back to the matching format, or load a companion model JSON matching the desired variant.

## External `.fsh` shader renders as a plain white quad
- Verify the shader path follows LumenFX's convention (`assets/<namespace>/shaders/<path>.fsh` for `fragment_shader: "<namespace>:<path>"`).
- Open the **Effects** tab to check for missing shader warnings, or use **Export Portable ZIP** / **Save Self-Contained .bbmodel** so external `.fsh` files travel with the project.

## Uninstalling the plugin
- Uninstalling ParticleCue Studio cleanly removes its Three.js scene groups, WebGL shader/material caches, dockable panel, injected CSS stylesheet, and global API without leaving orphaned objects or WebGL errors.
