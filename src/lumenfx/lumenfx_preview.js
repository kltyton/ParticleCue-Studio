const LumenFxPreview = (() => {
    const SCALE = 16; // 1 Minecraft block = 16 Blockbench units
    const INV_SCALE = 1 / SCALE;
    const projectStates = new Map(); // projectId -> { assets: Map<assetKey, AssetState>, instances: Map<instKey, InstanceState> }
    let rootGroup = null;
    let whiteFallbackTex = null;
    const shaderCompileVerdicts = new Map(); // cacheKey -> { ok: boolean, error?: string }

    function getProjectId(project) {
        const p = project || (typeof Project !== 'undefined' ? Project : null);
        return p ? (p.uuid || '__default__') : '__none__';
    }

    function ensureRoot() {
        if (typeof THREE === 'undefined' || typeof Canvas === 'undefined' || !Canvas?.scene) return null;
        if (!rootGroup) {
            rootGroup = new THREE.Group();
            rootGroup.name = 'particlecue_lumenfx_space';
            rootGroup.no_export = true;
        }
        if (typeof Animator !== 'undefined' && Animator.open) {
            if (!rootGroup.parent) Canvas.scene.add(rootGroup);
        } else if (rootGroup.parent) {
            rootGroup.parent.remove(rootGroup);
        }
        return rootGroup;
    }

    function getWhiteTexture() {
        if (typeof THREE === 'undefined') return null;
        if (!whiteFallbackTex) {
            const data = new Uint8Array([255, 255, 255, 255]);
            whiteFallbackTex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
            whiteFallbackTex.flipY = false;
            whiteFallbackTex.needsUpdate = true;
        }
        return whiteFallbackTex;
    }

    function getProjectState(project, create = true) {
        const id = getProjectId(project);
        if (projectStates.has(id)) return projectStates.get(id);
        if (!create) return null;
        const st = {
            projectId: id,
            assets: new Map(),     // assetKey -> { json, hash, meta, textures, meshes, shaders, compiledShaders, shaderErrors }
            instances: new Map()   // instanceKey -> { group, assetKey, lastTime, particleCount }
        };
        projectStates.set(id, st);
        return st;
    }

    function createThreeTexture(srcUrl) {
        if (typeof THREE === 'undefined' || !srcUrl) return null;
        const img = new Image();
        const tex = new THREE.Texture(img);
        // Align with OpenGL / Minecraft DirectGlTextureCache: row 0 (image top) is v = 0
        tex.flipY = false;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.magFilter = THREE.LinearFilter;
        tex.minFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        img.onload = () => {
            tex.needsUpdate = true;
        };
        img.src = srcUrl;
        return tex;
    }

    function buildGeometryFromLfMesh(decoded) {
        if (!decoded || typeof THREE === 'undefined') return null;
        const geo = new THREE.BufferGeometry();
        const scaledPos = new Float32Array(decoded.positions.length);
        for (let i = 0; i < decoded.positions.length; i++) {
            scaledPos[i] = decoded.positions[i] * decoded.unitScale;
        }
        geo.setAttribute('position', new THREE.BufferAttribute(scaledPos, 3));
        if (decoded.normals && decoded.normals.length === scaledPos.length) {
            geo.setAttribute('normal', new THREE.BufferAttribute(decoded.normals, 3));
        }
        if (decoded.uv0 && decoded.uv0.length === decoded.vertices * 2) {
            geo.setAttribute('uv', new THREE.BufferAttribute(decoded.uv0, 2));
        }
        geo.setIndex(new THREE.BufferAttribute(decoded.indices, 1));
        if (!decoded.normals || decoded.normals.every(v => v === 0)) {
            geo.computeVertexNormals();
        }
        return geo;
    }

    function buildFallbackCrystalGeometry() {
        if (typeof THREE === 'undefined') return null;
        return new THREE.OctahedronGeometry(0.45, 0);
    }

    // ---- WebGL2 GLSL3 Shader Compilation & Preprocessing (DirectGlCustomMaterialCompiler parity) ----

    const COMMON_VERTEX_SHADER = `
uniform vec4 uTint;
uniform float uTime;
uniform vec4 uParams;
out vec2 vUv;
out vec4 vColor;
out vec3 vWorldPos;
out vec2 effectUV;
out vec2 effectUV1;
out vec2 effectNextUV;
out vec2 effectUnflippedUV;
out vec2 effectNextUnflippedUV;
out float effectSubImageLerp;
out vec4 effectColor;
out vec4 effectParticle;
out vec4 effectCustom;
out vec3 effectPosition;

void main() {
    vec4 bbWorld = modelMatrix * vec4(position, 1.0);
    vec3 mcWorld = bbWorld.xyz * ${INV_SCALE.toFixed(6)};
    vUv = uv;
    vColor = uTint;
    vWorldPos = mcWorld;
    effectUV = uv;
    effectUV1 = uv;
    effectNextUV = uv;
    effectUnflippedUV = uv;
    effectNextUnflippedUV = uv;
    effectSubImageLerp = 0.0;
    effectColor = uTint;
    effectParticle = vec4(0.0, 0.0, 1.0, 0.0);
    effectCustom = uParams;
    effectPosition = mcWorld;
    gl_Position = projectionMatrix * viewMatrix * bbWorld;
}
`;

    const DEFAULT_PARTICLE_FRAGMENT_SHADER = `
in vec2 vUv;
in vec4 vColor;
uniform sampler2D uTex;
uniform float uHdr;
uniform float uUseTex;
out vec4 fragColor;

void main() {
    vec4 sampled = uUseTex > 0.5 ? texture(uTex, vUv) : vec4(1.0);
    vec4 outCol = sampled * vColor;
    outCol.rgb *= clamp(uHdr, 1.0, 2.0);
    if (outCol.a <= 0.002) discard;
    fragColor = outCol;
}
`;

    function preprocessCustomFragmentShader(rawSource, matSpec) {
        let src = String(rawSource || '').replace(/\r\n/g, '\n');
        // Strip desktop GLSL #version directives (Three.js injects `#version 300 es` for GLSL3)
        src = src.replace(/^\s*#version[^\n]*\n?/gm, '');
        // Strip legacy layout(location = 0) on fragColor if present, keep valid GLSL ES 3.00
        src = src.replace(/^\s*#extension[^\n]*\n?/gm, '');

        const hasDecl = (regex) => regex.test(src);
        const header = [];

        if (!hasDecl(/\bin\s+vec2\s+vUv\b/)) header.push('in vec2 vUv;');
        if (!hasDecl(/\bin\s+vec4\s+vColor\b/)) header.push('in vec4 vColor;');
        if (!hasDecl(/\bin\s+vec3\s+vWorldPos\b/)) header.push('in vec3 vWorldPos;');
        if (!hasDecl(/\bin\s+vec2\s+effectUV\b/)) header.push('in vec2 effectUV;');
        if (!hasDecl(/\bin\s+vec2\s+effectUV1\b/)) header.push('in vec2 effectUV1;');
        if (!hasDecl(/\bin\s+vec2\s+effectNextUV\b/)) header.push('in vec2 effectNextUV;');
        if (!hasDecl(/\bin\s+vec2\s+effectUnflippedUV\b/)) header.push('in vec2 effectUnflippedUV;');
        if (!hasDecl(/\bin\s+vec2\s+effectNextUnflippedUV\b/)) header.push('in vec2 effectNextUnflippedUV;');
        if (!hasDecl(/\bin\s+float\s+effectSubImageLerp\b/)) header.push('in float effectSubImageLerp;');
        if (!hasDecl(/\bin\s+vec4\s+effectColor\b/)) header.push('in vec4 effectColor;');
        if (!hasDecl(/\bin\s+vec4\s+effectParticle\b/)) header.push('in vec4 effectParticle;');
        if (!hasDecl(/\bin\s+vec4\s+effectCustom\b/)) header.push('in vec4 effectCustom;');
        if (!hasDecl(/\bin\s+vec3\s+effectPosition\b/)) header.push('in vec3 effectPosition;');

        if (!hasDecl(/\buniform\s+sampler2D\s+uTex\b/)) header.push('uniform sampler2D uTex;');
        if (!hasDecl(/\buniform\s+sampler2D\s+uTex1\b/)) header.push('uniform sampler2D uTex1;');
        if (!hasDecl(/\buniform\s+sampler2D\s+uSceneDepth\b/)) header.push('uniform sampler2D uSceneDepth;');
        if (!hasDecl(/\buniform\s+sampler2D\s+uSceneColor\b/)) header.push('uniform sampler2D uSceneColor;');
        if (!hasDecl(/\buniform\s+float\s+uTime\b/)) header.push('uniform float uTime;');
        if (!hasDecl(/\buniform\s+float\s+uHdr\b/)) header.push('uniform float uHdr;');
        if (!hasDecl(/\buniform\s+float\s+uSoftFade\b/)) header.push('uniform float uSoftFade;');
        if (!hasDecl(/\buniform\s+vec2\s+uNearFar\b/)) header.push('uniform vec2 uNearFar;');
        if (!hasDecl(/\buniform\s+vec2\s+uInvViewport\b/)) header.push('uniform vec2 uInvViewport;');
        if (!hasDecl(/\buniform\s+vec4\s+uParams\b/)) header.push('uniform vec4 uParams;');
        if (!hasDecl(/\buniform\s+vec4\s+uTint\b/)) header.push('uniform vec4 uTint;');

        if (hasDecl(/\bSampler0\b/) && !hasDecl(/\buniform\s+sampler2D\s+Sampler0\b/)) {
            header.push('uniform sampler2D Sampler0;');
        }
        if (hasDecl(/\bSampler1\b/) && !hasDecl(/\buniform\s+sampler2D\s+Sampler1\b/)) {
            header.push('uniform sampler2D Sampler1;');
        }
        if (matSpec?.textures && typeof matSpec.textures === 'object') {
            for (const key of Object.keys(matSpec.textures)) {
                if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)
                    && key !== 'Sampler0' && key !== 'Sampler1' && key !== 'uTex' && key !== 'uTex1') {
                    const re = new RegExp(`\\buniform\\s+sampler2D\\s+${key}\\b`);
                    if (!hasDecl(re)) {
                        header.push(`uniform sampler2D ${key};`);
                    }
                }
            }
        }

        // Support 26.2-style EffectFrame UBO fields without requiring a WebGL UBO block
        if (hasDecl(/\blayout\s*\([^)]*\)\s*uniform\s+EffectFrame\b/) || hasDecl(/\buniform\s+EffectFrame\b/)) {
            src = src.replace(/(?:layout\s*\([^)]*\)\s*)?uniform\s+EffectFrame\s*\{[\s\S]*?\}\s*;/g, '');
        }
        if (hasDecl(/\bEffectClock\b/) && !hasDecl(/\b#define\s+EffectClock\b/)) {
            header.push('#define EffectClock vec4(uTime, 0.0, 0.0, 0.0)');
        }
        if (hasDecl(/\bMaterialParameters\b/) && !hasDecl(/\b#define\s+MaterialParameters\b/)) {
            header.push('#define MaterialParameters uParams');
        }

        if (!hasDecl(/\bout\s+vec4\s+fragColor\b/)) {
            header.push('out vec4 fragColor;');
        }
        if (!hasDecl(/\bfloat\s+lfx_linear_depth\s*\(/)) {
            header.push(`float lfx_linear_depth(float d) {
    float z = d * 2.0 - 1.0;
    return (2.0 * uNearFar.x * uNearFar.y) / max(uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x), 0.0001);
}`);
        }
        if (!hasDecl(/\bfloat\s+lfx_soft_particle_alpha\s*\(/)) {
            header.push(`float lfx_soft_particle_alpha() {
    return 1.0;
}`);
        }

        return `${header.join('\n')}\n${src}`;
    }

    function getActiveRenderer() {
        if (typeof Preview !== 'undefined') {
            if (Preview.selected?.renderer) return Preview.selected.renderer;
            if (Array.isArray(Preview.all)) {
                for (const pv of Preview.all) {
                    if (pv?.renderer) return pv.renderer;
                }
            }
        }
        if (typeof Canvas !== 'undefined' && Canvas?.renderer) return Canvas.renderer;
        return null;
    }

    function probeWebGL2ShaderCompile(cacheKey, fragBody) {
        if (shaderCompileVerdicts.has(cacheKey)) {
            return shaderCompileVerdicts.get(cacheKey);
        }
        const renderer = getActiveRenderer();
        const gl = renderer && typeof renderer.getContext === 'function' ? renderer.getContext() : null;
        if (!gl || typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext)) {
            const fallback = {ok: false, error: 'WebGL2 context unavailable'};
            shaderCompileVerdicts.set(cacheKey, fallback);
            return fallback;
        }
        const fullFrag = `#version 300 es\nprecision highp float;\nprecision highp int;\n${fragBody}`;
        const shader = gl.createShader(gl.FRAGMENT_SHADER);
        if (!shader) {
            const res = {ok: false, error: 'gl.createShader returned null'};
            shaderCompileVerdicts.set(cacheKey, res);
            return res;
        }
        gl.shaderSource(shader, fullFrag);
        gl.compileShader(shader);
        const ok = Boolean(gl.getShaderParameter(shader, gl.COMPILE_STATUS));
        const infoLog = ok ? '' : String(gl.getShaderInfoLog(shader) || 'Unknown GLSL compile error');
        gl.deleteShader(shader);
        const verdict = ok ? {ok: true} : {ok: false, error: infoLog.trim()};
        shaderCompileVerdicts.set(cacheKey, verdict);
        return verdict;
    }

    function applyBlendAndDepthState(mat, matSpec) {
        const blend = String(matSpec?.blend || 'alpha').toLowerCase();
        const isAdd = blend === 'additive' || blend === 'add';
        const isOpaque = blend === 'opaque';
        const isMultiply = blend === 'multiply' || blend === 'modulate';
        const isPremult = blend === 'premultiplied';
        const isSubtract = blend === 'subtract';
        const isRevSub = blend === 'reverse_subtract';

        mat.transparent = !isOpaque;
        mat.depthWrite = matSpec?.depth_write !== undefined ? Boolean(matSpec.depth_write) : isOpaque;
        mat.depthTest = matSpec?.depth_test !== undefined ? Boolean(matSpec.depth_test) : true;
        mat.side = matSpec?.cull ? THREE.FrontSide : THREE.DoubleSide;

        if (isOpaque) {
            mat.blending = THREE.NoBlending;
        } else if (isAdd) {
            mat.blending = THREE.AdditiveBlending;
        } else if (isMultiply) {
            mat.blending = THREE.MultiplyBlending;
        } else if (isPremult) {
            mat.blending = THREE.CustomBlending;
            mat.blendEquation = THREE.AddEquation;
            mat.blendSrc = THREE.OneFactor;
            mat.blendDst = THREE.OneMinusSrcAlphaFactor;
        } else if (isSubtract || isRevSub) {
            mat.blending = THREE.CustomBlending;
            mat.blendEquation = isRevSub ? THREE.ReverseSubtractEquation : THREE.SubtractEquation;
            mat.blendSrc = THREE.SrcAlphaFactor;
            mat.blendDst = THREE.OneFactor;
        } else {
            mat.blending = THREE.NormalBlending;
        }
        mat.userData.isAdd = isAdd;
        mat.userData.blend = blend;
        mat.userData.emissiveScale = Number(matSpec?.emissive_scale) || 1.0;
    }

    function resolveMaterialTextures(matSpec, record) {
        const white = getWhiteTexture();
        let tex0 = null;
        let tex1 = null;
        const extras = {};
        if (matSpec?.textures && typeof matSpec.textures === 'object') {
            const entries = Object.entries(matSpec.textures);
            if (matSpec.textures.Sampler0 && record.textures.has(matSpec.textures.Sampler0)) {
                tex0 = record.textures.get(matSpec.textures.Sampler0);
            } else if (entries.length > 0 && record.textures.has(entries[0][1])) {
                tex0 = record.textures.get(entries[0][1]);
            }
            if (matSpec.textures.Sampler1 && record.textures.has(matSpec.textures.Sampler1)) {
                tex1 = record.textures.get(matSpec.textures.Sampler1);
            } else if (entries.length > 1 && record.textures.has(entries[1][1])) {
                tex1 = record.textures.get(entries[1][1]);
            }
            for (const [k, ref] of entries) {
                extras[k] = (ref && record.textures.has(ref)) ? record.textures.get(ref) : white;
            }
        }
        return {
            tex0: tex0 || white,
            tex1: tex1 || white,
            hasTex0: Boolean(tex0),
            extras
        };
    }

    function createMaterialForSpec(matSpec, record, diffSec) {
        const white = getWhiteTexture();
        const {tex0, tex1, hasTex0, extras} = resolveMaterialTextures(matSpec, record);
        const shaderId = String(matSpec?.fragment_shader || 'lumenfx:core/effect').trim();
        const isCoreColor = shaderId === 'lumenfx:core/color';
        const isBuiltin = !shaderId || shaderId === 'lumenfx:core/effect' || isCoreColor;
        const inlineFrag = typeof matSpec?.custom_glsl_fragment === 'string' && matSpec.custom_glsl_fragment.trim()
            ? matSpec.custom_glsl_fragment
            : '';
        const customFragRaw = inlineFrag || (!isBuiltin ? (record.shaders.get(shaderId) || '') : '');
        const hdrScale = matSpec?.hdr ? Math.max(1.5, Number(matSpec?.emissive_scale) || 1.5) : 1.0;
        const pArr = Array.isArray(matSpec?.parameters) ? matSpec.parameters : [0, 0, 0, 0];
        const paramsVec = new THREE.Vector4(
            Number(pArr[0]) || 0,
            Number(pArr[1]) || 0,
            Number(pArr[2]) || 0,
            Number(pArr[3]) || 0
        );
        const glsl3 = THREE.GLSL3 || '300 es';

        const renderer = getActiveRenderer();
        const isWebGL2 = Boolean(renderer?.capabilities?.isWebGL2);

        if (isWebGL2 && customFragRaw) {
            const fragBody = preprocessCustomFragmentShader(customFragRaw, matSpec);
            const cacheKey = `${shaderId}::${Platform.sha256(fragBody)}`;
            const verdict = probeWebGL2ShaderCompile(cacheKey, fragBody);
            if (verdict.ok) {
                record.compiledShaders.add(shaderId || 'inline');
                const uniforms = {
                    uTex: {value: tex0},
                    uTex1: {value: tex1},
                    uSceneDepth: {value: white},
                    uSceneColor: {value: white},
                    Sampler0: {value: tex0},
                    Sampler1: {value: tex1},
                    uTime: {value: Number(diffSec) || 0},
                    uHdr: {value: hdrScale},
                    uSoftFade: {value: matSpec?.soft_particles ? (Number(matSpec?.soft_fade_distance) || 0.5) : 0},
                    uNearFar: {value: new THREE.Vector2(0.1, 1000.0)},
                    uInvViewport: {value: new THREE.Vector2(1 / 1280, 1 / 720)},
                    uParams: {value: paramsVec},
                    uTint: {value: new THREE.Vector4(1, 1, 1, 1)}
                };
                for (const [k, texVal] of Object.entries(extras)) {
                    if (!uniforms[k]) uniforms[k] = {value: texVal};
                }
                const mat = new THREE.ShaderMaterial({
                    glslVersion: glsl3,
                    vertexShader: COMMON_VERTEX_SHADER,
                    fragmentShader: fragBody,
                    uniforms
                });
                applyBlendAndDepthState(mat, matSpec);
                mat.userData.isShader = true;
                mat.userData.shaderId = shaderId || 'inline';
                return mat;
            }
            const errMsg = `${shaderId || 'inline'}: ${verdict.error || 'compile failed'}`;
            if (!record.shaderErrors.includes(errMsg)) {
                record.shaderErrors.push(errMsg);
            }
        }

        if (isWebGL2) {
            const mat = new THREE.ShaderMaterial({
                glslVersion: glsl3,
                vertexShader: COMMON_VERTEX_SHADER,
                fragmentShader: DEFAULT_PARTICLE_FRAGMENT_SHADER,
                uniforms: {
                    uTex: {value: isCoreColor ? white : tex0},
                    uUseTex: {value: (!isCoreColor && hasTex0) ? 1.0 : 0.0},
                    uTime: {value: Number(diffSec) || 0},
                    uHdr: {value: hdrScale},
                    uParams: {value: paramsVec},
                    uTint: {value: new THREE.Vector4(1, 1, 1, 1)}
                }
            });
            applyBlendAndDepthState(mat, matSpec);
            mat.userData.isShader = true;
            return mat;
        }

        // Legacy WebGL1 fallback
        const mat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            map: (!isCoreColor && hasTex0) ? tex0 : null,
            vertexColors: false
        });
        applyBlendAndDepthState(mat, matSpec);
        mat.userData.isShader = false;
        return mat;
    }

    function setMaterialTint(mat, r, g, b, a) {
        const clampedA = Math.max(0, Math.min(1, a));
        if (mat.userData?.isShader && mat.uniforms?.uTint) {
            mat.uniforms.uTint.value.set(r, g, b, clampedA);
        } else if (mat.color) {
            mat.color.setRGB(r, g, b);
            mat.opacity = clampedA;
        }
    }

    // ---- Soft Volumetric & Light Halo Shaders (eliminating hard primitive spheres/boxes) ----

    const LIGHT_HALO_VERT = `
out vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

    const LIGHT_HALO_FRAG = `
in vec2 vUv;
uniform vec4 uTint;
out vec4 fragColor;
void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float core = exp(-r2 * 10.0) * 0.85;
    float halo = exp(-r2 * 3.2) * 0.45 * smoothstep(1.0, 0.25, sqrt(r2));
    float intensity = (core + halo) * uTint.a;
    if (intensity < 0.005) discard;
    fragColor = vec4(uTint.rgb * intensity, clamp(intensity, 0.0, 1.0));
}
`;

    const VOLUME_FOG_VERT = `
