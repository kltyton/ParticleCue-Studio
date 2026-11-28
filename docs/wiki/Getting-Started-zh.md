# 快速上手

[English](Getting-Started)

## 1. 安装插件

1. 从 [GitHub Releases](https://github.com/kltyton/ParticleCue-Studio/releases) 下载 `particlecue_studio.js`（可选同时下载 `icon.png`）。
2. 打开 **Blockbench 桌面端**（`5.2.0+`）。
3. 进入 **文件 → 插件... → 从文件加载插件**，选择 `particlecue_studio.js` 即可完成安装。

## 2. 三标签工作台界面

切换到 **动画模式** 后，右侧可停靠的 **ParticleCue Studio** 面板提供三个标签页（界面比例与 AnimCue Studio / PAL 玩家面板统一）：

- **特效（Effects）**：卡片列表展示当前工程全部粒子关键帧绑定（格式徽标、触发时间、定位点、状态与缺失依赖告警）。
- **发射器（Emitters）**：按当前选中特效自动切换专属编辑器（LumenFX 为 Photon 风格多发射器与六大模块检查器；Snowstorm 为表单编辑器；Photon `.fx` 为无损 NBT 编辑器；KBR 3D 为模型类型/材质/物理编辑器）。
- **材质/场景（Materials）**：渲染混合状态、贴图槽位、KilaMaterial 六模块合成器及 **KilaGraph 节点编辑器** 一键入口。

![LumenFX 实时视口渲染](https://raw.githubusercontent.com/kltyton/ParticleCue-Studio/main/docs/images/overview-lumenfx.png)

## 3. 创作并预览第一条特效

1. 打开任意基岩版 / AnimCue / PAL 模型并进入 **动画模式**。
2. 新建一条动画，在面板顶栏点击 **+ 新建**（可选 LumenFX Sprite/Ribbon/Beam/Mesh、Snowstorm、Photon `.fx` 或 KBR 3D）。
3. 拖动时间轴或点击播放，特效将在 3D 视口内实时渲染并跟随所选定位点。
4. 点击右上角 **分享**，可一键导出 **便携 ZIP**、保存 **自包含 `.bbmodel`** 或单独导出粒子资产文件。
