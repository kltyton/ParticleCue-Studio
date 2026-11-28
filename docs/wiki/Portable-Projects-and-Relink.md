# Portable Projects & Batch Relink

[简体中文](Portable-Projects-and-Relink-zh)

Blockbench normally saves absolute filesystem paths (for example `Q:\assets\particles\fire.particle.json`) inside animation particle keyframes. Sending that `.bbmodel` to another machine breaks particle loading immediately.

ParticleCue Studio solves this with three complementary workflows:

## 1. One-Click Batch Relink (Repair Existing Projects)

1. Open an older `.bbmodel` whose particle files live on an unavailable drive or path.
2. ParticleCue Studio automatically highlights missing bindings in the **Effects** tab and toolbar badge.
3. Click the **Relink** (`link`) icon, select a single local asset root folder, and review the match plan:
   - Unique matches are selected automatically.
   - Same-name files with different content require explicit user disambiguation so separate effects never collide.
   - Canceling leaves your project untouched.

## 2. Portable ZIP Archive

Click **Share → Export Portable ZIP** to package:
- A standard `.bbmodel` with clean relative paths inside animation keyframes.
- All referenced particles (`.particle.json`, LumenFX JSON, Photon `.fx`, KBR JSON), textures, external `.fsh` shaders (`shaderRelativePaths`), `.lfmesh` meshes (`meshRelativePaths`), and KBR 3D models (`modelRelativePaths`).
- `particlecue_manifest.json` describing every bundled dependency.

Security & Parity:
- Importing rejects unsafe archive paths (parent traversal `../`, drive-letter absolute paths, Windows reserved device names like `CON`, leading `./`, backslashes, and missing declared dependencies).
- Both **direct ZIP import** (`Import → Import Portable ZIP`) and **unzipping + opening the `.bbmodel`** restore identical visuals and compiled shaders.

## 3. Single-File Self-Contained `.bbmodel`

Click **Share → Save Self-Contained .bbmodel** to embed all particle definitions, textures, external `.fsh` shaders, `.lfmesh` binaries, and KBR models directly inside one `.bbmodel` file. Collaborators can open that single file on a clean machine to preview, edit, and re-save with zero external directories.
