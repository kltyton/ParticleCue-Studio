const FormatRegistry = (() => {
    const adapters = new Map();

    function register(adapter) {
        if (!adapter || !adapter.id) {
            throw new Error('ParticleCue format adapter requires an id');
        }
        adapters.set(adapter.id, adapter);
        return adapter;
    }

    function unregister(id) {
        adapters.delete(id);
    }

    function get(id) {
        return adapters.get(id) || null;
    }

    function list() {
        return Array.from(adapters.values());
    }

    function detect(rawText, filePath) {
        for (const adapter of adapters.values()) {
            try {
                if (typeof adapter.canParse === 'function' && adapter.canParse(rawText, filePath)) {
                    return adapter;
                }
            } catch (_err) {}
        }
        return null;
    }

    return {register, unregister, get, list, detect};
})();
