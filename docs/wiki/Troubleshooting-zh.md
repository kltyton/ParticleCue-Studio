# 常见问题排查

[English](Troubleshooting)

## Blockbench 弹出本地目录读取权限提示
- ParticleCue Studio 通过 Blockbench 桌面端官方受限 `fs` 接口读取外部粒子 JSON、贴图、`.fsh` 着色器与 `.lfmesh` 文件，并写出导出的 ZIP / `.bbmodel` / `.fsh`。
- 在打开外部资源包目录时允许对应目录授权即可。

## KBR 3D 面板出现「Model Variant Mismatch」告警
- 表示你选择的 **Model Variant**（`geckolib` / `geometry` / `poly_mesh`）与当前加载的模型 JSON 结构不匹配（例如对基岩 `minecraft:geometry` 立方体模型选择了原版 `geometry`）。
- 切换回匹配的模型类型，或替换为对应格式的模型 JSON 即可恢复渲染并消除告警。

## 外部 `.fsh` 着色器显示成纯白方片
- 请确认 `.fsh` 遵循 LumenFX 资源路径规范（`fragment_shader: "<namespace>:<path>"` 对应 `assets/<namespace>/shaders/<path>.fsh`）。
- 可在 **特效** 标签页核对缺失依赖提醒；分享工程给他人时请使用 **导出便携 ZIP** 或 **另存为自包含 .bbmodel**，确保外部 `.fsh` 随工程一并打包。

## 卸载插件后是否会有残留
- 在 **插件管理** 中卸载 ParticleCue Studio 会彻底清理全部 Three.js 视口节点、材质/着色器缓存、侧边面板、样式表与全局对象，WebGL 错误码归零且不影响共装的 AnimCue Studio 与 PAL Bend Player Tools。
