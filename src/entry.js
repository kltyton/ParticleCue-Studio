const cleanup = [];

Plugin.register('particlecue_studio', {
    title: Locale.t('plugin_title'),
    author: 'kltyton',
    description: Locale.t('plugin_desc'),
    icon: 'icon.png',
    tags: ['Minecraft: Bedrock Edition', 'Minecraft: Java Edition', 'Animation', 'Tools'],
    version: '1.0.0',
    min_version: '5.0.0',
    variant: 'desktop',
    await_loading: true,
    creation_date: '2026/11/27',
    repository: 'https://github.com/kltyton/ParticleCue-Studio',
    onload() {
        // Register all supported particle format adapters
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
            version: '1.0.0',
            Platform,
            FormatRegistry,
            SnowstormParser,
            SnowstormEditor,
            SnowstormPreview,
            LumenFxSchema,
            LumenFxPreview,
            EngineOverride,
            PhotonFxAdapter,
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
        FormatRegistry.unregister('photon_fx');
        FormatRegistry.unregister('kbr_3d_particle');
        FormatRegistry.unregister('lumenfx_json');
        FormatRegistry.unregister('bedrock_snowstorm');
        if (globalThis.ParticleCueStudio) {
            delete globalThis.ParticleCueStudio;
        }
    }
});