out vec3 vLocalNorm;
void main() {
    vLocalNorm = position * 2.0; // BoxGeometry(1,1,1) -> [-1, 1]
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

    const VOLUME_FOG_FRAG = `
in vec3 vLocalNorm;
uniform vec4 uTint;
uniform float uTime;
out vec4 fragColor;
void main() {
    vec3 d = abs(vLocalNorm);
    float edgeFade = smoothstep(1.0, 0.35, max(d.x, max(d.y, d.z)));
    float radial = exp(-dot(vLocalNorm, vLocalNorm) * 1.45);
    float pulse = 0.88 + 0.12 * sin(vLocalNorm.y * 4.0 - uTime * 1.6);
    float alpha = clamp(edgeFade * radial * pulse * uTint.a, 0.0, 0.35);
    if (alpha < 0.004) discard;
    fragColor = vec4(uTint.rgb, alpha);
}
`;

    function registerOrUpdateAsset(project, assetKey, rawText, assetInfo = {}) {
        const meta = LumenFxSchema.inspect(rawText, assetInfo.filePath || assetKey, assetInfo.extraRoots || []);
        if (!meta) return null;
        const state = getProjectState(project, true);
        const hash = Platform.sha256(meta.rawText);
        const existing = state.assets.get(assetKey);
        if (existing && existing.hash === hash && existing.filePath === (assetInfo.filePath || existing.filePath || '')) {
            return existing;
        }

        if (existing) {
            disposeAssetRecord(state, assetKey);
        }

        const textures = new Map();
        const meshes = new Map();
        const shaders = new Map();
        const embeddedTextures = assetInfo.embeddedTextures || {};
        const embeddedMeshes = assetInfo.embeddedMeshes || {};
        const embeddedShaders = assetInfo.embeddedShaders || {};

        for (const t of meta.dependencies.textures) {
            const dataUrl = embeddedTextures[t.ref] || '';
            const src = dataUrl || (t.resolvedPath ? Platform.toFileUrl(t.resolvedPath) : '');
            if (src) {
                const tex = createThreeTexture(src);
                if (tex) textures.set(t.ref, tex);
            }
        }
        if (assetInfo.textureDataUrl && meta.textureRef && !textures.has(meta.textureRef)) {
            const tex = createThreeTexture(assetInfo.textureDataUrl);
            if (tex) textures.set(meta.textureRef, tex);
        }

        for (const s of meta.dependencies.shaders) {
            let shaderSrc = typeof embeddedShaders[s.ref] === 'string' ? embeddedShaders[s.ref] : '';
            if (!shaderSrc && s.resolvedPath && Platform.fileExists(s.resolvedPath)) {
                shaderSrc = Platform.readTextFile(s.resolvedPath) || '';
            }
            if (shaderSrc) {
                shaders.set(s.ref, shaderSrc);
            }
        }

        for (const m of meta.dependencies.meshes) {
            let bytes = null;
            if (embeddedMeshes[m.ref]) {
                bytes = Platform.base64ToUint8Array(embeddedMeshes[m.ref]);
            } else if (m.lfmeshPath && Platform.fileExists(m.lfmeshPath)) {
                bytes = Platform.readBinaryFile(m.lfmeshPath);
            } else if (m.manifestPath && Platform.fileExists(m.manifestPath)) {
                const mText = Platform.readTextFile(m.manifestPath);
                const mJson = LumenFxSchema.safeParseJson(mText);
                const geomRef = mJson?.lods?.[0]?.geometry;
                if (geomRef) {
                    const lfPath = LumenFxSchema.resolveResourceOnDisk(geomRef, m.manifestPath, 'lumenfx/meshes', '.lfmesh');
                    if (lfPath) bytes = Platform.readBinaryFile(lfPath);
                }
            }
            if (bytes) {
                const decoded = LumenFxSchema.decodeLfMesh(bytes);
                const geo = buildGeometryFromLfMesh(decoded);
                if (geo) meshes.set(m.ref, geo);
            }
        }

        const record = {
            assetKey,
            filePath: assetInfo.filePath || '',
            meta,
            json: meta.json,
            rawText: meta.rawText,
            hash,
            textures,
            meshes,
            shaders,
            compiledShaders: new Set(),
            shaderErrors: []
        };
        state.assets.set(assetKey, record);
        return record;
    }

    // ---- Unity/LumenFX Emitter Shape + Quaternion Transform & Step-Wise Motion Integration ----

    function parseUnityQuat(shape) {
        const q = shape?.unity?.rotation;
        if (!Array.isArray(q) || q.length < 4) return null;
        const qx = Number(q[0]) || 0;
        const qy = Number(q[1]) || 0;
        const qz = Number(q[2]) || 0;
        const qw = Number(q[3]);
        const safeW = Number.isFinite(qw) ? qw : 1;
        if (Math.abs(qx) < 1e-6 && Math.abs(qy) < 1e-6 && Math.abs(qz) < 1e-6 && Math.abs(safeW - 1) < 1e-6) {
            return null;
        }
        return new THREE.Quaternion(qx, qy, qz, safeW).normalize();
    }

    function rotateVecByQuat(vec, quat) {
        if (!quat) return vec;
        const v = new THREE.Vector3(vec[0], vec[1], vec[2]).applyQuaternion(quat);
        return [v.x, v.y, v.z];
    }

    function sampleEmitterShapeAndDir(shape, seed) {
        const type = String(shape?.type || 'point').toLowerCase();
        const sz = Array.isArray(shape?.size) ? shape.size : [0.2, 0.2, 0.2];
        const rx = LumenFxSchema.hashUnit(seed * 7 + 1) * 2 - 1;
        const ry = LumenFxSchema.hashUnit(seed * 13 + 3) * 2 - 1;
        const rz = LumenFxSchema.hashUnit(seed * 19 + 5) * 2 - 1;
        let ox = 0, oy = 0, oz = 0;
        let dx = 0, dy = 1, dz = 0;

        if (type === 'box') {
            ox = rx * (Number(sz[0]) || 0) * 0.5;
            oy = ry * (Number(sz[1]) || 0) * 0.5;
            oz = rz * (Number(sz[2]) || 0) * 0.5;
            const len = Math.hypot(ox, oy, oz);
            if (len > 1e-5) { dx = ox / len; dy = oy / len; dz = oz / len; }
        } else if (type === 'sphere' || type === 'hemisphere') {
            const sy = type === 'hemisphere' ? Math.abs(ry) : ry;
            const len = Math.hypot(rx, sy, rz) || 1;
            const radius = Number(shape?.radius) || Number(sz[0]) || 0.2;
            const r = shape?.surface ? 1 : Math.cbrt(LumenFxSchema.hashUnit(seed * 29 + 7));
            dx = rx / len; dy = sy / len; dz = rz / len;
            ox = dx * r * radius;
            oy = dy * r * (Number(sz[1]) || radius);
            oz = dz * r * (Number(sz[2]) || radius);
        } else if (type === 'circle' || type === 'ring' || type === 'donut') {
            const angle = LumenFxSchema.hashUnit(seed * 37 + 9) * Math.PI * 2;
            const radius = Number(shape?.radius) || Number(sz[0]) || 0.5;
            const r = shape?.surface ? radius : Math.sqrt(LumenFxSchema.hashUnit(seed * 41 + 11)) * radius;
            dx = Math.cos(angle); dy = 0; dz = Math.sin(angle);
            ox = dx * r;
            oy = 0;
            oz = dz * r;
        } else if (type === 'cylinder') {
            const angle = LumenFxSchema.hashUnit(seed * 37 + 9) * Math.PI * 2;
            const radius = Number(shape?.radius) || Number(sz[0]) || 0.3;
            const r = shape?.surface ? radius : Math.sqrt(LumenFxSchema.hashUnit(seed * 41 + 11)) * radius;
            dx = Math.cos(angle); dy = 0; dz = Math.sin(angle);
            ox = dx * r;
            oy = ry * (Number(sz[1]) || 0.3) * 0.5;
            oz = dz * r;
        } else if (type === 'cone') {
            const angle = LumenFxSchema.hashUnit(seed * 37 + 9) * Math.PI * 2;
            const radius = Number(shape?.radius) || Number(sz[0]) || 0.3;
            const r = Math.sqrt(LumenFxSchema.hashUnit(seed * 41 + 11)) * radius;
            const coneAngleRad = ((Number(shape?.angle) || 25) * Math.PI) / 180;
            ox = Math.cos(angle) * r;
            oy = LumenFxSchema.hashUnit(seed * 43 + 13) * (Number(sz[1]) || 0.2);
            oz = Math.sin(angle) * r;
            const sinA = Math.sin(coneAngleRad);
            dx = Math.cos(angle) * sinA;
            dy = Math.cos(coneAngleRad);
            dz = Math.sin(angle) * sinA;
        } else {
            const len = Math.hypot(rx, ry, rz) || 1;
            dx = rx / len; dy = ry / len; dz = rz / len;
        }

        const shapeQuat = parseUnityQuat(shape);
        let offset = rotateVecByQuat([ox, oy, oz], shapeQuat);
        let dir = rotateVecByQuat([dx, dy, dz], shapeQuat);

        if (Array.isArray(shape?.unity?.position)) {
            offset[0] += Number(shape.unity.position[0]) || 0;
            offset[1] += Number(shape.unity.position[1]) || 0;
            offset[2] += Number(shape.unity.position[2]) || 0;
        }
        return {offset, dir, shapeQuat};
    }

    function buildDeterministicParticles(emSpec, diffSec, baseSeed) {
        const delay = Math.max(0, Number(emSpec.delay) || 0);
        const simSpeed = Number(emSpec.simulation_speed) > 0 ? Number(emSpec.simulation_speed) : 1.0;
        const t = (diffSec - delay) * simSpeed;
        if (t < 0) return [];
        const duration = Math.max(0.05, Number(emSpec.duration) || 2.0);
        const loop = emSpec.loop !== false;
        const maxParticles = Math.min(256, Math.max(1, Number(emSpec.max_particles) || 64));
        const cycleNorm = loop ? ((t % duration) / duration) : Math.min(1, t / duration);
        const rate = Math.max(0, LumenFxSchema.evalScalarCurve(emSpec.rate, cycleNorm, baseSeed + 1, 0));

        // Estimate max lifetime window so looping bursts only generate relevant cycles
        const estLifeMax = Math.max(0.5, LumenFxSchema.evalScalarCurve(emSpec.lifetime, 1, baseSeed + 2, 2.0) * 1.5);
        const minSpawnTime = Math.max(0, t - estLifeMax);

        const spawns = [];
        // Bursts (now properly repeating across loop cycles, matching UnityEmitterRuntime!)
        if (Array.isArray(emSpec.bursts)) {
            const firstLoop = loop ? Math.max(0, Math.floor(minSpawnTime / duration)) : 0;
            const lastLoop = loop ? Math.floor(t / duration) : 0;
            emSpec.bursts.forEach((b, bi) => {
                const bt = Math.max(0, Number(b.time) || 0);
                const cycles = Math.max(1, Number(b.cycles) || 1);
                const interval = Math.max(0.05, Number(b.interval) || duration);
                for (let loopIdx = firstLoop; loopIdx <= lastLoop; loopIdx++) {
                    const loopBase = loopIdx * duration;
                    const count = Math.max(0, Math.round(LumenFxSchema.evalScalarCurve(
                        {min: b.min ?? b.count ?? 1, max: b.max ?? b.count ?? 1},
                        0,
                        baseSeed + bi * 53 + loopIdx * 197,
                        1
                    )));
                    for (let c = 0; c < cycles; c++) {
                        const spawnTime = loopBase + bt + c * interval;
                        if (spawnTime <= t && spawnTime >= minSpawnTime - 0.001) {
                            for (let k = 0; k < count; k++) {
                                spawns.push({
                                    spawnTime,
                                    seed: baseSeed + bi * 1009 + loopIdx * 4099 + c * 131 + k * 17
                                });
                            }
                        }
                    }
                }
            });
        }

        // Continuous rate
        if (rate > 0) {
            const activeSpan = loop ? t : Math.min(t, duration);
            const dt = 1 / rate;
            const startIdx = Math.max(0, Math.floor(minSpawnTime * rate));
            const endIdx = Math.floor(activeSpan * rate);
            const cappedStart = Math.max(startIdx, endIdx - maxParticles * 3);
            for (let i = cappedStart; i <= endIdx; i++) {
                const spawnTime = i * dt;
                if (spawnTime <= activeSpan) {
                    spawns.push({spawnTime, seed: baseSeed + 5003 + i * 29});
                }
            }
        }

        // Niagara fallback when explicit rate/bursts are encoded in compiled program
        if (!spawns.length && emSpec.renderer !== 'beam' && t >= 0) {
            const fallbackCount = Math.min(12, maxParticles);
            for (let i = 0; i < fallbackCount; i++) {
                spawns.push({spawnTime: (i / fallbackCount) * Math.min(t, 0.5), seed: baseSeed + 9001 + i * 31});
            }
        }

        const hasForceOverLife = Array.isArray(emSpec.force_over_life);
        const hasVelOverLife = Array.isArray(emSpec.velocity_over_life);
        const baseAcc = Array.isArray(emSpec.acceleration) ? emSpec.acceleration.map(n => Number(n) || 0) : [0, 0, 0];
        const noiseStr = Array.isArray(emSpec.noise_strength) ? emSpec.noise_strength.map(n => Number(n) || 0) : [0, 0, 0];
        const hasNoise = noiseStr[0] !== 0 || noiseStr[1] !== 0 || noiseStr[2] !== 0;
        const noiseFreq = Number(emSpec.noise_frequency) || 1.0;

        const alive = [];
        for (const sp of spawns) {
            const spawnCycleNorm = loop ? ((sp.spawnTime % duration) / duration) : Math.min(1, sp.spawnTime / duration);
            const life = Math.max(0.02, LumenFxSchema.evalScalarCurve(emSpec.lifetime, spawnCycleNorm, sp.seed + 3, 1.0));
            const age = t - sp.spawnTime;
            if (age < 0 || age > life) continue;
            const normAge = Math.max(0, Math.min(1, age / life));
            const sampled = sampleEmitterShapeAndDir(emSpec.shape, sp.seed);

            // Initial velocity (matching UnityEmitterRuntime: worldDir * speed + randVel)
            const speed = LumenFxSchema.evalScalarCurve(emSpec.start_speed, spawnCycleNorm, sp.seed + 14, 0);
            let dir = sampled.dir;
            if (Array.isArray(emSpec.start_direction)) {
                const dx = Number(emSpec.start_direction[0]) || 0;
                const dy = Number(emSpec.start_direction[1]) || 0;
                const dz = Number(emSpec.start_direction[2]) || 0;
                const l = Math.hypot(dx, dy, dz) || 1;
                dir = rotateVecByQuat([dx / l, dy / l, dz / l], sampled.shapeQuat);
            }
            let vx = dir[0] * speed;
            let vy = dir[1] * speed;
            let vz = dir[2] * speed;
            if (Array.isArray(emSpec.velocity_min) && Array.isArray(emSpec.velocity_max)) {
                vx += LumenFxSchema.evalScalarCurve({min: emSpec.velocity_min[0], max: emSpec.velocity_max[0]}, 0, sp.seed + 11, 0);
                vy += LumenFxSchema.evalScalarCurve({min: emSpec.velocity_min[1], max: emSpec.velocity_max[1]}, 0, sp.seed + 12, 0);
                vz += LumenFxSchema.evalScalarCurve({min: emSpec.velocity_min[2], max: emSpec.velocity_max[2]}, 0, sp.seed + 13, 0);
            }

            // Step-wise deterministic Euler integration (matching UnityEmitterRuntime.step!)
            let px = sampled.offset[0];
            let py = sampled.offset[1];
            let pz = sampled.offset[2];
            let instVx = vx;
            let instVy = vy;
            let instVz = vz;

            if (age > 1e-5) {
                const steps = (hasForceOverLife || hasVelOverLife || hasNoise || emSpec.drag !== undefined)
                    ? Math.min(28, Math.max(6, Math.ceil(age * 20)))
                    : 1;
                const stepDt = age / steps;
                for (let s = 0; s < steps; s++) {
                    const u = (s + 0.5) / steps * normAge;
                    const fol = hasForceOverLife ? LumenFxSchema.evalVec3Curve(emSpec.force_over_life, u, sp.seed + 21) : [0, 0, 0];
                    let fx = baseAcc[0] + fol[0];
                    let fy = baseAcc[1] + fol[1];
                    let fz = baseAcc[2] + fol[2];
                    if (hasNoise) {
                        const phase = (sp.spawnTime + (s + 0.5) * stepDt) * noiseFreq;
                        fx += Math.sin(py * noiseFreq + phase) * noiseStr[0];
                        fy += Math.cos(pz * noiseFreq + phase * 1.13) * noiseStr[1];
                        fz += Math.sin(px * noiseFreq - phase * 0.91) * noiseStr[2];
                    }
                    vx += fx * stepDt;
                    vy += fy * stepDt;
                    vz += fz * stepDt;
                    const dragVal = Math.max(0, LumenFxSchema.evalScalarCurve(emSpec.drag, u, sp.seed + 29, 0));
                    if (dragVal > 0) {
                        const damp = Math.max(0, 1 - dragVal * stepDt);
                        vx *= damp;
                        vy *= damp;
                        vz *= damp;
                    }
                    const addVel = hasVelOverLife ? LumenFxSchema.evalVec3Curve(emSpec.velocity_over_life, u, sp.seed + 25) : [0, 0, 0];
                    instVx = vx + addVel[0];
                    instVy = vy + addVel[1];
                    instVz = vz + addVel[2];
                    px += instVx * stepDt;
                    py += instVy * stepDt;
                    pz += instVz * stepDt;
                    if (emSpec.collision?.enabled && py < 0) {
                        const bounce = Math.max(0, Math.min(1, Number(emSpec.collision.bounce) || 0.5));
                        const damp = Math.max(0, 1 - (Number(emSpec.collision.dampen) || 0));
                        py = 0;
                        vy = Math.abs(vy) * bounce;
                        vx *= damp;
                        vz *= damp;
                    }
                }
            }

            const sizeMul = LumenFxSchema.evalScalarCurve(emSpec.size_over_life, normAge, sp.seed + 31, 1);
            const startW = LumenFxSchema.evalScalarCurve(emSpec.width, spawnCycleNorm, sp.seed + 32, 0.25);
            const startH = LumenFxSchema.evalScalarCurve(emSpec.height, spawnCycleNorm, sp.seed + 33, startW);
            const width = Math.max(0.005, startW * sizeMul);
            const height = Math.max(0.005, startH * sizeMul);
            const baseRot = LumenFxSchema.evalScalarCurve(emSpec.rotation, spawnCycleNorm, sp.seed + 34, 0);
            const angVel = LumenFxSchema.evalScalarCurve(emSpec.angular_velocity, spawnCycleNorm, sp.seed + 35, 0);

            const colorSpec = emSpec.color_over_life !== undefined ? emSpec.color_over_life : emSpec.color;
            const colOverLife = LumenFxSchema.evalColorCurve(colorSpec, normAge, sp.seed + 36);
            const startCol = emSpec.start_color !== undefined
                ? LumenFxSchema.evalColorCurve(emSpec.start_color, spawnCycleNorm, sp.seed + 37)
                : [1, 1, 1, 1];
            const emTint = Array.isArray(emSpec.tint) ? emSpec.tint : [1, 1, 1, 1];
            const color = [
                colOverLife[0] * startCol[0] * (Number(emTint[0]) ?? 1),
                colOverLife[1] * startCol[1] * (Number(emTint[1]) ?? 1),
                colOverLife[2] * startCol[2] * (Number(emTint[2]) ?? 1),
                colOverLife[3] * startCol[3] * (Number(emTint[3]) ?? 1)
            ];

            alive.push({
                age, life, normAge,
                px, py, pz,
                vx: instVx, vy: instVy, vz: instVz,
                width, height,
                rotation: baseRot + angVel * age,
                color,
                seed: sp.seed
            });
            if (alive.length >= maxParticles) break;
        }
        return alive;
    }

    function disposeInstance(inst) {
        if (!inst) return;
        if (inst.group?.parent) inst.group.parent.remove(inst.group);
        inst.group?.traverse?.(obj => {
            if (obj.geometry && !obj.userData?.sharedGeometry) {
                try { obj.geometry.dispose(); } catch (_err) {}
            }
            if (obj.material) {
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                for (const m of mats) {
                    try { m.dispose(); } catch (_err) {}
                }
            }
        });
    }

    function disposeAssetRecord(state, assetKey) {
        const rec = state.assets.get(assetKey);
        if (!rec) return;
        for (const [instKey, inst] of state.instances.entries()) {
            if (inst.assetKey === assetKey) {
                disposeInstance(inst);
                state.instances.delete(instKey);
            }
        }
        for (const tex of rec.textures.values()) {
            try { tex.dispose(); } catch (_err) {}
        }
        for (const geo of rec.meshes.values()) {
            try { geo.dispose(); } catch (_err) {}
        }
        state.assets.delete(assetKey);
    }

    function setOpenGlPlaneUvs(geo, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
        // Three.js PlaneGeometry vertices: 0=top-left, 1=top-right, 2=bottom-left, 3=bottom-right.
        // OpenGL / LumenFX convention (tex.flipY = false): v = v0 at top, v = v1 at bottom.
        const uvAttr = geo.getAttribute('uv');
        if (uvAttr && uvAttr.array.length >= 8) {
            uvAttr.array[0] = u0; uvAttr.array[1] = v0;
            uvAttr.array[2] = u1; uvAttr.array[3] = v0;
            uvAttr.array[4] = u0; uvAttr.array[5] = v1;
            uvAttr.array[6] = u1; uvAttr.array[7] = v1;
            uvAttr.needsUpdate = true;
        }
    }

    function renderInstanceAtTime(project, instanceKey, assetKey, diffSec, hostPose, scriptDirectives) {
        const root = ensureRoot();
        if (!root || typeof THREE === 'undefined') return 0;
        const state = getProjectState(project, false);
        if (!state) return 0;
        const record = state.assets.get(assetKey);
        if (!record) return 0;

        // Clean rebuild of instance meshes at deterministic diffSec (zero scrub-back drift, zero leak)
        const prev = state.instances.get(instanceKey);
        if (prev) {
            disposeInstance(prev);
            state.instances.delete(instanceKey);
        }

        if (diffSec < 0 || scriptDirectives?.stop) return 0;

        const group = new THREE.Group();
        group.name = `lumenfx_${instanceKey}`;
        group.position.copy(hostPose.position);
        if (scriptDirectives?.offset) {
            group.position.x += (scriptDirectives.offset[0] || 0) * SCALE;
            group.position.y += (scriptDirectives.offset[1] || 0) * SCALE;
            group.position.z += (scriptDirectives.offset[2] || 0) * SCALE;
        }
        if (scriptDirectives?.rotate !== false && hostPose.quaternion) {
            group.quaternion.copy(hostPose.quaternion);
        }
        const uniformScale = (scriptDirectives?.scale || 1.0) * SCALE;
        group.scale.set(uniformScale, uniformScale, uniformScale);

        const json = record.json;
        const materials = json.materials || {};
        const emitters = Array.isArray(json.emitters) ? json.emitters : [];
        const tint = scriptDirectives?.color || [1, 1, 1, 1];
        const baseSeed = scriptDirectives?.seed ?? 1337;
        const camera = typeof Preview !== 'undefined' ? Preview.selected?.camera : null;
        const camQuat = camera ? camera.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
        const invGroupQuat = group.quaternion.clone().invert();
        const camForwardLocal = new THREE.Vector3(0, 0, -1).applyQuaternion(camQuat).applyQuaternion(invGroupQuat).normalize();
        const camRightLocal = new THREE.Vector3(1, 0, 0).applyQuaternion(camQuat).applyQuaternion(invGroupQuat).normalize();
        const glsl3 = THREE.GLSL3 || '300 es';
        const isWebGL2 = Boolean(getActiveRenderer()?.capabilities?.isWebGL2);

        let totalParticles = 0;

        // Render emitters (sprite, ribbon, beam, mesh)
        emitters.forEach((emSpec, emIdx) => {
            if (!emSpec || typeof emSpec !== 'object') return;
            const rendererType = String(emSpec.renderer || 'sprite').toLowerCase();
            const matSpec = materials[emSpec.material] || {};
            const baseMat = createMaterialForSpec(matSpec, record, diffSec);
            const sortOffset = Number.isFinite(Number(emSpec.sort_order)) ? Number(emSpec.sort_order) : 0;
            const particles = buildDeterministicParticles(emSpec, diffSec, baseSeed + emIdx * 7919);

            if (rendererType === 'beam') {
                const beamLen = Number(emSpec.beam_length || emSpec.height || 3.0);
                const segs = Math.max(2, Math.min(32, Number(emSpec.beam_segments) || 10));
                const noise = Number(emSpec.beam_noise) || 0.08;
                const width = Math.max(0.05, LumenFxSchema.evalScalarCurve(emSpec.width, 0, baseSeed + emIdx, 0.25));
                const beamColorSpec = emSpec.color_over_life !== undefined ? emSpec.color_over_life : emSpec.color;
                const col = LumenFxSchema.evalColorCurve(beamColorSpec, Math.min(1, diffSec / Math.max(0.1, Number(emSpec.duration) || 1)), baseSeed + emIdx);

                // Resolve end target from beam_end locator if provided
                const endLocal = new THREE.Vector3(0, beamLen, 0);
                if (scriptDirectives?.beamEnd && hostPose.resolveLocatorWorldPos) {
                    const targetWorld = hostPose.resolveLocatorWorldPos(scriptDirectives.beamEnd);
                    if (targetWorld) {
                        endLocal.copy(targetWorld).sub(group.position).applyQuaternion(invGroupQuat).divideScalar(uniformScale);
                    }
                }

                const positions = [];
                const uvs = [];
                const indices = [];
                const dir = endLocal.clone().normalize();
                const side = camForwardLocal.clone().cross(dir);
                if (side.lengthSq() < 1e-4) side.copy(camRightLocal);
                side.normalize().multiplyScalar(width * 0.5);

                for (let s = 0; s <= segs; s++) {
                    const u = s / segs;
                    const pt = endLocal.clone().multiplyScalar(u);
                    if (s > 0 && s < segs && noise > 0) {
                        pt.x += Math.sin(u * 12 + diffSec * 14) * noise;
                        pt.z += Math.cos(u * 10 + diffSec * 11) * noise;
                    }
                    positions.push(pt.x - side.x, pt.y - side.y, pt.z - side.z);
                    positions.push(pt.x + side.x, pt.y + side.y, pt.z + side.z);
                    uvs.push(0, u, 1, u);
                    if (s < segs) {
                        const b = s * 2;
                        indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
                    }
                }
                const geo = new THREE.BufferGeometry();
                geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
                geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
                geo.setIndex(indices);
                setMaterialTint(baseMat, col[0] * tint[0], col[1] * tint[1], col[2] * tint[2], col[3] * tint[3]);
                const mesh = new THREE.Mesh(geo, baseMat);
                mesh.renderOrder = (baseMat.userData.isAdd ? 4 : 2) + sortOffset;
                group.add(mesh);
                totalParticles += 1;
                return;
            }

            if (rendererType === 'ribbon' && particles.length >= 2) {
                particles.sort((a, b) => a.age - b.age);
                const positions = [];
                const uvs = [];
                const indices = [];
                const moveThresh = Number(emSpec.movement_threshold) || 8.0;
                const n = particles.length;
                for (let i = 0; i < n; i++) {
                    const p = particles[i];
                    const pPrev = particles[Math.max(0, i - 1)];
                    const pNext = particles[Math.min(n - 1, i + 1)];
                    const tangent = new THREE.Vector3(pNext.px - pPrev.px, pNext.py - pPrev.py, pNext.pz - pPrev.pz);
                    const side = camForwardLocal.clone().cross(tangent);
                    if (side.lengthSq() < 1e-6) side.copy(camRightLocal);
                    side.normalize().multiplyScalar(p.width * 0.5);

                    const u = i / (n - 1);
                    positions.push(p.px - side.x, p.py - side.y, p.pz - side.z);
                    positions.push(p.px + side.x, p.py + side.y, p.pz + side.z);
                    uvs.push(u, 0, u, 1);
                    if (i < n - 1) {
                        const nxt = particles[i + 1];
                        const dist = Math.hypot(nxt.px - p.px, nxt.py - p.py, nxt.pz - p.pz);
                        if (dist <= moveThresh) {
                            const b = i * 2;
                            indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
                        }
                    }
                }
                if (indices.length > 0) {
                    const geo = new THREE.BufferGeometry();
                    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
                    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
                    geo.setIndex(indices);
                    const midCol = particles[Math.floor(n * 0.5)].color;
                    setMaterialTint(baseMat, midCol[0] * tint[0], midCol[1] * tint[1], midCol[2] * tint[2], Math.max(0.15, midCol[3] * tint[3]));
                    const mesh = new THREE.Mesh(geo, baseMat);
                    mesh.renderOrder = (baseMat.userData.isAdd ? 4 : 2) + sortOffset;
                    group.add(mesh);
                    totalParticles += particles.length;
                } else {
                    baseMat.dispose();
                }
                return;
            }

            if (rendererType === 'mesh') {
                const assetRef = emSpec.mesh?.entries?.[0]?.asset || '';
                const sharedGeo = (assetRef && record.meshes.get(assetRef)) || null;
                const invOwner = (emSpec.scale_size_with_owner === false && scriptDirectives?.scale > 0)
                    ? (1 / scriptDirectives.scale)
                    : 1;
                for (const p of particles) {
                    const geo = sharedGeo || buildFallbackCrystalGeometry();
                    const mat = baseMat.clone();
                    setMaterialTint(mat, p.color[0] * tint[0], p.color[1] * tint[1], p.color[2] * tint[2], p.color[3] * tint[3]);
                    const mesh = new THREE.Mesh(geo, mat);
                    if (sharedGeo) mesh.userData.sharedGeometry = true;
                    mesh.position.set(p.px, p.py, p.pz);
                    // DirectGlEffectRenderer.meshParticleTransform: rotateZ(angle) then scale(sx, sy, sx)
                    mesh.scale.set(p.width * invOwner, p.height * invOwner, p.width * invOwner);
                    mesh.rotation.set(0, 0, p.rotation);
                    mesh.renderOrder = (baseMat.userData.isAdd ? 4 : 2) + sortOffset;
                    group.add(mesh);
                    totalParticles++;
                }
                baseMat.dispose();
                return;
            }

            // Default: sprite billboards (including stretched_billboard!)
            const cols = Math.max(1, Number(emSpec.atlas_columns) || 1);
            const rows = Math.max(1, Number(emSpec.atlas_rows) || 1);
            const stretched = Boolean(emSpec.stretched_billboard);
            const invOwnerSprite = (emSpec.scale_size_with_owner === false && scriptDirectives?.scale > 0)
                ? (1 / scriptDirectives.scale)
                : 1;
            const billboardQuat = camQuat.clone().premultiply(invGroupQuat);

            for (const p of particles) {
                let quadW = p.width * invOwnerSprite;
                let quadH = p.height * invOwnerSprite;
                let useStretchedBasis = false;
                let stretchMatrix = null;

                if (stretched) {
                    const spd = Math.hypot(p.vx, p.vy, p.vz);
                    if (spd > 1e-4) {
                        const upAxis = new THREE.Vector3(p.vx / spd, p.vy / spd, p.vz / spd);
                        const rightAxis = upAxis.clone().cross(camForwardLocal);
                        if (rightAxis.lengthSq() < 1e-6) rightAxis.copy(camRightLocal);
                        else rightAxis.normalize();
                        const fwdAxis = rightAxis.clone().cross(upAxis).normalize();
                        stretchMatrix = new THREE.Matrix4().makeBasis(rightAxis, upAxis, fwdAxis);
                        quadH = Math.max(quadH, spd * 0.15 * invOwnerSprite);
                        useStretchedBasis = true;
                    }
                }

                const geo = new THREE.PlaneGeometry(quadW, quadH);
                if (cols > 1 || rows > 1) {
                    const totalFrames = cols * rows;
                    const frame = Math.min(totalFrames - 1, Math.max(0, Math.floor(
                        LumenFxSchema.evalScalarCurve(emSpec.atlas_frame, p.normAge, p.seed + 51, p.normAge * totalFrames)
                    )));
                    const colIdx = frame % cols;
                    const rowIdx = emSpec.atlas_row !== undefined ? Number(emSpec.atlas_row) : Math.floor(frame / cols);
                    setOpenGlPlaneUvs(geo, colIdx / cols, rowIdx / rows, (colIdx + 1) / cols, (rowIdx + 1) / rows);
                } else {
                    setOpenGlPlaneUvs(geo, 0, 0, 1, 1);
                }

                const mat = baseMat.clone();
                setMaterialTint(mat, p.color[0] * tint[0], p.color[1] * tint[1], p.color[2] * tint[2], p.color[3] * tint[3]);
                const mesh = new THREE.Mesh(geo, mat);
                mesh.position.set(p.px, p.py, p.pz);
                if (useStretchedBasis && stretchMatrix) {
                    mesh.quaternion.setFromRotationMatrix(stretchMatrix);
                } else {
                    mesh.quaternion.copy(billboardQuat);
                    if (p.rotation) mesh.rotateZ(p.rotation);
                }
                mesh.renderOrder = (baseMat.userData.isAdd ? 4 : 2) + sortOffset;
                group.add(mesh);
                totalParticles++;
            }
            baseMat.dispose();
        });

        // Visual attachments: soft radial light halos, edge-faded volumes, decals
        const billboardQuat = camQuat.clone().premultiply(invGroupQuat);
        if (Array.isArray(json.lights)) {
            for (const lt of json.lights) {
                const pos = Array.isArray(lt.position) ? lt.position : [0, 0, 0];
                const col = Array.isArray(lt.color) ? lt.color : [1, 0.9, 0.6];
                const intensity = Math.min(0.85, Math.max(0.15, (Number(lt.intensity) || 0.5) * 0.55));
                const haloSize = Math.min(4.0, Math.max(0.6, (Number(lt.radius) || 4.0) * 0.22));
                const geo = new THREE.PlaneGeometry(haloSize, haloSize);
                let mat;
                if (isWebGL2) {
                    mat = new THREE.ShaderMaterial({
                        glslVersion: glsl3,
                        vertexShader: LIGHT_HALO_VERT,
                        fragmentShader: LIGHT_HALO_FRAG,
                        uniforms: {
                            uTint: {value: new THREE.Vector4(col[0] ?? 1, col[1] ?? 0.9, col[2] ?? 0.6, intensity)}
                        },
                        transparent: true,
                        blending: THREE.AdditiveBlending,
                        depthWrite: false,
                        side: THREE.DoubleSide
                    });
                } else {
                    mat = new THREE.MeshBasicMaterial({
                        color: new THREE.Color(col[0] ?? 1, col[1] ?? 0.9, col[2] ?? 0.6),
                        transparent: true,
                        opacity: intensity * 0.4,
                        blending: THREE.AdditiveBlending,
                        depthWrite: false
                    });
                }
                const halo = new THREE.Mesh(geo, mat);
                halo.position.set(pos[0] || 0, pos[1] || 0, pos[2] || 0);
                halo.quaternion.copy(billboardQuat);
                halo.renderOrder = 3;
                group.add(halo);
            }
        }
        if (Array.isArray(json.volumes)) {
            for (const vol of json.volumes) {
                const pos = Array.isArray(vol.position) ? vol.position : [0, 0, 0];
                const sz = Array.isArray(vol.size) ? vol.size : [1, 1, 1];
                const col = Array.isArray(vol.color) ? vol.color : [0.4, 0.8, 1];
                const density = Math.min(0.32, Math.max(0.04, Number(vol.density) || 0.14));
                const geo = new THREE.BoxGeometry(1, 1, 1);
                let mat;
                if (isWebGL2) {
                    mat = new THREE.ShaderMaterial({
                        glslVersion: glsl3,
                        vertexShader: VOLUME_FOG_VERT,
                        fragmentShader: VOLUME_FOG_FRAG,
                        uniforms: {
                            uTint: {value: new THREE.Vector4(col[0] ?? 0.4, col[1] ?? 0.8, col[2] ?? 1, density)},
                            uTime: {value: Number(diffSec) || 0}
                        },
                        transparent: true,
                        blending: THREE.AdditiveBlending,
                        depthWrite: false,
                        side: THREE.FrontSide
                    });
                } else {
                    mat = new THREE.MeshBasicMaterial({
                        color: new THREE.Color(col[0] ?? 0.4, col[1] ?? 0.8, col[2] ?? 1),
                        transparent: true,
                        opacity: density * 0.5,
                        depthWrite: false
                    });
                }
                const box = new THREE.Mesh(geo, mat);
                box.scale.set(sz[0] || 1, sz[1] || 1, sz[2] || 1);
                box.position.set(pos[0] || 0, pos[1] || 0, pos[2] || 0);
                box.renderOrder = 1;
                group.add(box);
            }
        }
        if (Array.isArray(json.decals)) {
            for (const dec of json.decals) {
                const pos = Array.isArray(dec.position) ? dec.position : [0, 0.02, 0];
                const sz = Array.isArray(dec.size) ? dec.size : [1, 1, 1];
                const col = Array.isArray(dec.color) ? dec.color : [1, 1, 1, 0.7];
                const geo = new THREE.PlaneGeometry(sz[0] || 1, sz[2] || 1);
                setOpenGlPlaneUvs(geo, 0, 0, 1, 1);
                const tex = dec.texture ? record.textures.get(dec.texture) : null;
                const mat = new THREE.MeshBasicMaterial({
                    color: new THREE.Color(col[0] ?? 1, col[1] ?? 1, col[2] ?? 1),
                    map: tex || null,
                    transparent: true,
                    opacity: Math.min(1, col[3] ?? 0.7),
                    depthWrite: false,
                    polygonOffset: true,
                    polygonOffsetFactor: -1,
                    side: THREE.DoubleSide
                });
                const quad = new THREE.Mesh(geo, mat);
                quad.rotation.x = -Math.PI / 2;
                quad.position.set(pos[0] || 0, Math.max(0.015, pos[1] || 0.02), pos[2] || 0);
                quad.renderOrder = 1;
                group.add(quad);
            }
        }

        root.add(group);
        state.instances.set(instanceKey, {group, assetKey, lastTime: diffSec, particleCount: totalParticles});
        return totalParticles;
    }

    function reconcileAnimationInstances(project, animUuid, touchedKeys) {
        const state = getProjectState(project, false);
        if (!state) return;
        const prefix = `${animUuid}::`;
        for (const [k, inst] of state.instances.entries()) {
            if (k.startsWith(prefix) && !touchedKeys.has(k)) {
                disposeInstance(inst);
                state.instances.delete(k);
            }
        }
    }

    function detachProjectVisuals(project) {
        const state = getProjectState(project, false);
        if (!state) return;
        for (const inst of state.instances.values()) {
            if (inst.group?.parent) inst.group.parent.remove(inst.group);
        }
    }

    function disposeProjectState(project) {
        const id = getProjectId(project);
        const state = projectStates.get(id);
        if (!state) return;
        for (const inst of state.instances.values()) disposeInstance(inst);
        state.instances.clear();
        for (const assetKey of Array.from(state.assets.keys())) {
            disposeAssetRecord(state, assetKey);
        }
        projectStates.delete(id);
    }

    function disposeAll() {
        for (const id of Array.from(projectStates.keys())) {
            disposeProjectState({uuid: id});
        }
        shaderCompileVerdicts.clear();
        if (whiteFallbackTex) {
            try { whiteFallbackTex.dispose(); } catch (_err) {}
            whiteFallbackTex = null;
        }
        if (rootGroup) {
            if (rootGroup.parent) rootGroup.parent.remove(rootGroup);
            rootGroup = null;
        }
        if (typeof Canvas !== 'undefined' && Array.isArray(Canvas?.scene?.children)) {
            for (const child of Canvas.scene.children.slice()) {
                if (child && child.name === 'particlecue_lumenfx_space') {
                    Canvas.scene.remove(child);
                }
            }
        }
    }

    function getDiagnostics(project) {
        const state = getProjectState(project, false);
        let liveParticles = 0;
        let instanceCount = 0;
        let totalCompiledShaders = 0;
        const allShaderErrors = [];
        const assets = [];
        if (state) {
            instanceCount = state.instances.size;
            for (const inst of state.instances.values()) liveParticles += inst.particleCount || 0;
            for (const rec of state.assets.values()) {
                totalCompiledShaders += rec.compiledShaders.size;
                for (const err of rec.shaderErrors) allShaderErrors.push(`${rec.assetKey}: ${err}`);
                assets.push({
                    assetKey: rec.assetKey,
                    originKind: rec.meta.originKind,
                    renderers: rec.meta.renderers,
                    decodedMeshCount: rec.meshes.size,
                    loadedTextureCount: rec.textures.size,
                    loadedShaderCount: rec.shaders.size,
                    compiledShaderCount: rec.compiledShaders.size,
                    shaderErrors: rec.shaderErrors.slice()
                });
            }
        }
        return {
            assetCount: assets.length,
            instanceCount,
            liveParticles,
            compiledShaderCount: totalCompiledShaders,
            shaderErrors: allShaderErrors,
            totalTrackedProjects: projectStates.size,
            assets
        };
    }

    return {
        registerOrUpdateAsset,
        renderInstanceAtTime,
        reconcileAnimationInstances,
        detachProjectVisuals,
        disposeProjectState,
        disposeAll,
        getDiagnostics
    };
})();
