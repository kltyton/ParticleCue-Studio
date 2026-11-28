const PhotonFxAdapter = (() => {
    // Minecraft NBT Tag IDs
    const TAG = {
        END: 0,
        BYTE: 1,
        SHORT: 2,
        INT: 3,
        LONG: 4,
        FLOAT: 5,
        DOUBLE: 6,
        BYTE_ARRAY: 7,
        STRING: 8,
        LIST: 9,
        COMPOUND: 10,
        INT_ARRAY: 11,
        LONG_ARRAY: 12
    };

    let cachedZlib = null;

    function zlibMod() {
        if (cachedZlib) return cachedZlib;
        cachedZlib = Platform.getNative('zlib');
        return cachedZlib;
    }

    function toUint8Array(input) {
        if (!input) return null;
        if (input instanceof Uint8Array) return input;
        if (input instanceof ArrayBuffer) return new Uint8Array(input);
        if (typeof Buffer !== 'undefined' && Buffer.isBuffer(input)) {
            return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        }
        if (typeof input === 'string' && input.startsWith('PHOTON_FX_B64:')) {
            return Platform.base64ToUint8Array(input.slice('PHOTON_FX_B64:'.length));
        }
        return null;
    }

    function encodeBinaryString(bytes) {
        return `PHOTON_FX_B64:${Platform.bytesToBase64(bytes)}`;
    }

    function isGzip(bytes) {
        return bytes && bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    }

    function gunzipIfNeeded(bytes) {
        const arr = toUint8Array(bytes);
        if (!arr || arr.length < 3) return null;
        if (!isGzip(arr)) return arr;
        const z = zlibMod();
        if (!z || typeof z.gunzipSync !== 'function') {
            throw new Error('Node zlib module is unavailable for Photon .fx decompression');
        }
        const buf = z.gunzipSync(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }

    function gzipBytes(bytes) {
        const z = zlibMod();
        if (!z || typeof z.gzipSync !== 'function') {
            throw new Error('Node zlib module is unavailable for Photon .fx compression');
        }
        const buf = z.gzipSync(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }

    // Lossless NBT AST Reader (preserves exact tag types & key order)
    function readNbt(rawBytes) {
        const bytes = gunzipIfNeeded(rawBytes);
        if (!bytes || bytes.length < 3) return null;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const decoder = new TextDecoder('utf-8');
        let offset = 0;

        const readByte = () => view.getInt8(offset++);
        const readUShort = () => { const v = view.getUint16(offset, false); offset += 2; return v; };
        const readShort = () => { const v = view.getInt16(offset, false); offset += 2; return v; };
        const readInt = () => { const v = view.getInt32(offset, false); offset += 4; return v; };
        const readFloat = () => { const v = view.getFloat32(offset, false); offset += 4; return v; };
        const readDouble = () => { const v = view.getFloat64(offset, false); offset += 8; return v; };
        const readLong = () => {
            const hi = view.getInt32(offset, false);
            const lo = view.getUint32(offset + 4, false);
            offset += 8;
            return {hi, lo};
        };
        const readString = () => {
            const len = readUShort();
            const slice = bytes.subarray(offset, offset + len);
            offset += len;
            return decoder.decode(slice);
        };

        const readPayload = (type) => {
            switch (type) {
                case TAG.BYTE: return {type, value: readByte()};
                case TAG.SHORT: return {type, value: readShort()};
                case TAG.INT: return {type, value: readInt()};
                case TAG.LONG: return {type, value: readLong()};
                case TAG.FLOAT: return {type, value: readFloat()};
                case TAG.DOUBLE: return {type, value: readDouble()};
                case TAG.STRING: return {type, value: readString()};
                case TAG.BYTE_ARRAY: {
                    const len = readInt();
                    const arr = new Int8Array(len);
                    for (let i = 0; i < len; i++) arr[i] = readByte();
                    return {type, value: Array.from(arr)};
                }
                case TAG.INT_ARRAY: {
                    const len = readInt();
                    const arr = [];
                    for (let i = 0; i < len; i++) arr.push(readInt());
                    return {type, value: arr};
                }
                case TAG.LONG_ARRAY: {
                    const len = readInt();
                    const arr = [];
                    for (let i = 0; i < len; i++) arr.push(readLong());
                    return {type, value: arr};
                }
                case TAG.LIST: {
                    const elemType = readByte();
                    const len = readInt();
                    const items = [];
                    for (let i = 0; i < len; i++) items.push(readPayload(elemType));
                    return {type, elemType, value: items};
                }
                case TAG.COMPOUND: {
                    const entries = {};
                    while (offset < bytes.length) {
                        const childType = readByte();
                        if (childType === TAG.END) break;
                        const name = readString();
                        entries[name] = readPayload(childType);
                    }
                    return {type, value: entries};
                }
                default:
                    throw new Error(`Unsupported NBT tag type: ${type}`);
            }
        };

        const rootType = readByte();
        if (rootType !== TAG.COMPOUND) return null;
        const rootName = readString();
        const rootValue = readPayload(TAG.COMPOUND);
        return {name: rootName, root: rootValue};
    }

    // Lossless NBT AST Writer (GZIP-compressed Minecraft NBT)
    function writeNbt(nbtDoc, compress = true) {
        const chunks = [];
        const encoder = new TextEncoder();

        const pushBytes = (arr) => chunks.push(arr);
        const pushByte = (v) => { const b = new Uint8Array(1); new DataView(b.buffer).setInt8(0, v); pushBytes(b); };
        const pushUShort = (v) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, false); pushBytes(b); };
        const pushShort = (v) => { const b = new Uint8Array(2); new DataView(b.buffer).setInt16(0, v, false); pushBytes(b); };
        const pushInt = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, false); pushBytes(b); };
        const pushFloat = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, false); pushBytes(b); };
        const pushDouble = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, false); pushBytes(b); };
        const pushLong = (v) => {
            const b = new Uint8Array(8);
            const dv = new DataView(b.buffer);
            dv.setInt32(0, v?.hi || 0, false);
            dv.setUint32(4, v?.lo || 0, false);
            pushBytes(b);
        };
        const pushString = (s) => {
            const enc = encoder.encode(String(s ?? ''));
            pushUShort(enc.length);
            pushBytes(enc);
        };

        const writePayload = (node) => {
            switch (node.type) {
                case TAG.BYTE: pushByte(node.value); break;
                case TAG.SHORT: pushShort(node.value); break;
                case TAG.INT: pushInt(node.value); break;
                case TAG.LONG: pushLong(node.value); break;
                case TAG.FLOAT: pushFloat(node.value); break;
                case TAG.DOUBLE: pushDouble(node.value); break;
                case TAG.STRING: pushString(node.value); break;
                case TAG.BYTE_ARRAY:
                    pushInt(node.value.length);
                    for (const v of node.value) pushByte(v);
                    break;
                case TAG.INT_ARRAY:
                    pushInt(node.value.length);
                    for (const v of node.value) pushInt(v);
                    break;
                case TAG.LONG_ARRAY:
                    pushInt(node.value.length);
                    for (const v of node.value) pushLong(v);
                    break;
                case TAG.LIST:
                    pushByte(node.elemType ?? (node.value[0]?.type ?? TAG.END));
                    pushInt(node.value.length);
                    for (const item of node.value) writePayload(item);
                    break;
                case TAG.COMPOUND:
                    for (const [k, child] of Object.entries(node.value || {})) {
                        pushByte(child.type);
                        pushString(k);
                        writePayload(child);
                    }
                    pushByte(TAG.END);
                    break;
                default:
                    throw new Error(`Cannot write NBT tag type: ${node.type}`);
            }
        };

        pushByte(TAG.COMPOUND);
        pushString(nbtDoc.name || '');
        writePayload(nbtDoc.root);

        let total = 0;
        for (const c of chunks) total += c.length;
        const out = new Uint8Array(total);
        let pos = 0;
        for (const c of chunks) {
            out.set(c, pos);
            pos += c.length;
        }
        return compress ? gzipBytes(out) : out;
    }

    // Convenience AST constructors
    const nByte = (v) => ({type: TAG.BYTE, value: Number(v) ? 1 : 0});
    const nInt = (v) => ({type: TAG.INT, value: Math.round(Number(v) || 0)});
    const nFloat = (v) => ({type: TAG.FLOAT, value: Number(v) || 0});
    const nStr = (v) => ({type: TAG.STRING, value: String(v ?? '')});
    const nComp = (obj) => ({type: TAG.COMPOUND, value: obj || {}});
    const nList = (elemType, arr) => ({type: TAG.LIST, elemType, value: arr || []});

    function getVal(compNode, key, fallback) {
        const entry = compNode?.value?.[key];
        if (!entry) return fallback;
        return entry.value;
    }

    function isNumericTag(node) {
        return Boolean(node && (
            node.type === TAG.FLOAT
            || node.type === TAG.DOUBLE
            || node.type === TAG.INT
            || node.type === TAG.SHORT
            || node.type === TAG.BYTE
        ));
    }

    function unwrapNbtList(node) {
        if (!node) return null;
        if (node.type === TAG.LIST && Array.isArray(node.value)) return node.value;
        if (node.type === TAG.COMPOUND && node.value) {
            const p = node.value.payload || node.value.value || node.value.data || node.value.curves;
            if (p && p.type === TAG.LIST && Array.isArray(p.value)) return p.value;
        }
        return null;
    }

    function parsePhotonBezierSegments(curvesNode) {
        const list = unwrapNbtList(curvesNode);
        if (!list || !list.length) return [];
        const out = [];
        for (const item of list) {
            let pts = null;
            if (item?.type === TAG.LIST && Array.isArray(item.value)) {
                pts = item.value;
            } else if (item?.type === TAG.COMPOUND && item.value) {
                const cand = item.value.coords || item.value.data || item.value.points;
                if (cand?.type === TAG.LIST && Array.isArray(cand.value)) pts = cand.value;
            }
            if (pts && pts.length >= 8) {
                const f = (idx) => (isNumericTag(pts[idx]) ? Number(pts[idx].value) : 0);
                out.push({
                    p0x: f(0), p0y: f(1), c0x: f(2), c0y: f(3),
                    c1x: f(4), c1y: f(5), p1x: f(6), p1y: f(7)
                });
            }
        }
        return out;
    }

    function evalPhotonCurvesY(segments, x) {
        if (!segments.length) return 0;
        if (x < segments[0].p0x) return segments[0].p0y;
        for (const seg of segments) {
            if (x >= seg.p0x && x <= seg.p1x) {
                const dx = seg.p1x - seg.p0x;
                if (dx <= 0) return seg.p1y;
                const s = (x - seg.p0x) / dx;
                const u = 1 - s;
                return (u * u * u) * seg.p0y
                    + (3 * u * u * s) * seg.c0y
                    + (3 * u * s * s) * seg.c1y
                    + (s * s * s) * seg.p1y;
            }
        }
        return segments[segments.length - 1].p1y;
    }

    /**
     * Exact parity with LumenFX 0.3.2 `PhotonNumberFunction.java`:
     * supports `constant`, `random_constant` (`a`/`b` or `number1`/`number2`),
     * `curve` (`ECBCurves` 8-float cubic Bezier segments + `lower`/`upper`),
     * and `random_curve` (`curves0` + `curves1`).
     */
    function evaluateNumberFunction(node, t = 0, rand = 0.5, fallback = 0) {
        if (!node) return fallback;
        if (isNumericTag(node)) return Number(node.value);
        if (node.type !== TAG.COMPOUND || !node.value) return fallback;

        const m = node.value;
        if (isNumericTag(m.number)) return Number(m.number.value);

        const rawType = m.type?.type === TAG.STRING ? String(m.type.value).toLowerCase() : '';
        const d = (m.data?.type === TAG.COMPOUND && m.data.value) ? m.data.value : m;
        const ct = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
        const cr = Math.max(0, Math.min(1, Number.isFinite(rand) ? rand : 0.5));

        if (isNumericTag(d.number) && !rawType.includes('curve') && !rawType.includes('random')) {
            return Number(d.number.value);
        }
        if (isNumericTag(d.a) && isNumericTag(d.b)) {
            const lo = Math.min(Number(d.a.value), Number(d.b.value));
            const hi = Math.max(Number(d.a.value), Number(d.b.value));
            return lo === hi ? hi : (lo + cr * (hi - lo));
        }
        if (isNumericTag(d.number1) && isNumericTag(d.number2)) {
            const lo = Math.min(Number(d.number1.value), Number(d.number2.value));
            const hi = Math.max(Number(d.number1.value), Number(d.number2.value));
            return lo === hi ? hi : (lo + cr * (hi - lo));
        }
        const hasCurves0 = Boolean(d.curves || d.curves0);
        const hasCurves1 = Boolean(d.curves1);
        if (hasCurves0 || hasCurves1) {
            const minVal = isNumericTag(d.min) ? Number(d.min.value) : 0;
            const maxVal = isNumericTag(d.max) ? Number(d.max.value) : 1;
            const lower = isNumericTag(d.lower) ? Number(d.lower.value) : minVal;
            const upper = isNumericTag(d.upper) ? Number(d.upper.value) : maxVal;
            const c0 = parsePhotonBezierSegments(d.curves0 || d.curves);
            const c1 = hasCurves1 ? parsePhotonBezierSegments(d.curves1) : [];
            if (c0.length && c1.length) {
                const y0 = evalPhotonCurvesY(c0, ct);
                const y1 = evalPhotonCurvesY(c1, ct);
                const y = y0 === y1 ? y0 : (Math.min(y0, y1) + cr * Math.abs(y0 - y1));
                return lower + (upper - lower) * y;
            }
            if (c0.length) return lower + (upper - lower) * evalPhotonCurvesY(c0, ct);
            if (c1.length) return lower + (upper - lower) * evalPhotonCurvesY(c1, ct);
            return 0.5 * (lower + upper);
        }
        if (isNumericTag(d.number)) return Number(d.number.value);
        if (isNumericTag(d.min) && isNumericTag(d.max)) {
            const lo = Math.min(Number(d.min.value), Number(d.max.value));
            const hi = Math.max(Number(d.min.value), Number(d.max.value));
            return lo === hi ? hi : (lo + cr * (hi - lo));
        }
        if (m.constant) return evaluateNumberFunction(m.constant, ct, cr, fallback);
        if (m.value) return evaluateNumberFunction(m.value, ct, cr, fallback);
        if (m.min) return evaluateNumberFunction(m.min, ct, cr, fallback);
        return fallback;
    }

    function readNumOrConst(node, fallback) {
        return evaluateNumberFunction(node, 0, 0.5, fallback);
    }

    function readColorRgba(node, fallback = [1, 1, 1, 1]) {
        const argb = Math.trunc(readNumOrConst(node, 0xFFFFFFFF));
        const a = ((argb >>> 24) & 0xFF) / 255;
        const r = ((argb >>> 16) & 0xFF) / 255;
        const g = ((argb >>> 8) & 0xFF) / 255;
        const b = (argb & 0xFF) / 255;
        return [r, g, b, a > 0 ? a : (fallback[3] ?? 1)];
    }

    function rgbaToArgbInt(rgba) {
        const a = Math.max(0, Math.min(255, Math.round((rgba[3] ?? 1) * 255)));
        const r = Math.max(0, Math.min(255, Math.round((rgba[0] ?? 1) * 255)));
        const g = Math.max(0, Math.min(255, Math.round((rgba[1] ?? 1) * 255)));
        const b = Math.max(0, Math.min(255, Math.round((rgba[2] ?? 1) * 255)));
        return ((a << 24) | (r << 16) | (g << 8) | b) | 0;
    }

    function canParse(rawInput, filePath) {
        if (typeof rawInput === 'string' && rawInput.startsWith('PHOTON_FX_B64:')) return true;
        if (typeof filePath === 'string' && filePath.toLowerCase().endsWith('.fx')) {
            if (rawInput instanceof Uint8Array || rawInput instanceof ArrayBuffer || (typeof Buffer !== 'undefined' && Buffer.isBuffer(rawInput))) {
                return true;
            }
            if (typeof rawInput === 'string' && rawInput.startsWith('PHOTON_FX_B64:')) return true;
        }
        const bytes = toUint8Array(rawInput);
        if (!bytes || bytes.length < 4) return false;
        try {
            const doc = readNbt(bytes);
            if (!doc?.root?.value) return false;
            return Boolean(doc.root.value.fxData || doc.root.value.fxObjects || doc.root.value.emitters);
        } catch (_err) {
            return false;
        }
    }

    function summarizeFxObjects(nbtDoc) {
        const rootMap = nbtDoc?.root?.value || {};
        const container = rootMap.fxData?.type === TAG.COMPOUND ? rootMap.fxData : nbtDoc.root;
        const listNode = container.value.fxObjects || container.value.emitters;
        const list = listNode?.type === TAG.LIST ? listNode.value : [];
        const objects = [];

        list.forEach((entry, idx) => {
            if (entry.type !== TAG.COMPOUND) return;
            const rawType = String(getVal(entry, 'type', getVal(entry, '_type', 'particle')) || 'particle').toLowerCase();
            const data = entry.value.data?.type === TAG.COMPOUND ? entry.value.data : entry;
            const config = data.value.config?.type === TAG.COMPOUND ? data.value.config : data;
            const name = String(getVal(data, 'name', `photon_${idx}`));
            const emission = config.value.emission?.type === TAG.COMPOUND ? config.value.emission : null;
            const emissionRatePerSec = emission
                ? readNumOrConst(emission.value.emissionRate, 0.5) * 20
                : readNumOrConst(config.value.emissionRate, 10);
            const durationSec = Math.max(0.05, readNumOrConst(config.value.duration, 100) / 20);
            const lifeSec = Math.max(0.05, readNumOrConst(config.value.startLifetime, 40) / 20);
            const startSpeed = readNumOrConst(config.value.startSpeed, 0.5);
            const startSize = Math.max(0.05, readNumOrConst(config.value.startSize, 0.6));
            const color = readColorRgba(config.value.startColor);
            const localSpace = String(getVal(config, 'simulationSpace', 'Local')).toLowerCase() !== 'world';
            const looping = Boolean(getVal(config, 'isLooping', getVal(config, 'looping', 1)));

            let texture = '';
            let blend = 'alpha';
            let modelLocation = '';
            const renderer = config.value.renderer?.type === TAG.COMPOUND ? config.value.renderer : null;
            if (renderer) {
                const matsPayload = renderer.value.materials?.value?.payload?.value;
                if (Array.isArray(matsPayload) && matsPayload[0]?.type === TAG.COMPOUND) {
                    const m0 = matsPayload[0];
                    const texVal = m0.value.material?.value?.data?.value?.texture?.value;
                    if (typeof texVal === 'string') texture = texVal;
                    const bm = m0.value.blendMode;
                    if (bm?.type === TAG.COMPOUND) {
                        const en = Boolean(getVal(bm, 'enableBlend', 1));
                        const dst = String(getVal(bm, 'dstColorFactor', 'ONE_MINUS_SRC_ALPHA')).toUpperCase();
                        if (!en) blend = 'opaque';
                        else if (dst === 'ONE') blend = 'additive';
                        else blend = 'alpha';
                    }
                }
                const mLoc = renderer.value.model?.value?.source?.value?.data?.value?.modelLocation?.value;
                if (typeof mLoc === 'string') modelLocation = mLoc;
            }

            const subEmittersList = config.value.subEmitters?.value?.payload?.value
                || config.value.subEmitters?.value
                || [];
            const subEmitters = Array.isArray(subEmittersList)
                ? subEmittersList
                    .filter(s => s?.type === TAG.COMPOUND)
                    .map(s => ({
                        trigger: String(getVal(s, 'trigger', 'birth')),
                        targetName: String(getVal(s, 'target', getVal(s, 'targetName', ''))),
                        spawnCount: Math.max(1, Math.round(readNumOrConst(s.value.count, 1)))
                    }))
                : [];

            objects.push({
                index: idx,
                name,
                type: rawType,
                localSpace,
                durationSec,
                looping,
                emissionRatePerSec,
                lifeSec,
                startSpeed,
                startSize,
                color,
                texture,
                blend,
                modelLocation,
                subEmitters,
                beamLength: readNumOrConst(config.value.beamLength, 4.0),
                beamSegments: Math.max(2, Math.round(readNumOrConst(config.value.beamSegments, 12)))
            });
        });

        return objects;
    }

    /**
     * Convert parsed Photon .fx objects into a LumenFX v1 JSON preview representation
     * so Blockbench viewport renders Photon particles, trails, beams, and meshes live!
     */
    function toLumenFxPreviewJson(nbtDoc, identifier) {
        const objs = summarizeFxObjects(nbtDoc);
        const materials = {};
        const emitters = [];

        objs.forEach((o, i) => {
            if (o.type === 'empty') return;
            const matKey = `photon_mat_${i}`;
            materials[matKey] = {
                fragment_shader: 'lumenfx:core/effect',
                blend: o.blend || 'alpha',
                depth_test: true,
                depth_write: o.blend === 'opaque',
                textures: o.texture ? {Sampler0: o.texture} : {}
            };

            const renderer = o.type === 'trail' ? 'ribbon'
                : (o.type === 'beam' ? 'beam' : (o.type === 'mesh' || o.modelLocation ? 'mesh' : 'sprite'));

            const em = {
                name: o.name,
                renderer,
                material: matKey,
                local_space: o.localSpace,
                duration: o.durationSec,
                loop: o.looping,
                rate: renderer === 'beam' ? 0 : Math.max(1, o.emissionRatePerSec),
                life: o.lifeSec,
                speed: o.startSpeed,
                width: o.startSize,
                height: o.startSize,
                start_color: o.color,
                shape: {type: 'sphere', radius: 0.25}
            };
            if (renderer === 'beam') {
                em.beam = {
                    start: [0, 0, 0],
                    end: [0, 0, o.beamLength || 4.0],
                    width: Math.max(0.1, o.startSize * 0.5),
                    segments: o.beamSegments || 12
                };
            }
            if (renderer === 'ribbon') {
                em.ribbon = {max_points: 16, min_segment_distance: 0.12};
            }
            emitters.push(em);
        });

        return {
            format_version: 1,
            name: identifier || 'photon_fx',
            materials,
            emitters
        };
    }

    function createPresetNbt(options = {}) {
        const name = String(options.name || 'photon_spark');
        const type = String(options.type || 'particle').toLowerCase();
        const ratePerTick = Number(options.emissionRatePerSec ?? 24) / 20;
        const lifeTicks = Math.round(Number(options.lifeSec ?? 1.2) * 20);
        const durationTicks = Math.round(Number(options.durationSec ?? 3.0) * 20);
        const colorInt = rgbaToArgbInt(Array.isArray(options.color) ? options.color : [0.35, 0.85, 1.0, 1.0]);
        const texture = String(options.texture || 'minecraft:textures/particle/glow.png');
        const blend = String(options.blend || 'additive').toLowerCase();
        const subTarget = options.subEmitterTarget || '';

        const configMap = {
            simulationSpace: nStr(options.localSpace === false ? 'World' : 'Local'),
            duration: nFloat(durationTicks),
            isLooping: nByte(options.looping !== false ? 1 : 0),
            startDelay: nFloat(0),
            maxParticles: nInt(512),
            emission: nComp({
                emissionRate: nFloat(ratePerTick),
                bursts: nComp({
                    payload: nList(TAG.COMPOUND, [])
                })
            }),
            startLifetime: nFloat(lifeTicks),
            startSpeed: nFloat(options.startSpeed ?? 2.4),
            startSize: nFloat(options.startSize ?? 0.45),
            startRotation: nFloat(0),
            startColor: nInt(colorInt),
            gravityModifier: nFloat(options.gravity ?? 0.0),
            drag: nFloat(options.drag ?? 0.15),
            hdr: nByte(blend === 'additive' ? 1 : 0),
            beamLength: nFloat(options.beamLength ?? 4.0),
            beamSegments: nInt(options.beamSegments ?? 12),
            renderer: nComp({
                renderMode: nStr(type === 'mesh' ? 'Model' : 'Billboard'),
                bloomEffect: nByte(blend === 'additive' ? 1 : 0),
                materials: nComp({
                    payload: nList(TAG.COMPOUND, [
                        nComp({
                            depthTest: nByte(1),
                            depthMask: nByte(blend === 'opaque' ? 1 : 0),
                            cull: nByte(0),
                            bloom: nByte(blend === 'additive' ? 1 : 0),
                            material: nComp({
                                data: nComp({
                                    texture: nStr(texture)
                                })
                            }),
                            blendMode: nComp({
                                enableBlend: nByte(blend === 'opaque' ? 0 : 1),
                                dstColorFactor: nStr(blend === 'additive' ? 'ONE' : 'ONE_MINUS_SRC_ALPHA')
                            })
                        })
                    ])
                })
            })
        };

        if (subTarget) {
            configMap.subEmitters = nComp({
                payload: nList(TAG.COMPOUND, [
                    nComp({
                        trigger: nStr('death'),
                        target: nStr(subTarget),
                        count: nInt(4)
                    })
                ])
            });
        }

        const fxObjects = [
            nComp({
                type: nStr(type),
                data: nComp({
                    name: nStr(name),
                    transform: nComp({
                        id: nStr(`${name}_root`),
                        position: nList(TAG.FLOAT, [nFloat(0), nFloat(0), nFloat(0)]),
                        scale: nList(TAG.FLOAT, [nFloat(1), nFloat(1), nFloat(1)])
                    }),
                    config: nComp(configMap)
                })
            })
        ];

        if (subTarget) {
            fxObjects.push(nComp({
                type: nStr('particle'),
                data: nComp({
                    name: nStr(subTarget),
                    config: nComp({
                        simulationSpace: nStr('World'),
                        duration: nFloat(40),
                        isLooping: nByte(0),
                        startLifetime: nFloat(16),
                        startSpeed: nFloat(1.6),
                        startSize: nFloat(0.25),
                        startColor: nInt(rgbaToArgbInt([1.0, 0.75, 0.25, 1.0])),
                        emission: nComp({emissionRate: nFloat(0.6)})
                    })
                })
            }));
        }

        return {
            name: '',
            root: nComp({
                fxData: nComp({
                    fxObjects: nList(TAG.COMPOUND, fxObjects)
                })
            })
        };
    }

    /**
     * Losslessly edit supported emitter parameters inside an existing Photon `.fx` NBT AST,
     * keeping all untouched/unknown NBT tags intact!
     */
    function applyEditsLossless(rawBytesOrEncoded, objectIndex, edits = {}) {
        const bytes = toUint8Array(rawBytesOrEncoded);
        const doc = readNbt(bytes);
        if (!doc) throw new Error('Invalid Photon .fx binary NBT payload');

        const rootMap = doc.root.value;
        const container = rootMap.fxData?.type === TAG.COMPOUND ? rootMap.fxData : doc.root;
        const listNode = container.value.fxObjects || container.value.emitters;
        if (!listNode || listNode.type !== TAG.LIST || !listNode.value[objectIndex]) {
            throw new Error(`Photon .fx object index out of range: ${objectIndex}`);
        }

        const entry = listNode.value[objectIndex];
        const data = entry.value.data?.type === TAG.COMPOUND ? entry.value.data : entry;
        const config = data.value.config?.type === TAG.COMPOUND ? data.value.config : data;

        if (typeof edits.name === 'string' && edits.name.trim()) {
            data.value.name = nStr(edits.name.trim());
        }
        if (typeof edits.emissionRatePerSec === 'number' && Number.isFinite(edits.emissionRatePerSec)) {
            if (config.value.emission?.type === TAG.COMPOUND) {
                config.value.emission.value.emissionRate = nFloat(edits.emissionRatePerSec / 20);
            } else {
                config.value.emissionRate = nFloat(edits.emissionRatePerSec);
            }
        }
        if (typeof edits.lifeSec === 'number' && Number.isFinite(edits.lifeSec)) {
            config.value.startLifetime = nFloat(edits.lifeSec * 20);
        }
        if (typeof edits.durationSec === 'number' && Number.isFinite(edits.durationSec)) {
            config.value.duration = nFloat(edits.durationSec * 20);
        }
        if (typeof edits.startSpeed === 'number' && Number.isFinite(edits.startSpeed)) {
            config.value.startSpeed = nFloat(edits.startSpeed);
        }
        if (typeof edits.startSize === 'number' && Number.isFinite(edits.startSize)) {
            config.value.startSize = nFloat(edits.startSize);
        }
        if (typeof edits.localSpace === 'boolean') {
            config.value.simulationSpace = nStr(edits.localSpace ? 'Local' : 'World');
        }
        if (typeof edits.looping === 'boolean') {
            config.value.isLooping = nByte(edits.looping ? 1 : 0);
        }
        if (Array.isArray(edits.color) && edits.color.length >= 3) {
            config.value.startColor = nInt(rgbaToArgbInt(edits.color));
        }
        if (typeof edits.texture === 'string' && edits.texture.trim()) {
            const payload = config.value.renderer?.value?.materials?.value?.payload?.value;
            if (Array.isArray(payload) && payload[0]?.value?.material?.value?.data?.type === TAG.COMPOUND) {
                payload[0].value.material.value.data.value.texture = nStr(edits.texture.trim());
            }
        }
        if (typeof edits.blend === 'string' && edits.blend) {
            const payload = config.value.renderer?.value?.materials?.value?.payload?.value;
            if (Array.isArray(payload) && payload[0]?.type === TAG.COMPOUND) {
                const b = edits.blend.toLowerCase();
                payload[0].value.blendMode = nComp({
                    enableBlend: nByte(b === 'opaque' ? 0 : 1),
                    dstColorFactor: nStr(b === 'additive' ? 'ONE' : 'ONE_MINUS_SRC_ALPHA')
                });
            }
        }
        if (edits.addSubEmitter && typeof edits.addSubEmitter === 'object') {
            if (!config.value.subEmitters) {
                config.value.subEmitters = nComp({payload: nList(TAG.COMPOUND, [])});
            }
            const subList = config.value.subEmitters.value?.payload;
            if (subList && subList.type === TAG.LIST) {
                subList.value.push(nComp({
                    trigger: nStr(edits.addSubEmitter.trigger || 'death'),
                    target: nStr(edits.addSubEmitter.targetName || 'sub_burst'),
                    count: nInt(edits.addSubEmitter.spawnCount || 4)
                }));
            }
        }

        const outBytes = writeNbt(doc, true);
        return {
            bytes: outBytes,
            encoded: encodeBinaryString(outBytes),
            nbtDoc: doc
        };
    }

    function inspect(rawInput, filePath) {
        const bytes = toUint8Array(rawInput);
        if (!bytes) return null;
        let doc;
        try {
            doc = readNbt(bytes);
        } catch (_err) {
            return null;
        }
        if (!doc) return null;

        const identifier = Platform.basename(filePath || 'effect.fx').replace(/\.fx$/i, '');
        const objects = summarizeFxObjects(doc);
        const previewLumenFx = toLumenFxPreviewJson(doc, identifier);
        const primaryTexture = objects.find(o => o.texture)?.texture || '';

        return {
            format: 'photon_fx',
            identifier,
            objects,
            objectCount: objects.length,
            textureRef: primaryTexture,
            isBuiltinTexture: !primaryTexture || primaryTexture.startsWith('minecraft:'),
            nbtDoc: doc,
            previewLumenFx,
            rawText: encodeBinaryString(bytes),
            rawBytes: bytes
        };
    }

    function registerFormat() {
        FormatRegistry.register({
            id: 'photon_fx',
            label: 'Photon .fx (GZIP NBT)',
            extensions: ['.fx'],
            canParse,
            inspect
        });
    }

    return {
        TAG,
        toUint8Array,
        encodeBinaryString,
        readNbt,
        writeNbt,
        evaluateNumberFunction,
        canParse,
        inspect,
        summarizeFxObjects,
        toLumenFxPreviewJson,
        createPresetNbt,
        applyEditsLossless,
        registerFormat
    };
})();
