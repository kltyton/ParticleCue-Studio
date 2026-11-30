# LumenFX、KilaMaterial 与 KilaGraph 节点着色器

[English](LumenFX-and-KilaGraph)

## 1. Photon 风格发射器与模块检查器

ParticleCue Studio 完整对齐 **[LumenFX 0.4.0](https://github.com/kltyton/LumenFX) JSON v1** 资产契约：

- **四种渲染器**：`sprite`（支持图集行列）、`ribbon`（细分、UV 拉伸、头部吸附）、`beam`（光束长度、分段、噪声与 `beam_end` 目标定位点）、`mesh`（原生二进制 `.lfmesh` 编解码）。
- **多发射器管理**：顶部胶囊条一键新增、复制与删除发射器。
- **交互式曲线与 RGBA 渐变编辑器**：点击 `Size Over Life`、`Velocity Over Life`、`Force Over Life` 或颜色渐变条，直接弹出可视化 SVG 曲线/渐变编辑器（内置多套预设，拖拽即实时更新视口）。
- **物理与场景附件**：加速度/重力、阻力、三维噪声湍流、地面/方块碰撞（弹跳与阻尼）、动态光源、体积雾与延迟贴花。

## 2. KilaMaterial 六模块材质合成器

![KilaMaterial 模块化材质合成器](https://raw.githubusercontent.com/kltyton/ParticleCue-Studio/main/docs/images/kilamaterial-composer.png)

在 **材质/场景** 标签页中无需手写 GLSL 即可自由组合六大程序化材质模块：
- **UV Effects**（UV 滚动与平铺）
- **Distortion**（程序化 UV 扭曲扰动）
- **Dissolve**（噪声溶解阈值与边缘高光）
- **Fresnel**（边缘菲涅尔发光，在圆形/溶解遮罩前正确合成无方框边）
- **Color Ramp**（HDR 色阶重映射）
- **Scanline**（动态全息扫描线）

## 3. KilaGraph 可视化节点着色器编辑器

![KilaGraph 可视化节点着色器编辑器](https://raw.githubusercontent.com/kltyton/ParticleCue-Studio/main/docs/images/kilagraph-shader-editor.png)

点击工具栏或材质页的 **KilaGraph 节点编辑器** 按钮即可打开可视化节点画布：
- **28 种节点**：覆盖输入、程序化噪声/UV、Kila 特效模块与数学运算。
- **5 套内置预设**：`Dissolve Fire`、`Hologram Scanline`、`Fresnel Orb`、`Astral Vortex`、`Energy Ring`。
- **实时 WebGL2 编译诊断**：右上角实时反馈 `GLSL OK` 或精确着色器报错行。
- **原生导出 `.fsh`**：直接导出标准片元着色器文件供 LumenFX 资源包（`assets/<namespace>/shaders/vfx/*.fsh`）加载。
