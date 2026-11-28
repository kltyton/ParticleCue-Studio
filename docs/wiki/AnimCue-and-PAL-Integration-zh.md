# AnimCue 与 PAL 弯曲骨骼联动

[English](AnimCue-and-PAL-Integration)

ParticleCue Studio 独立安装即可使用全部功能；当与 **[AnimCue Studio](https://github.com/kltyton/AnimCue-Studio)** 或 **[PAL Bend Player Tools](https://github.com/kltyton/Pal-bend-player-tools)**（`0.4.2+`）共装时（不区分加载顺序），会自动激活深度联动并显示绿色状态徽标。

![三插件共装联动效果](https://raw.githubusercontent.com/kltyton/ParticleCue-Studio/main/docs/images/coinstall-animcue-pal.png)

## 1. AnimCue Studio 多角色同名定位点消歧

- 自动读取 AnimCue 合拍场景中角色骨骼的 `animcue_participant` 与 `animcue_bone_name` 元数据。
- 精确区分不同参与角色下的同名定位点（如 `actor_a::right_hand` 与 `actor_b::right_hand`），杜绝跨角色错位发射。
- 完整保留 Blockbench 原生 `particle_effects` 关键帧顺序，无缝衔接 AnimCue 合拍导出与导入。

## 2. PAL Bend Player Tools 弯曲骨骼实时跟随

- 动态监听 `globalThis.PalBendPlayerToolsAPI` 及其就绪/卸载事件。
- 实时采样标准 PAL 与龙核玩家骨骼弯曲后的真实世界坐标与四元数朝向，让 Snowstorm、LumenFX 与 KBR 3D 粒子精准贴合弯曲手肘、手掌与膝盖。
- **`.emote.json` 导出**：点击 **分享 → 导出 PAL Emote 粒子事件**，可直接导出供 PAL 生态读取的粒子关键帧事件。
