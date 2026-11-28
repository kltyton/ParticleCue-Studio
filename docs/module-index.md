# ParticleCue Studio 模块索引

所有生产源码按领域与职责分层，由 [`build.cjs`](../build.cjs) 打包为单一发行文件 `dist/particlecue_studio.js` + `dist/icon.png`（共 27 个模块）。

## 1. 基础设施层 (`src/core/`)

| 模块 | 职责 |
| :--- | :--- |
| `src/core/locale.js` | 中英文双语界面与提示文案 |
| `src/core/platform.js` | Blockbench 桌面端原生模块访问（`path` / `fs` / `crypto` / `zlib`）、路径规范化、SHA-256、PNG 尺寸解析、ZIP 安全路径校验 |
| `src/core/format_registry.js` | 多格式粒子适配器统一注册与探测契约 |

## 2. Snowstorm / Bedrock 层 (`src/bedrock/`)

| 模块 | 职责 |
| :--- | :--- |
| `src/bedrock/snowstorm_parser.js` | Bedrock `.particle.json` 解析、贴图路径解析与依赖识别 |
| `src/bedrock/snowstorm_editor.js` | Snowstorm 参数提取、无损编辑回写与默认预设生成 |
| `src/bedrock/snowstorm_preview.js` | Wintersky 四大类预览修复（混合/深度、Flipbook、Billboard 朝向、Molang 曲线/`pre_effect_script`/时间轴同步）及统一多格式预览通道调度与资源生命周期清理 |

## 3. LumenFX / Unity / Niagara / Photon 层 (`src/lumenfx/`)

| 模块 | 职责 |
| :--- | :--- |
| `src/lumenfx/lumenfx_schema.js` | LumenFX JSON v1 解析、依赖识别、曲线求值、`pre_effect_script` 指令解析、`.lfmesh` 二进制编解码与 4 种渲染器预设 |
| `src/lumenfx/lumenfx_preview.js` | LumenFX 视口 Three.js 实时预览（`sprite`、`ribbon`、`beam`、`mesh`、光源、体积雾、贴花、碰撞） |
| `src/lumenfx/engine_override.js` | Unity Shuriken 与 UE Niagara 已导出资产检视与无损参数覆盖回写（完整保留编译字节码、SPIR-V 与 `.lfsc`/`.lfvf` 引用） |
| `src/lumenfx/photon_fx_adapter.js` | 零依赖无损 GZIP Minecraft NBT 读写器、Photon `.fx` 新建/编辑/导出与 LumenFX 实时预览映射 |

## 4. KBR 3D 粒子层 (`src/kbr/`)

| 模块 | 职责 |
| :--- | :--- |
| `src/kbr/kbr_model_schema.js` | KBR `particle_definitions/*.json` 与 `particle_models/*.json`（`geometry`/`geckolib`/`poly_mesh`/`hardcode`）读写、几何体转缓冲与完整资源包导出 |
| `src/kbr/kbr_3d_preview.js` | KBR 3D 网格粒子视口实时物理模拟、`model_animation` 帧切换、材质/双面渲染与 `hardcode` 占位预览 |

## 5. 生态联动桥接层 (`src/compat/`)

| 模块 | 职责 |
| :--- | :--- |
| `src/compat/animcue_bridge.js` | AnimCue Studio 多参与者 `animcue_participant` / `animcue_bone_name` 读取、同名定位点归属消歧与场景粒子轨道往返兼容 |
| `src/compat/pal_bridge.js` | PAL Bend Player Tools 公开 API 生命周期监听、弯曲骨骼精确世界位姿采样与 `.emote.json` `particle_effects` 导出兼容 |

## 6. 工程与可携带分享层 (`src/project/`)

| 模块 | 职责 |
| :--- | :--- |
| `src/project/keyframe_store.js` | 统一多格式粒子资产注册、关键帧绑定、参与者定位点元数据持久化、原生上传接管与 `.bbmodel` 读写钩子 |
| `src/project/asset_resolver.js` | 多格式缺件扫描、单根目录批量匹配、歧义强制人工选择与无损批量重连 |
| `src/project/portable_zip.js` | 普通可携带 ZIP 导出（标准相对路径 `.bbmodel` + 资源）、安全校验与直接导入 |
| `src/project/self_contained.js` | 单文件自包含 `.bbmodel` 全依赖校验、多格式内嵌保存与单资产导出 |

## 7. 编辑器与着色器编译层 (`src/editor/`)

| 模块 | 职责 |
| :--- | :--- |
| `src/editor/kila_material_compiler.js` | KilaMaterial 模块化材质合成器（UV Effects / Distortion / Dissolve / Fresnel / Color Ramp / Scanline）与 KilaGraph 有向无环节点图编译器（28 种节点、5 套预设、GLSL 代码生成与 WebGL2 实时编译校验） |

## 8. 界面与入口层 (`src/ui/`, `src/entry.js`)

| 模块 | 职责 |
| :--- | :--- |
| `src/ui/styles.js` | 与 AnimCue Studio / PAL 统一比例的原生 Blockbench 样式系统（`Blockbench.addCSS` 注册与卸载清理） |
| `src/ui/curve_editor.js` | 交互式生命周期曲线编辑器弹窗（SVG 点击增点/拖拽/删点/7 种 VFX 预设/实时视口同步） |
| `src/ui/gradient_editor.js` | 交互式 RGBA 颜色渐变编辑器弹窗（棋盘格预览条/拖拽色标/Alpha 滑块/6 种 VFX 预设/实时视口同步） |
| `src/ui/shader_graph_editor.js` | KilaGraph 可视化节点着色器编辑器弹窗（节点面板/平移缩放画布/贝塞尔连线/节点参数检查器/GLSL 实时预览与 `.fsh` 导出） |
| `src/ui/dialogs.js` | 新建多格式特效、导入粒子、批量重连、ZIP 导入导出、自包含另存、关键帧触发编辑、GLSL 源码编辑与 PAL `.emote.json` 导出弹窗 |
| `src/ui/panel.js` | 三标签可停靠工作室面板（特效卡片列表 / Photon 风格发射器与模块实时检查器 / KilaMaterial 合成器、KilaGraph 与场景附件编辑器） |
| `src/ui/menus.js` | `File` / `Tools` / `Animation` 菜单入口（含 KilaGraph 节点编辑器）与预览切换开关 |
| `src/entry.js` | `Plugin.register('particlecue_studio', ...)` 全模块注册与卸载清理 |
