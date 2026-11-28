# Getting Started

[简体中文](Getting-Started-zh)

## 1. Installation

1. Download `particlecue_studio.js` (and optionally `icon.png`) from [GitHub Releases](https://github.com/kltyton/ParticleCue-Studio/releases).
2. Open **Blockbench Desktop** (`5.2.0+`).
3. Navigate to **File → Plugins... → Load Plugin from File** and choose `particlecue_studio.js`.

## 2. Studio Panel Overview

In **Animate** mode, the dockable **ParticleCue Studio** sidebar provides three tabs aligned with AnimCue Studio and PAL Bend Player Tools:

- **Effects**: Lists every particle keyframe binding in the project (format badge, timestamp, locator, status, and missing-dependency banner).
- **Emitters**: Context-sensitive live inspector for the selected effect (Photon-style multi-emitter & 6-module editor for LumenFX, form editors for Snowstorm, lossless NBT editor for Photon `.fx`, and 3D model/physics editor for KBR 3D).
- **Materials**: Render state, texture slots, KilaMaterial 6-module shader composer, and quick launch into the **KilaGraph** visual node editor.

![Live LumenFX Viewport Preview](https://raw.githubusercontent.com/kltyton/ParticleCue-Studio/main/docs/images/overview-lumenfx.png)

## 3. Create & Preview Your First Effect

1. Open any Bedrock / AnimCue / PAL model and switch to **Animate** mode.
2. Create an animation and click **+ New** in the ParticleCue panel toolbar (e.g., **LumenFX — Sprite Burst**, **Ribbon Stream**, **Energy Beam**, **3D Mesh Crystal**, **Snowstorm**, **Photon `.fx`**, or **KBR 3D**).
3. Scrub the timeline or hit Play — particles render live in the 3D viewport and attach cleanly to your chosen locator.
4. Click **Share** to export a **Portable ZIP**, save a **Self-Contained `.bbmodel`**, or export individual effect assets.
