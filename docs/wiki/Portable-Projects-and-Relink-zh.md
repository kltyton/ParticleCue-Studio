# 便携工程、自包含与断链批量重连

[English](Portable-Projects-and-Relink)

Blockbench 原生粒子关键帧默认保存本机绝对路径（例如 `Q:\assets\particles\fire.particle.json`），一旦把 `.bbmodel` 发给其他同事或换机打开就会立即断链失效。

ParticleCue Studio 提供三种互补方案彻底解决跨机协作：

## 1. 旧工程一键批量重连

1. 打开引用了不可达盘符或路径的旧 `.bbmodel` 工程。
2. ParticleCue Studio 会自动在 **特效** 页顶部与工具栏角标高亮缺失条目。
3. 点击 **重连**（`link`）图标，只需选择一次本机资源根目录即可预览匹配方案：
   - 唯一候选自动勾选；
   - 同名但内容不同的候选强制人工消歧，不同目录的同名粒子保持独立绑定；
   - 取消操作不会改动原工程。

## 2. 普通可携带 ZIP

点击 **分享 → 导出便携 ZIP** 会打包：
- 内部关键帧改写为干净相对路径的标准 `.bbmodel`；
- 全部关联的粒子定义、贴图、外部 `.fsh` 着色器（`shaderRelativePaths`）、`.lfmesh` 网格（`meshRelativePaths`）与 KBR 3D 模型（`modelRelativePaths`）；
- `particlecue_manifest.json` 依赖清单。

安全与双入口一致性：
- 导入校验严格拒绝非法压缩路径（`../` 穿越、盘符绝对路径、`CON` 等 Windows 保留名、`./` 点路径、反斜线路径及清单缺件）；
- **直接导入 ZIP** 与 **解压后直接打开 `.bbmodel`** 恢复完全一致的绑定与着色器渲染效果。

## 3. 单文件自包含 `.bbmodel`

点击 **分享 → 另存为自包含 .bbmodel** 可将粒子定义、贴图、`.fsh` 着色器、`.lfmesh` 与 KBR 3D 模型全部安全内嵌进单一 `.bbmodel` 文件；接收方无需任何外部文件夹即可打开、预览、编辑与另存。
