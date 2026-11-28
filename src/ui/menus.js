const ParticleCueMenus = (() => {
    const cleanups = [];

    function register() {
        const ready = ParticleCueDialogs.ready;
        const guard = ParticleCueDialogs.guard;

        const addAction = (id, nameKey, icon, condition, click) => {
            const action = new Action(id, {
                name: Locale.t(nameKey),
                icon,
                condition,
                click: guard(click)
            });
            cleanups.push(() => action.delete());
            return action;
        };

        const actNewEffect = addAction('particlecue_new_effect', 'menu_new_effect', 'add_circle', ready, () => ParticleCueDialogs.openNewEffectDialog());
        const actImportEffect = addAction('particlecue_import_effect', 'menu_import_effect', 'file_open', ready, () => ParticleCueDialogs.openImportParticleFileDialog());
        const actRelink = addAction('particlecue_relink_assets', 'menu_relink', 'link', ready, () => ParticleCueDialogs.openRelinkDialog());
        const actExportZip = addAction('particlecue_export_zip', 'menu_export_zip', 'archive', ready, () => ParticleCueDialogs.openExportZipDialog());
        const actImportZip = addAction('particlecue_import_zip', 'menu_import_zip', 'unarchive', true, () => ParticleCueDialogs.openImportZipDialog());
        const actSaveEmbedded = addAction('particlecue_save_self_contained', 'menu_save_embedded', 'inventory_2', ready, () => ParticleCueDialogs.openSaveSelfContainedDialog());
        const actInspect = addAction('particlecue_inspect_assets', 'menu_inspect_assets', 'tune', ready, () => ParticleCueDialogs.openAssetInspectorDialog());
        const actKilaGraph = addAction('particlecue_open_kilagraph', 'menu_kilagraph', 'account_tree', ready, () => ParticleCuePanel.openShaderGraphForActiveMaterial());
        const actExportEmote = addAction('particlecue_export_pal_emote', 'menu_export_pal_emote', 'directions_run', ready, () => ParticleCueDialogs.openExportPalEmoteDialog());
        const actRescan = addAction('particlecue_rescan_assets', 'menu_rescan', 'refresh', ready, () => {
            AssetResolver.scanProject(Project, {notify: true});
            if (typeof Animator !== 'undefined' && Animator.open) Animator.preview();
            ParticleCuePanel.refresh();
        });

        const togglePreview = new Toggle('particlecue_enhanced_preview', {
            name: Locale.t('menu_toggle_preview'),
            icon: 'auto_awesome',
            default: true,
            onChange(value) {
                SnowstormPreview.setEnhancedEnabled(value);
                ParticleCuePanel.refresh();
            }
        });
        cleanups.push(() => togglePreview.delete());

        MenuBar.addAction(actImportZip, 'file.import');
        MenuBar.addAction(actImportEffect, 'file.import');
        MenuBar.addAction(actExportZip, 'file.export');
        MenuBar.addAction(actSaveEmbedded, 'file.export');
        MenuBar.addAction(actExportEmote, 'file.export');

        const toolsSubmenu = {
            id: 'particlecue_tools_menu',
            name: Locale.t('menu_root'),
            icon: 'auto_awesome',
            children: [
                actNewEffect,
                actImportEffect,
                actKilaGraph,
                actInspect,
                '_',
                actRelink,
                actRescan,
                '_',
                actExportZip,
                actImportZip,
                actSaveEmbedded,
                actExportEmote,
                '_',
                togglePreview
            ]
        };
        MenuBar.addAction(toolsSubmenu, 'tools');
        cleanups.push(() => {
            try { MenuBar.menus?.tools?.removeAction(toolsSubmenu); } catch (_err) {}
        });

        MenuBar.addAction(actNewEffect, 'animation');
        MenuBar.addAction(actRelink, 'animation');

        return {
            delete() {
                while (cleanups.length) {
                    try { cleanups.pop()(); } catch (_err) {}
                }
            }
        };
    }

    return {register};
})();
