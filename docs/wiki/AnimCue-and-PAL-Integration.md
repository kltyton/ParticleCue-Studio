# AnimCue & PAL Integration

[简体中文](AnimCue-and-PAL-Integration-zh)

ParticleCue Studio works completely standalone, and automatically unlocks deeper integration whenever **[AnimCue Studio](https://github.com/kltyton/AnimCue-Studio)** and/or **[PAL Bend Player Tools](https://github.com/kltyton/Pal-bend-player-tools)** (`0.4.2+`) are installed alongside it (in any load order).

![Triple Co-Install: ParticleCue Studio, AnimCue Studio, and PAL Bend Player Tools](https://raw.githubusercontent.com/kltyton/ParticleCue-Studio/main/docs/images/coinstall-animcue-pal.png)

## 1. AnimCue Studio Multi-Actor Locator Disambiguation

- Reads `animcue_participant` and `animcue_bone_name` metadata from AnimCue multi-actor scenes.
- Cleanly distinguishes same-name locators across multiple participants (for example, `actor_a::right_hand` vs `actor_b::right_hand`) so each particle spawns on the exact intended actor and bone.
- Preserves native `particle_effects` keyframe ordering and round-trips cleanly with AnimCue `.animation.json` export/import.

## 2. PAL Bend Player Tools Live World-Pose Tracking

- Listens for `globalThis.PalBendPlayerToolsAPI` (`pal_bend_player_tools_ready` / `pal_bend_player_tools_unloaded`).
- Samples real world positions and quaternions on bent PAL limbs (both Standard PAL and DragonCore rigs), so Snowstorm, LumenFX, and KBR 3D particles follow bent elbows, knees, and hands accurately.
- **`.emote.json` Export**: Click **Share → Export PAL Emote Particle Events** to emit compatible particle event keyframes for PAL / Emotecraft workflows.
