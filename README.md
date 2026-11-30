<p align="center">
  <img src="artwork/particlecue-studio-400.png" alt="ParticleCue Studio" width="120" />
</p>

<h1 align="center">ParticleCue Studio</h1>

<p align="center">
  <strong>Multi-format VFX authoring, KilaGraph GLSL shader editing, Snowstorm preview fixes, and portable project sharing for Blockbench</strong>
</p>

<p align="center">
  <strong>English</strong> · <a href="README_zh.md">简体中文</a> · <a href="https://github.com/kltyton/ParticleCue-Studio/wiki">English Wiki</a> · <a href="https://github.com/kltyton/ParticleCue-Studio/wiki/Home-zh">中文 Wiki</a> · <a href="https://github.com/kltyton/ParticleCue-Studio/releases">Releases</a>
</p>

---

**ParticleCue Studio** is a Blockbench desktop plugin (`5.2.0+`) for authoring, previewing, editing, relinking, and sharing Minecraft particle effects directly inside Blockbench's 3D viewport and animation timeline.

It brings together **LumenFX JSON v1**, **Effekseer (`.efkefc` / `.efk`)**, **Unreal Engine 5 Niagara (`.uasset`)**, **Vibrant Visuals (`.texture_set.json`)**, **Photon `.fx` (lossless GZIP NBT)**, **Bedrock / Snowstorm `.particle.json`**, **KBR 3D Model Particles**, and **Unity Shuriken / UE Niagara exported asset overrides**, with **Live MC Resourcepack Sync**, native Wintersky preview fixes, and cross-machine broken-link recovery (e.g. `Q:\` paths).

![Orbital Plasma Beam and Photon-Style Emitter Inspector in Blockbench](docs/images/emitter-inspector.png)

## Visual Highlights

<table>
<tr>
<td width="50%">
<img src="docs/images/overview-lumenfx.png" alt="LumenFX Arcane Prism Ribbons in Blockbench" /><br/>
<strong>Live LumenFX 0.4.0 Viewport Preview</strong><br/>
Real-time Sprite, Ribbon, Beam, 3D <code>.lfmesh</code>, custom GLSL <code>.fsh</code> shaders, lights, volumes, decals, and collision directly inside Blockbench.
</td>
<td width="50%">
<img src="docs/images/kilagraph-shader-editor.png" alt="KilaGraph Visual Node Shader Editor" /><br/>
<strong>KilaGraph Visual Node Shader Editor</strong><br/>
28 shader nodes, interactive Bezier wiring, 5 VFX presets, live WebGL2 compilation diagnostics (<code>GLSL OK</code>), and native <code>.fsh</code> export.
</td>
</tr>
<tr>
<td width="50%">
<img src="docs/images/kilamaterial-composer.png" alt="KilaMaterial Modular Composer" /><br/>
<strong>KilaMaterial Composer &amp; Curves/Gradients</strong><br/>
Toggle UV Effects, Distortion, Dissolve, Fresnel, Color Ramp, and Scanline with interactive SVG Curve &amp; RGBA Gradient editors.
</td>
<td width="50%">
<img src="docs/images/coinstall-animcue-pal.png" alt="Co-installed with AnimCue Studio and PAL Bend Player Tools" /><br/>
<strong>AnimCue Studio &amp; PAL Co-Install</strong><br/>
Distinguishes same-name locators across multiple AnimCue actors, tracks PAL bent-limb world poses live, and exports <code>.emote.json</code> particle events.
</td>
</tr>
</table>

## Supported Particle Formats

| Format | Capabilities |
| :--- | :--- |
| **[LumenFX](https://github.com/kltyton/LumenFX) JSON v1** | Full authoring, Photon-style Emitter/Module Inspector (`sprite`, `ribbon`, `beam`, `mesh`), interactive Curve & RGBA Gradient editors, KilaMaterial 6-module composer, KilaGraph visual shader editor, `.lfmesh` decoding, custom `.fsh` WebGL2 compilation, Live MC Resourcepack Sync, and `pre_effect_script` directives. |
| **Effekseer (`.efkefc` / `.efk`)** | Pure-JS package & binary effect inspection, preview, and conversion to LumenFX JSON v1. |
| **UE5 Niagara (`.uasset`) & Unity Shuriken** | Direct UE5 `.uasset` inspection/import alongside live preview and non-destructive parameter overrides for LumenFX-exported Shuriken / Niagara assets (preserving compiled programs and `.lfsc` / `.lfvf` references). |
| **Vibrant Visuals (`.texture_set.json`)** | Author, inspect, and preview PBR texture sets (color, MER, normal/heightmap) for Vibrant Visuals workflows. |
| **Photon `.fx`** | Zero-dependency lossless GZIP Minecraft NBT reader/writer: create from template, edit emitters/rates/colors/blend modes, preserve all unknown compounds & arrays, and preview live. |
| **Bedrock / Snowstorm (`.particle.json`)** | Visual parameter editor with lossless write-back plus comprehensive Wintersky preview fixes (4 blend/depth modes, Flipbook UV/FPS, all Billboard modes, Molang curves, `pre_effect_script` order, and bit-for-bit deterministic backwards timeline scrubbing). |
| **KBR 3D Particles** | Supports `particle_definitions/*.json` & `particle_models/*.json` (`geckolib`, `geometry`, `poly_mesh`, `hardcode`), live material/double-sided/variant switching with format-mismatch diagnostics, and resource-pack export. |

## Portable Sharing & Broken-Link Recovery

Never send a `.bbmodel` with broken `Q:\` particle paths again:

1. **One-Click Batch Relink** — Automatically scans missing particle/texture/shader links, lets you pick a single root folder to auto-match candidates, forces explicit disambiguation for same-name conflicts, and leaves your project untouched on cancel.
2. **Portable ZIP Archive** — Packages a standard relative-path `.bbmodel` together with all referenced particles, textures, custom `.fsh` shaders, `.lfmesh` meshes, and KBR 3D models (with strict path-traversal & Windows reserved-name validation). Works identically via **direct ZIP import** OR **unzipping and opening the `.bbmodel`**.
3. **Single-File Self-Contained `.bbmodel`** — Embeds particle definitions, textures, `.fsh` shaders, `.lfmesh` meshes, and KBR models right inside one `.bbmodel` so collaborators can open, preview, edit, and re-export with zero external folders.

## Installation

### Manual Installation (Desktop Blockbench `5.2.0+`)

1. Download `particlecue_studio.js` (and optionally `icon.png`) from the [GitHub Releases](https://github.com/kltyton/ParticleCue-Studio/releases) page or [`dist/particlecue_studio.js`](dist/particlecue_studio.js).
2. In Blockbench, open **File → Plugins... → Load Plugin from File** and select `particlecue_studio.js`.

### Recommended Companion Plugins (Optional)

ParticleCue Studio works completely standalone, and automatically integrates when co-installed with:
- **[AnimCue Studio](https://github.com/kltyton/AnimCue-Studio)** — Multi-actor scene locators & per-participant disambiguation.
- **[PAL Bend Player Tools](https://github.com/kltyton/Pal-bend-player-tools)** (`0.4.2+`) — Live bent-limb world-pose particle tracking & `.emote.json` export.

## Quick Start

1. Open any Bedrock / AnimCue / PAL model in Blockbench and switch to **Animate** mode.
2. In the **ParticleCue Studio** sidebar panel, click **+ New** (LumenFX Sprite/Ribbon/Beam/Mesh, Snowstorm, Photon `.fx`, or KBR 3D) or **Import** an existing effect file / Portable ZIP.
3. Switch to the **Emitters** tab to adjust emission rates, bursts, shapes, motion curves, color gradients, or KBR 3D model variants live in the viewport.
4. Switch to the **Materials** tab to compose KilaMaterial effects or open **KilaGraph** (`account_tree`) to build custom GLSL fragment shaders and export `.fsh`.
5. Click **Share** to export a **Portable ZIP**, save a **Self-Contained `.bbmodel`**, or export PAL **`.emote.json`** particle events.

## Documentation (Wiki)

| English | 简体中文 |
| :--- | :--- |
| [Home](https://github.com/kltyton/ParticleCue-Studio/wiki) | [首页](https://github.com/kltyton/ParticleCue-Studio/wiki/Home-zh) |
| [Getting Started](https://github.com/kltyton/ParticleCue-Studio/wiki/Getting-Started) | [快速上手](https://github.com/kltyton/ParticleCue-Studio/wiki/Getting-Started-zh) |
| [LumenFX, KilaMaterial & KilaGraph](https://github.com/kltyton/ParticleCue-Studio/wiki/LumenFX-and-KilaGraph) | [LumenFX、KilaMaterial 与 KilaGraph 节点着色器](https://github.com/kltyton/ParticleCue-Studio/wiki/LumenFX-and-KilaGraph-zh) |
| [Snowstorm, Photon, KBR & Engine Overrides](https://github.com/kltyton/ParticleCue-Studio/wiki/Multi-Format-Workflow) | [Snowstorm、Photon、KBR 与引擎资产工作流](https://github.com/kltyton/ParticleCue-Studio/wiki/Multi-Format-Workflow-zh) |
| [Portable ZIP, Self-Contained & Batch Relink](https://github.com/kltyton/ParticleCue-Studio/wiki/Portable-Projects-and-Relink) | [便携 ZIP、自包含工程与断链批量重连](https://github.com/kltyton/ParticleCue-Studio/wiki/Portable-Projects-and-Relink-zh) |
| [AnimCue & PAL Integration](https://github.com/kltyton/ParticleCue-Studio/wiki/AnimCue-and-PAL-Integration) | [AnimCue 与 PAL 弯曲骨骼联动](https://github.com/kltyton/ParticleCue-Studio/wiki/AnimCue-and-PAL-Integration-zh) |
| [Troubleshooting](https://github.com/kltyton/ParticleCue-Studio/wiki/Troubleshooting) | [常见问题排查](https://github.com/kltyton/ParticleCue-Studio/wiki/Troubleshooting-zh) |

## Building from Source

Requires Node.js (`18+`), with zero external npm dependencies:

```bash
node build.cjs
node --check dist/particlecue_studio.js
```

See [`docs/module-index.md`](docs/module-index.md) for the complete 27-module layered architecture across `src/core/`, `src/bedrock/`, `src/lumenfx/`, `src/kbr/`, `src/compat/`, `src/project/`, `src/editor/`, and `src/ui/`.

## Related Projects

- **[LumenFX](https://github.com/kltyton/LumenFX)** — Resource-driven cross-engine VFX runtime mod for Minecraft
- **[AnimCue Studio](https://github.com/kltyton/AnimCue-Studio)** — Multi-actor animation authoring plugin for Blockbench
- **[PAL Bend Player Tools](https://github.com/kltyton/Pal-bend-player-tools)** — PAL / MoreRotation / DragonCore player rig plugin for Blockbench

## License

Licensed under the [GNU Lesser General Public License v3.0 or later (LGPL-3.0-or-later)](LICENSE).
