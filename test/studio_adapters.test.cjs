const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const distFile = path.join(__dirname, '..', 'dist', 'particlecue_studio.js');
assert.ok(fs.existsSync(distFile), 'dist/particlecue_studio.js must be built before running tests');

const code = fs.readFileSync(distFile, 'utf8');
let registeredPlugin = null;

const sandbox = {
    console,
    Buffer,
    Uint8Array,
    DataView,
    ArrayBuffer,
    TextDecoder,
    TextEncoder,
    Math,
    JSON,
    Date,
    Map,
    Set,
    WeakMap,
    Promise,
    Error,
    RegExp,
    Object,
    Array,
    String,
    Number,
    Boolean,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    require,
    globalThis: null,
    Plugin: {
        register(id, def) {
            registeredPlugin = {id, def};
        }
    },
    Action: class { delete() {} },
    Toggle: class { delete() {} },
    Panel: class { delete() {} },
    MenuBar: { addAction() {}, menus: {} },
    Blockbench: { on() {}, removeListener() {}, showQuickMessage() {}, isWeb: false }
};
sandbox.globalThis = sandbox;
vm.runInNewContext(code, sandbox, {filename: 'particlecue_studio.js'});

assert.ok(registeredPlugin, 'Plugin.register must be invoked');
assert.equal(registeredPlugin.def.version, '1.1.0');
registeredPlugin.def.onload();

const api = sandbox.ParticleCueStudio;
assert.ok(api, 'globalThis.ParticleCueStudio must be exposed');
assert.equal(api.version, '1.1.0');

// 1. Vibrant Visuals .texture_set.json round-trip & LumenFX material bridge
{
    const sample = JSON.stringify({
        format_version: '1.21.30',
        'minecraft:texture_set': {
            color: 'spark_albedo',
            metalness_emissive_roughness_subsurface: [128, 255, 64, 32],
            normal: 'spark_normal'
        }
    });
    assert.ok(api.VibrantTextureSetAdapter.canParse(sample, 'spark.texture_set.json'));
    const parsed = api.VibrantTextureSetAdapter.parseTextureSet(sample);
    assert.equal(parsed.color.texture, 'spark_albedo');
    assert.ok(parsed.emissive > 0.99);
    assert.ok(parsed.metalness > 0.49 && parsed.metalness < 0.51);
    assert.ok(parsed.subsurface > 0.12 && parsed.subsurface < 0.13);

    const mat = api.VibrantTextureSetAdapter.applyToLumenFxMaterial({blend: 'additive'}, parsed, 'demo');
    assert.equal(mat.textures.Sampler0, 'demo:textures/particle/spark_albedo.png');
    assert.equal(mat.textures.LfxVibrantNormal, 'demo:textures/particle/spark_normal.png');
    assert.equal(mat.hdr, true);
    assert.ok(mat.parameters[1] > 3.5);

    const exported = api.VibrantTextureSetAdapter.exportTextureSetJson({
        color: 'spark_albedo',
        metalness: 0.5,
        emissive: 1.0,
        roughness: 0.25,
        subsurface: 0.125,
        normal: 'spark_normal'
    });
    assert.equal(exported['minecraft:texture_set'].normal, 'spark_normal');
    assert.equal(exported['minecraft:texture_set'].metalness_emissive_roughness_subsurface.length, 4);
}

// 2. UE5 .uasset Niagara adapter
{
    const header = Buffer.alloc(32);
    header.writeUInt32LE(0x9e2a83c1, 0);
    header.writeInt32LE(-8, 4);
    const body = Buffer.from('\0NiagaraRibbonRendererProperties\0NiagaraLightRendererProperties\0GPUComputeSim\0NE_ArcBeam\0', 'ascii');
    const uasset = Buffer.concat([header, body]);
    assert.ok(api.UnrealUAssetAdapter.canParse(uasset, 'NS_ArcBeam.uasset'));
    const out = api.UnrealUAssetAdapter.toLumenFxJson(uasset, 'NS_ArcBeam');
    assert.equal(out.format_version, 1);
    assert.equal(api.LumenFxSchema.detectOriginKind(out), 'ue_niagara');
    assert.equal(out.emitters[0].name, 'NE_ArcBeam');
    assert.equal(out.emitters[0].renderer, 'ribbon');
    assert.equal(out.emitters[0].gpu_driven, true);
    assert.ok(out.emitters.some(e => e.renderer === 'light'));
}

// 3. Effekseer .efkefc (SKFE 1610) + .efk (SKFE 1) binary adapter
{
    const efkFixtureDir = 'E:\\.aaabackup\\智能体产物\\测试文件\\LumenFX\\runtime-retest-034-96d3fe4\\fixture\\effekseer';
    const efkefcPath = path.join(efkFixtureDir, 'laser_efke.efkefc');
    const efkPath = path.join(efkFixtureDir, 'laser_skfe.efk');
    if (fs.existsSync(efkefcPath) && fs.existsSync(efkPath)) {
        const efkefcBytes = fs.readFileSync(efkefcPath);
        assert.ok(api.EffekseerAdapter.canParse(efkefcBytes, efkefcPath));
        const mapped1610 = api.EffekseerAdapter.toLumenFxJson(efkefcBytes, 'laser_efke');
        assert.equal(mapped1610.effekseer_metadata.binary_version, 1610);
        assert.equal(mapped1610.emitters.length, 5);
        assert.equal(mapped1610.materials.efk_mat_0.textures.Sampler0, 'lumenfx:texture/lasermain01.png');
        assert.equal(mapped1610.materials.efk_mat_0.blend, 'additive');
        assert.equal(api.LumenFxSchema.detectOriginKind(mapped1610), 'effekseer');

        const efkBytes = fs.readFileSync(efkPath);
        const mappedSkfe1 = api.EffekseerAdapter.toLumenFxJson(efkBytes, 'laser_skfe');
        assert.equal(mappedSkfe1.effekseer_metadata.binary_version, 1);
        assert.equal(mappedSkfe1.emitters.length, 5);
        assert.equal(mappedSkfe1.materials.efk_mat_0.textures.Sampler0, 'lumenfx:texture/lasermain01.png');
        assert.equal(mappedSkfe1.materials.efk_mat_0.blend, 'additive');
    }
}

// 4. Minecraft Resource Pack Live Sync
{
    const tmpBase = fs.existsSync('E:\\.aaabackup\\智能体产物\\临时文件')
        ? 'E:\\.aaabackup\\智能体产物\\临时文件'
        : os.tmpdir();
    const tmpPack = fs.mkdtempSync(path.join(tmpBase, 'pc-studio-sync-'));
    try {
        api.MinecraftLiveSync.configure({enabled: true, packRoot: tmpPack, namespace: 'studio_qa'});
        const res = api.MinecraftLiveSync.syncEffectToPack({format_version: 1, materials: {}, emitters: []}, 'Arcane/Spark');
        assert.equal(res.effectId, 'studio_qa:arcane/spark');
        assert.ok(fs.existsSync(res.mcmetaPath));
        assert.ok(fs.existsSync(res.targetPath));
        const written = JSON.parse(fs.readFileSync(res.targetPath, 'utf8'));
        assert.equal(written.format_version, 1);
    } finally {
        fs.rmSync(tmpPack, {recursive: true, force: true});
    }
}

registeredPlugin.def.onunload();
console.log('ParticleCue Studio v1.1.0 adapter & live-sync tests PASSED');
