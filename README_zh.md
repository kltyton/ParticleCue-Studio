<p align="center">
  <img src="artwork/particlecue-studio-400.png" alt="ParticleCue Studio" width="120" />
</p>

<h1 align="center">ParticleCue Studio（粒子编排工作台）</h1>

<p align="center">
  <strong>面向 Blockbench 的多格式粒子特效创作、KilaGraph 节点着色器编辑、暴雪粒子预览修复与跨机器可携带分享插件</strong>
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong> · <a href="https://github.com/kltyton/ParticleCue-Studio/wiki/Home-zh">中文 Wiki</a> · <a href="https://github.com/kltyton/ParticleCue-Studio/wiki">English Wiki</a> · <a href="https://github.com/kltyton/ParticleCue-Studio/releases">发行版下载</a>
</p>

---

**ParticleCue Studio** 是一款面向 Blockbench 桌面端（`5.2.0+`）的多格式粒子特效编辑器与工程携带工具。你可以在 Blockbench 原生模型视口与动画时间轴内直接新建、编辑、实时同步、预览并分享 **LumenFX JSON v1**、**Effekseer（`.efkefc` / `.efk`）**、**UE5 Niagara（`.uasset`）**、**Vibrant Visuals（`.texture_set.json`）**、**Photon `.fx`（无损 GZIP NBT）**、**Snowstorm / 基岩版 `.particle.json`**、**KBR 3D 模型粒子** 以及 **Unity Shuriken / UE Niagara 导出资产**，同时提供 **Minecraft 实时资源包同步**，系统性修复 Blockbench 原生暴雪粒子显示与跨机器断链痛点。

![Blockbench 中的轨道等离子光束与 Photon 风格发射器检查器](docs/images/emitter-inspector.png)

## 实机能力一览

<table>
<tr>
<td width="50%">
<img src="docs/images/overview-lumenfx.png" alt="Blockbench 中实时渲染 LumenFX 奥术法阵与螺旋丝带" /><br/>
<strong>LumenFX 0.4.0 实时视口渲染</strong><br/>
在 Blockbench 视口内直接实时渲染 Sprite、Ribbon、Beam、3D <code>.lfmesh</code> 网格、自定义 GLSL <code>.fsh</code> 着色器、光源、体积雾、贴花与碰撞。
</td>
<td width="50%">
<img src="docs/images/kilagraph-shader-editor.png" alt="KilaGraph 可视化节点着色器编辑器" /><br/>
<strong>KilaGraph 可视化节点着色器编辑器</strong><br/>
内置 28 种着色器节点、贝塞尔连线画布、5 套 VFX 预设、实时 WebGL2 编译诊断（<code>GLSL OK</code>）与一键导出 <code>.fsh</code>。
</td>
</tr>
<tr>
<td width="50%">
<img src="docs/images/kilamaterial-composer.png" alt="KilaMaterial 模块化材质合成器" /><br/>
<strong>KilaMaterial 材质合成与曲线/渐变编辑器</strong><br/>
按需组合 UV 动画、扭曲扰动、溶解、菲涅尔、色阶映射与扫描线，配套交互式 SVG 生命周期曲线与 RGBA 渐变弹窗。
</td>
<td width="50%">
<img src="docs/images/coinstall-animcue-pal.png" alt="与 AnimCue Studio 和 PAL Bend Player Tools 三插件共装" /><br/>
<strong>AnimCue Studio &amp; PAL 弯曲骨骼联动</strong><br/>
自动区分多角色合拍场景下的同名定位点（如双角色 <code>right_hand</code>），实时跟随 PAL 弯曲骨骼世界坐标，并支持导出 <code>.emote.json</code> 粒子事件。
</td>
</tr>
</table>

## 支持的粒子格式

