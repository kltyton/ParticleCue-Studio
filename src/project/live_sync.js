const MinecraftLiveSync = (() => {
    const state = {
        enabled: false,
        packRoot: '',
        namespace: 'lumenfx_studio',
        lastSyncedPath: '',
        syncCount: 0
    };

    function configure(opts = {}) {
        if (typeof opts.enabled === 'boolean') state.enabled = opts.enabled;
        if (typeof opts.packRoot === 'string') state.packRoot = opts.packRoot.trim();
        if (typeof opts.namespace === 'string' && opts.namespace.trim()) {
            state.namespace = opts.namespace.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
        }
        return getStatus();
    }

    function getStatus() {
        return {
            enabled: state.enabled,
            packRoot: state.packRoot,
            namespace: state.namespace,
            lastSyncedPath: state.lastSyncedPath,
            syncCount: state.syncCount
        };
    }

    function sanitizeEffectPath(effectName) {
        return String(effectName || 'effect')
            .trim()
            .toLowerCase()
            .replace(/\.json$/i, '')
            .replace(/\\/g, '/')
            .replace(/[^a-z0-9_./-]/g, '_')
            .replace(/^\/+|\/+$/g, '') || 'effect';
    }

    function buildPackMcmeta(description = 'ParticleCue Studio Live Sync Pack') {
        return JSON.stringify({
            pack: {
                pack_format: 46,
                min_format: 15,
                max_format: 99,
                description
            }
        }, null, 2) + '\n';
    }

    function syncEffectToPack(effectJson, effectName, overrideOpts = {}) {
        const packRoot = (overrideOpts.packRoot || state.packRoot || '').trim();
        if (!packRoot) {
            throw new Error('Minecraft Live Sync packRoot is not configured');
        }
        const namespace = (overrideOpts.namespace || state.namespace || 'lumenfx_studio')
            .toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
        const safeName = sanitizeEffectPath(effectName);
        const fsMod = Platform.getNodeFs ? Platform.getNodeFs() : (typeof __pcRequire === 'function' ? __pcRequire('node:fs') : null);
        const pathMod = Platform.getNodePath ? Platform.getNodePath() : (typeof __pcRequire === 'function' ? __pcRequire('node:path') : null);
        if (!fsMod || !pathMod) {
            throw new Error('Filesystem access requires desktop Node runtime');
        }

        const mcmetaPath = pathMod.join(packRoot, 'pack.mcmeta');
        if (!fsMod.existsSync(mcmetaPath)) {
            fsMod.mkdirSync(packRoot, {recursive: true});
            fsMod.writeFileSync(mcmetaPath, buildPackMcmeta(), 'utf8');
        }

        const targetPath = pathMod.join(packRoot, 'assets', namespace, 'lumenfx', 'effects', `${safeName}.json`);
        fsMod.mkdirSync(pathMod.dirname(targetPath), {recursive: true});
        const payload = typeof effectJson === 'string' ? effectJson : `${JSON.stringify(effectJson, null, 2)}\n`;
        fsMod.writeFileSync(targetPath, payload, 'utf8');

        state.lastSyncedPath = targetPath;
        state.syncCount += 1;
        return {
            targetPath,
            effectId: `${namespace}:${safeName}`,
            mcmetaPath,
            syncCount: state.syncCount
        };
    }

    return {configure, getStatus, sanitizeEffectPath, buildPackMcmeta, syncEffectToPack};
})();
