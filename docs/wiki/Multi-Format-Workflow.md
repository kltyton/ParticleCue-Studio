# Multi-Format Workflow

[简体中文](Multi-Format-Workflow-zh)

## 1. Bedrock / Snowstorm (`.particle.json`)

ParticleCue Studio upgrades Blockbench's native Wintersky preview while keeping standard `.particle.json` files 100% lossless:

- **4 Blend & Depth Modes**: Proper `particles_alpha` (`depthWrite=true`), `particles_opaque` (`depthWrite=true`), `particles_blend` (`NormalBlending`, `depthWrite=false`), and `particles_add` (`AdditiveBlending`, `depthWrite=false`).
- **Flipbook & Billboard Accuracy**: Auto-syncs omitted texture dimensions, clamps Flipbook `max_frame - 1` cleanly, and fixes world-camera quaternion orientation + local Z spin across all `facing_camera_mode` values.
- **Molang & `pre_effect_script`**: Clamps curve inputs `[0, 1]`, binds `query.anim_time` / `query.life_time`, and executes `pre_effect_script` before `creation_vars` & `active_time`.
- **Pixel-Exact Deterministic Backwards Scrubbing**: Uses a per-emitter, per-tick deterministic PRNG and cleanly resets pooled dead particles on replay, ensuring scrubbing backwards/forwards to any paused timestamp reproduces the exact same particle count, age, and world coordinates.

## 2. Photon `.fx` (Lossless GZIP NBT)

- Zero-dependency binary GZIP NBT reader & writer built into the plugin.
- Create new `.fx` presets or edit existing Photon files (emitter name, rate, lifetime, speed, size, blend, color, looping, local space) while preserving every unknown NBT tag, compound, and typed array untouched.

## 3. KBR 3D Model Particles (`KltytonBedrockRuntime`)

- Reads and edits paired `particle_definitions/*.json` and `particle_models/*.json`.
- Supports all four KBR variants (`geckolib`, `geometry`, `poly_mesh`, `hardcode`), materials (`solid`, `cutout`, `cutout_mipped`, `translucent`), and `double_sided`.
- **Live Variant Validation**: Changing `Model Variant`, `Material`, or `Double Sided` immediately invalidates the preview cache and updates the viewport. If the embedded model JSON format does not match the chosen variant (for example, selecting Vanilla `geometry` on a Bedrock `minecraft:geometry` file), the panel displays an explicit **Model Variant Mismatch** warning explaining what format is expected.

## 4. Unity Shuriken & UE5 Niagara (`.uasset` & Exported Assets)

- Import UE5 `.uasset` Niagara packages directly via the built-in `UnrealUAssetAdapter`, or load assets exported by LumenFX's Unity UPM / Unreal Engine 5 plugins for live preview and non-destructive parameter overrides (rate, shape, material properties, keyframe scripts).
- Preserves all unknown fields, compiled GPU/VectorVM shader programs, and `.lfsc` / `.lfvf` SimCache references on write-back.

## 5. Effekseer (`.efkefc` / `.efk`)

- Built-in `EffekseerAdapter` parses Effekseer `.efkefc` containers and legacy `.efk` binary effects inside Blockbench, previews emitter hierarchies, and converts them to LumenFX JSON v1 for direct playback on LumenFX `0.4.0+`.

## 6. Vibrant Visuals (`.texture_set.json`)

- Built-in `VibrantTextureSetAdapter` reads, edits, and previews Bedrock / Minecraft Vibrant Visuals `.texture_set.json` PBR material definitions (`color`, `metalness_emissive_roughness`, `normal`, and `heightmap`).

## 7. Live Minecraft Resourcepack Sync

- Configure a target Minecraft resource-pack root directory and namespace (`default: lumenfx_studio`) to write `pack.mcmeta` and export authored LumenFX effect JSON directly into `assets/<namespace>/lumenfx/effects/<path>.json` for instant `F3+T` in-game preview.