| 格式 | 核心能力 |
| :--- | :--- |
| **[LumenFX](https://github.com/kltyton/LumenFX) 原生 JSON v1** | 从零创作与实时编辑：Photon 风格发射器/模块检查器（`sprite` / `ribbon` / `beam` / `mesh`）、交互式曲线与 RGBA 渐变编辑器、KilaMaterial 六模块材质合成、KilaGraph 节点图着色器、`.lfmesh` 网格解码、自定义 `.fsh` 编译、MC 实时资源包同步及 `pre_effect_script` 指令解析。 |
| **Effekseer（`.efkefc` / `.efk`）** | 纯 JS 解析、视口预览与一键转换为 LumenFX JSON v1。 |
| **UE5 Niagara（`.uasset`）与 Unity Shuriken** | 支持直接导入解析 UE5 `.uasset`，并可对 LumenFX Unity/UE 插件导出的特效资产做实时预览与无损参数覆盖回写（完整保留已编译程序及 `.lfsc` / `.lfvf` 引用）。 |
| **Vibrant Visuals（`.texture_set.json`）** | 支持 PBR 纹理集（Color、MER、Normal/Heightmap）的编辑、校验与预览。 |
| **Photon `.fx`** | 零依赖无损 GZIP Minecraft NBT 读写器：支持新建、修改名称/速率/混合/颜色等参数，完整保留所有未知 NBT 复合节点与数组，并实时映射预览。 |
| **Snowstorm / Bedrock（`.particle.json`）** | 可视化表单无损编辑 + 系统修复原生 Wintersky 预览缺陷：4 种混合与深度写入模式、Flipbook UV/FPS 钳位、全部 Billboard 朝向、Molang 曲线与 `pre_effect_script` 时序，以及**逐像素确定性的时间轴暂停回拖**。 |
| **KBR 3D 粒子** | 完整读写 `particle_definitions/*.json` 与 `particle_models/*.json`（`geckolib` / `geometry` / `poly_mesh` / `hardcode`），实时切换材质、双面渲染与模型类型（不匹配时明确提示格式原因），支持完整资源包导出。 |

## 跨机器可携带工程与断链修复（告别 `Q:\` 断链）

1. **旧工程一键批量重连** — 自动扫描缺失的粒子、贴图与外部着色器引用；只需选择一次新的资源根目录即可批量匹配；同名多候选时强制人工消歧，不同目录同名资源保持独立绑定。
2. **普通可携带 ZIP** — 自动打包标准相对路径 `.bbmodel` 及全部粒子、贴图、外部 `.fsh` 着色器、`.lfmesh` 网格与 KBR 3D 模型（带严格的路径穿越与 Windows 保留设备名安全校验）；**直接导入 ZIP** 与 **解压后打开 `.bbmodel`** 恢复完全一致的画面。
3. **单文件自包含 `.bbmodel`** — 将粒子定义、贴图、`.fsh` 着色器、`.lfmesh` 与 KBR 模型全部安全内嵌进单个 `.bbmodel`，收件方无需发送方资源目录即可直接打开预览、继续编辑并另存。

## 安装方式

### 手动安装（Blockbench 桌面版 `5.2.0+`）

1. 从 [GitHub Releases](https://github.com/kltyton/ParticleCue-Studio/releases) 或本仓库 [`dist/particlecue_studio.js`](dist/particlecue_studio.js) 下载 `particlecue_studio.js`（可选同时下载 `icon.png`）。
2. 在 Blockbench 中打开 **文件 → 插件... → 从文件加载插件**，选择 `particlecue_studio.js` 即可启用。

### 推荐搭配插件（纯可选）

ParticleCue Studio 独立安装即可使用全部功能；若同时安装以下插件会自动启用生态联动：
- **[AnimCue Studio](https://github.com/kltyton/AnimCue-Studio)** — 多角色合拍场景参与者识别与同名定位点隔离。
- **[PAL Bend Player Tools](https://github.com/kltyton/Pal-bend-player-tools)**（`0.4.2+`）— 实时采样 PAL 弯曲骨骼世界坐标并支持导出 `.emote.json` 粒子事件。

## 快速上手

1. 在 Blockbench 中打开任意基岩版 / AnimCue / PAL 模型并切换到 **动画模式**。
2. 在右侧 **ParticleCue Studio** 面板点击 **+ 新建**（LumenFX Sprite/Ribbon/Beam/Mesh、Snowstorm、Photon `.fx` 或 KBR 3D），或点击导入按钮加载已有特效文件 / 便携 ZIP。
3. 切到 **发射器** 标签，直接在视口旁实时调节发射速率、爆发、形状、曲线、颜色渐变或 KBR 模型类型。
4. 切到 **材质/场景** 标签组合 KilaMaterial 特效，或打开 **KilaGraph 节点编辑器** 可视化搭建自定义片元着色器并导出 `.fsh`。
5. 点击右上角 **分享** 菜单，按需导出 **便携 ZIP**、另存为 **自包含 `.bbmodel`** 或导出 PAL **`.emote.json`** 事件。

## 完整文档（Wiki）

| 简体中文 | English |
| :--- | :--- |
| [首页](https://github.com/kltyton/ParticleCue-Studio/wiki/Home-zh) | [Home](https://github.com/kltyton/ParticleCue-Studio/wiki) |
| [快速上手](https://github.com/kltyton/ParticleCue-Studio/wiki/Getting-Started-zh) | [Getting Started](https://github.com/kltyton/ParticleCue-Studio/wiki/Getting-Started) |
| [LumenFX、KilaMaterial 与 KilaGraph 节点着色器](https://github.com/kltyton/ParticleCue-Studio/wiki/LumenFX-and-KilaGraph-zh) | [LumenFX, KilaMaterial & KilaGraph](https://github.com/kltyton/ParticleCue-Studio/wiki/LumenFX-and-KilaGraph) |
| [Snowstorm、Photon、KBR 与引擎资产工作流](https://github.com/kltyton/ParticleCue-Studio/wiki/Multi-Format-Workflow-zh) | [Snowstorm, Photon, KBR & Engine Overrides](https://github.com/kltyton/ParticleCue-Studio/wiki/Multi-Format-Workflow) |
| [便携 ZIP、自包含工程与断链批量重连](https://github.com/kltyton/ParticleCue-Studio/wiki/Portable-Projects-and-Relink-zh) | [Portable ZIP, Self-Contained & Batch Relink](https://github.com/kltyton/ParticleCue-Studio/wiki/Portable-Projects-and-Relink) |
| [AnimCue 与 PAL 弯曲骨骼联动](https://github.com/kltyton/ParticleCue-Studio/wiki/AnimCue-and-PAL-Integration-zh) | [AnimCue & PAL Integration](https://github.com/kltyton/ParticleCue-Studio/wiki/AnimCue-and-PAL-Integration) |
| [常见问题排查](https://github.com/kltyton/ParticleCue-Studio/wiki/Troubleshooting-zh) | [Troubleshooting](https://github.com/kltyton/ParticleCue-Studio/wiki/Troubleshooting) |

## 从源码构建

仅需 Node.js（`18+`），零第三方 npm 依赖：

```bash
node build.cjs
node --check dist/particlecue_studio.js
```

完整 27 模块分层说明请参阅 [`docs/module-index.md`](docs/module-index.md)。

## 相关项目

- **[LumenFX](https://github.com/kltyton/LumenFX)** — 面向 Minecraft 的资源驱动跨引擎粒子特效运行库
- **[AnimCue Studio](https://github.com/kltyton/AnimCue-Studio)** — 面向 Blockbench 的多角色合拍动画创作插件
- **[PAL Bend Player Tools](https://github.com/kltyton/Pal-bend-player-tools)** — 面向 Blockbench 的 PAL / MoreRotation / 龙核玩家弯曲骨骼插件

## 开源许可

本项目基于 [GNU Lesser General Public License v3.0 or later (LGPL-3.0-or-later)](LICENSE) 开源。
