const cleanup = [];

Plugin.register('particlecue_studio', {
    title: 'ParticleCue Studio',
    author: 'kltyton',
    description: 'Unified Blockbench particle authoring for Snowstorm/Bedrock, LumenFX JSON, Effekseer (.efkefc/.efk), Unity/Niagara (.uasset), Vibrant Visuals (.texture_set.json), Photon .fx, and KBR 3D particles with live MC resourcepack sync and AnimCue/PAL integration.',
    icon: 'icon.png',
    tags: ['Minecraft: Java Edition', 'Minecraft: Bedrock Edition', 'Animation'],
    version: '1.1.0',
    min_version: '5.0.0',
    variant: 'desktop',
    await_loading: true,
    creation_date: '2026/11/27',
    website: 'https://github.com/kltyton/ParticleCue-Studio/wiki',
    repository: 'https://github.com/kltyton/ParticleCue-Studio',
    bug_tracker: 'https://github.com/kltyton/ParticleCue-Studio/issues',
    onload() {
        // Register all supported particle format adapters
        EffekseerAdapter.registerFormat();
        UnrealUAssetAdapter.registerFormat();
        VibrantTextureSetAdapter.registerFormat();
        PhotonFxAdapter.registerFormat();
        KbrModelSchema.registerFormat();
        LumenFxSchema.registerFormat();
        SnowstormParser.registerFormat();

        // Install ecosystem bridges, preview dispatcher, and keyframe hooks
        PalBridge.installListeners();
        SnowstormPreview.installHooks();
        KeyframeStore.installHooks();
        cleanup.push(ParticleCuePanel.register());
        cleanup.push(ParticleCueMenus.register());

        // Expose structured public API for AnimCue/PAL interop and automated verification
        globalThis.ParticleCueStudio = {
            version: '1.1.0',
            Platform,
            FormatRegistry,
            SnowstormParser,
            SnowstormEditor,
            SnowstormPreview,
            LumenFxSchema,
            LumenFxPreview,
            EngineOverride,
            PhotonFxAdapter,
            EffekseerAdapter,
            UnrealUAssetAdapter,
            VibrantTextureSetAdapter,
            MinecraftLiveSync,
            KbrModelSchema,
            Kbr3dPreview,
            AnimCueBridge,
            PalBridge,
            KeyframeStore,
            AssetResolver,
            PortableZip,
            SelfContainedProject,
            KilaMaterialCompiler,
            Styles: ParticleCueStyles,
            CurveEditor: ParticleCueCurveEditor,
            GradientEditor: ParticleCueGradientEditor,
            ShaderGraphEditor: ParticleCueShaderGraphEditor,
            Dialogs: ParticleCueDialogs,
            Panel: ParticleCuePanel
        };

        if (typeof Project !== 'undefined' && Project) {
            AssetResolver.scanProject(Project, {notify: false});
            if (typeof Animator !== 'undefined' && Animator.open) {
                Animator.preview();
            }
            ParticleCuePanel.refresh();
        }
    },
    onunload() {
        for (const entry of cleanup.splice(0).reverse()) {
            try { entry.delete(); } catch (_ignore) {}
        }
        KeyframeStore.uninstallHooks();
        SnowstormPreview.uninstallHooks();
        PalBridge.uninstallListeners();
        FormatRegistry.unregister('effekseer_efkefc');
        FormatRegistry.unregister('unreal_uasset');
        FormatRegistry.unregister('vibrant_texture_set');
        FormatRegistry.unregister('photon_fx');
        FormatRegistry.unregister('kbr_3d_particle');
        FormatRegistry.unregister('lumenfx_json');
        FormatRegistry.unregister('bedrock_snowstorm');
        if (globalThis.ParticleCueStudio) {
            delete globalThis.ParticleCueStudio;
        }
    }
});
