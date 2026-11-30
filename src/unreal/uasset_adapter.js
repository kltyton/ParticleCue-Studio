const UnrealUAssetAdapter = (() => {
    const PACKAGE_FILE_TAG = 0x9e2a83c1;
    const PACKAGE_FILE_TAG_SWAPPED = 0xc1832a9e;

    function toUint8Array(input) {
        if (!input) return null;
        if (input instanceof Uint8Array) return input;
        if (input instanceof ArrayBuffer) return new Uint8Array(input);
        if (typeof Buffer !== 'undefined' && Buffer.isBuffer(input)) {
            return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        }
        return null;
    }

    function canParse(rawInput, filePath) {
        if (typeof filePath === 'string' && /\.uasset$/i.test(filePath)) return true;
        const bytes = toUint8Array(rawInput);
        if (!bytes || bytes.length < 16) return false;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const tag = view.getUint32(0, true);
        return tag === PACKAGE_FILE_TAG || tag === PACKAGE_FILE_TAG_SWAPPED;
    }

    function extractAsciiTokens(bytes, maxTokens = 256) {
        const tokens = [];
        let cur = '';
        for (let i = 0; i < bytes.length && tokens.length < maxTokens; i++) {
            const c = bytes[i];
            if (c >= 32 && c <= 126) {
                cur += String.fromCharCode(c);
            } else {
                if (cur.length >= 4) tokens.push(cur);
                cur = '';
            }
        }
        if (cur.length >= 4 && tokens.length < maxTokens) tokens.push(cur);
        return tokens;
    }

    function inspectUAsset(rawInput, fileName = 'niagara_system') {
        const bytes = toUint8Array(rawInput);
        if (!bytes || bytes.length < 24) {
            throw new Error('UE5 .uasset binary is too short');
        }
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const tag = view.getUint32(0, true);
        if (tag !== PACKAGE_FILE_TAG && tag !== PACKAGE_FILE_TAG_SWAPPED) {
            throw new Error(`Invalid UE5 .uasset package tag: 0x${tag.toString(16)}`);
        }
        const littleEndian = tag === PACKAGE_FILE_TAG;
        const legacyFileVersion = view.getInt32(4, littleEndian);
        const tokens = extractAsciiTokens(bytes, 512);
        const hasRibbon = tokens.some(t => /NiagaraRibbonRendererProperties/i.test(t));
        const hasMesh = tokens.some(t => /NiagaraMeshRendererProperties/i.test(t));
        const hasLight = tokens.some(t => /NiagaraLightRendererProperties/i.test(t));
        const hasGpuSim = tokens.some(t => /GPUComputeSim|SimTarget/i.test(t));
        const emitterNames = tokens
            .filter(t => /^NE_[A-Za-z0-9_]+$|Emitter_[A-Za-z0-9_]+$/i.test(t))
            .slice(0, 8);

        return {
            assetName: String(fileName).replace(/\.uasset$/i, ''),
            legacyFileVersion,
            byteLength: bytes.length,
            hasRibbon,
            hasMesh,
            hasLight,
            hasGpuSim,
            emitterNames: emitterNames.length ? emitterNames : ['niagara_main']
        };
    }

    function toLumenFxJson(rawInput, assetName = 'niagara_system') {
        const info = inspectUAsset(rawInput, assetName);
        const materials = {
            niagara_default: {
                fragment_shader: 'lumenfx:core/color',
                blend: 'additive',
                depth_test: true,
                depth_write: false,
                hdr: true,
                emissive_scale: 1.5
            }
        };
        const emitters = info.emitterNames.map((name, idx) => ({
            name,
            renderer: (idx === 0 && info.hasRibbon) ? 'ribbon' : ((idx === 0 && info.hasMesh) ? 'mesh' : 'sprite'),
            material: 'niagara_default',
            integrator: 'niagara',
            gpu_driven: info.hasGpuSim,
            duration: 3.0,
            loop: true,
            max_particles: info.hasGpuSim ? 512 : 128,
            rate: 30.0,
            lifetime: 1.2,
            width: 0.35,
            height: 0.35,
            color: [0.4, 0.85, 1.0, 1.0]
        }));
        if (info.hasLight) {
            emitters.push({
                name: `${info.assetName}_light`,
                renderer: 'light',
                material: '',
                integrator: 'niagara',
                duration: 3.0,
                loop: true,
                max_particles: 8,
                rate: 2.0,
                lifetime: 1.2,
                width: 1.0,
                height: 1.0,
                color: [1.0, 0.9, 0.7, 1.0]
            });
        }
        return {
            format_version: 1,
            materials,
            emitters,
            unreal_metadata: {
                asset_name: info.assetName,
                legacy_file_version: info.legacyFileVersion,
                gpu_sim: info.hasGpuSim
            }
        };
    }

    function registerFormat() {
        return FormatRegistry.register({
            id: 'unreal_uasset',
            label: 'Unreal Niagara (.uasset)',
            extensions: ['uasset'],
            canParse,
            inspectUAsset,
            toLumenFxJson
        });
    }

    return {canParse, inspectUAsset, toLumenFxJson, registerFormat};
})();
