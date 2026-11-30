# 多格式粒子工作流

[English](Multi-Format-Workflow)

## 1. Snowstorm / Bedrock 暴雪粒子（`.particle.json`）

ParticleCue Studio 在保留标准 `.particle.json` 无损读写的前提下，系统修复了原生 Wintersky 的常见预览缺陷：

- **四种混合与深度写入模式**：准确区分 `particles_alpha`（`depthWrite=true`）、`particles_opaque`（`depthWrite=true`）、`particles_blend`（普通透明 + `depthWrite=false`）与 `particles_add`（叠加发光 + `depthWrite=false`）。
- **序列帧 Flipbook 与 Billboard 朝向**：省略贴图尺寸时自动同步原图宽高，修复 `max_frame - 1` 钳位与全部 `facing_camera_mode` 的世界相机四元数旋转及 Z 轴自旋。
- **Molang 曲线与 `pre_effect_script`**：对曲线输入钳位至 `[0, 1]`，正确注入 `query.anim_time` / `query.life_time`，确保 `pre_effect_script` 在 `creation_vars` 与 `active_time` 之前求值。
- **逐像素确定性的时间轴暂停回拖**：为每个发射器按 `(emitterKey, assetKey, tickIndex)` 驱动确定性伪随机并在重置时清理 Wintersky 粒子回收池，确保反复前拖/回拖到同一暂停时刻时粒子数量、年龄与空间坐标逐像素一致。

## 2. Photon `.fx`（无损 GZIP NBT）

- 内置零依赖 GZIP Minecraft NBT 编解码器。
- 支持从零新建或打开既有 `.fx` 文件，可视化修改发射器名称、速率、寿命、初速、尺寸、混合模式与颜色，同时原样保留所有未知 NBT 复合结构与整数/字节数组。

## 3. KBR 3D 模型粒子（`KltytonBedrockRuntime`）

- 完整支持 `particle_definitions/*.json` 与 `particle_models/*.json` 配对读写与资源包导出。
- 覆盖全部四种模型变体（`geckolib`、`geometry`、`poly_mesh`、`hardcode`）、四种材质（`solid`、`cutout`、`cutout_mipped`、`translucent`）及 `double_sided` 双面渲染。
- **即时缓存刷新与格式不匹配提示**：在面板修改模型类型、材质或双面开关会立刻刷新视口；若当前几何体 JSON 格式与所选类型冲突（例如对 GeckoLib 的 `minecraft:geometry` 模型选择原版 `geometry`），面板将明确展示 **Model Variant Mismatch** 警告说明原因。

## 4. Unity Shuriken 与 UE5 Niagara（`.uasset` 及导出资产）

- 支持通过内置 `UnrealUAssetAdapter` 直接导入解析 UE5 `.uasset` Niagara 资源，或导入由 LumenFX Unity UPM / UE5 插件导出的特效资产进行实时预览与无损参数覆盖回写。
- 写回时完整保留未知扩展字段、已编译着色器/VectorVM 程序与 `.lfsc` / `.lfvf` 模拟缓存引用。

## 5. Effekseer（`.efkefc` / `.efk`）

- 内置 `EffekseerAdapter` 直接在 Blockbench 中解析 Effekseer `.efkefc` 打包文件与旧版 `.efk` 二进制特效，提供预览并支持转换为 LumenFX JSON v1 供 LumenFX `0.4.0+` 播放。

## 6. Vibrant Visuals（`.texture_set.json`）

- 内置 `VibrantTextureSetAdapter` 支持读写与预览基岩版 / Minecraft Vibrant Visuals `.texture_set.json` PBR 纹理集定义（`color`、`metalness_emissive_roughness`、`normal` 与 `heightmap`）。

## 7. Minecraft 实时资源包同步（Live Sync）

- 配置目标 Minecraft 资源包目录与命名空间（默认 `lumenfx_studio`）后，自动生成 `pack.mcmeta` 并将当前编辑的 LumenFX 特效 JSON 同步写入 `assets/<namespace>/lumenfx/effects/<path>.json`，在游戏内按 `F3+T` 即可即时重载查看效果。
