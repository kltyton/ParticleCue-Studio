# LumenFX, KilaMaterial & KilaGraph

[简体中文](LumenFX-and-KilaGraph-zh)

## 1. Photon-Style Emitter & Module Inspector

ParticleCue Studio targets the complete **[LumenFX 0.4.0](https://github.com/kltyton/LumenFX) JSON v1** contract:

- **4 Renderers**: `sprite` (atlas cols/rows), `ribbon` (subdivisions, UV stretch, head attach), `beam` (length, segments, noise, `beam_end` target locator), and `mesh` (`.lfmesh` binary decoding).
- **Multi-Emitter Management**: Add, duplicate, and delete emitters inline via the emitter pill strip.
- **Interactive Curve & RGBA Gradient Editors**: Click any curve (`Size Over Life`, `Velocity Over Life`, `Force Over Life`) or color gradient swatch to open the SVG curve/gradient dialogs with presets, drag-to-edit points/stops, and real-time viewport sync.
- **Physics & Environment**: Gravity/acceleration, drag, 3D noise turbulence, ground/block collision (bounce & dampen), dynamic lights, volumes, and decals.

## 2. KilaMaterial 6-Module Composer

![KilaMaterial Composer](https://raw.githubusercontent.com/kltyton/ParticleCue-Studio/main/docs/images/kilamaterial-composer.png)

Under the **Materials** tab, compose procedural fragment shaders without writing GLSL by hand:
- **UV Effects** (scroll & tiling)
- **Distortion** (procedural UV warp)
- **Dissolve** (noise erosion threshold & glowing edge)
- **Fresnel** (view-angle rim glow applied cleanly before radial/dissolve masking)
- **Color Ramp** (HDR tint mapping)
- **Scanline** (animated hologram scanlines)

## 3. KilaGraph Visual Node Shader Editor

![KilaGraph Visual Node Shader Editor](https://raw.githubusercontent.com/kltyton/ParticleCue-Studio/main/docs/images/kilagraph-shader-editor.png)

Click the **KilaGraph** (`account_tree`) button to open the visual DAG shader editor:
- **28 Nodes** across Input, Procedural Noise/UV, Kila VFX blocks, and Math operations.
- **5 Built-in Presets** (`Dissolve Fire`, `Hologram Scanline`, `Fresnel Orb`, `Astral Vortex`, `Energy Ring`).
- **Live WebGL2 Validation**: Displays `GLSL OK` or exact shader compiler diagnostics in real time.
- **Export `.fsh`**: Save generated fragment shaders directly to your LumenFX resource pack (`assets/<namespace>/shaders/vfx/*.fsh`).
