const EffekseerAdapter = (() => {
    const EFFEKSEER_FPS = 60.0;

    function toUint8Array(input) {
        if (!input) return null;
        if (input instanceof Uint8Array) return input;
        if (input instanceof ArrayBuffer) return new Uint8Array(input);
        if (typeof Buffer !== 'undefined' && Buffer.isBuffer(input)) {
            return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        }
        if (typeof input === 'string') {
            const bytes = new Uint8Array(input.length);
            for (let i = 0; i < input.length; i++) bytes[i] = input.charCodeAt(i) & 0xff;
            return bytes;
        }
        return null;
    }

    function readFourCc(bytes, offset) {
        if (offset + 4 > bytes.length) return '';
        return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    }

    function canParse(rawInput, filePath) {
        if (typeof filePath === 'string' && /\.(efkefc|efk)$/i.test(filePath)) {
            return true;
        }
        const bytes = toUint8Array(rawInput);
        if (!bytes || bytes.length < 8) return false;
        const magic = readFourCc(bytes, 0);
        return magic === 'EFKE' || magic === 'SKFE';
    }

    class BinaryCursor {
        constructor(bytes) {
            this.bytes = bytes;
            this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            this.pos = 0;
        }
        remaining() { return this.bytes.length - this.pos; }
        skip(n) {
            if (n < 0 || this.pos + n > this.bytes.length) {
                throw new Error(`Effekseer binary skip out of bounds: ${n} (remaining=${this.remaining()})`);
            }
            this.pos += n;
        }
        readFourCc() {
            const s = readFourCc(this.bytes, this.pos);
            this.skip(4);
            return s;
        }
        readInt32() {
            if (this.pos + 4 > this.bytes.length) throw new Error('Unexpected EOF reading int32');
            const v = this.view.getInt32(this.pos, true);
            this.pos += 4;
            return v;
        }
        readUint8() {
            if (this.pos + 1 > this.bytes.length) throw new Error('Unexpected EOF reading uint8');
            return this.bytes[this.pos++];
        }
        readFloat() {
            if (this.pos + 4 > this.bytes.length) throw new Error('Unexpected EOF reading float');
            const v = this.view.getFloat32(this.pos, true);
            this.pos += 4;
            return v;
        }
        readColorRgba() {
            const r = this.readUint8();
            const g = this.readUint8();
            const b = this.readUint8();
            const a = this.readUint8();
            return [r / 255, g / 255, b / 255, a / 255];
        }
        readUtf16StringList() {
            const count = this.readInt32();
            if (count < 0 || count > 4096) throw new Error(`Invalid Effekseer string list count: ${count}`);
            const out = [];
            for (let i = 0; i < count; i++) {
                const len = this.readInt32();
                if (len < 0 || len > 4096) throw new Error(`Invalid Effekseer string length: ${len}`);
                let s = '';
                for (let j = 0; j < len; j++) {
                    const code = this.view.getUint16(this.pos, true);
                    this.pos += 2;
                    if (code !== 0) s += String.fromCharCode(code);
                }
                out.push(s);
            }
            return out;
        }
    }

    function extractBestSkfePayload(bytes) {
        const magic = readFourCc(bytes, 0);
        if (magic === 'SKFE') {
            return {fromContainer: false, containerVersion: 0, skfeBytes: bytes};
        }
        if (magic !== 'EFKE') {
            throw new Error(`Unsupported Effekseer header: ${magic}`);
        }
        const cursor = new BinaryCursor(bytes);
        cursor.skip(4);
        const containerVersion = cursor.readInt32();
        let bestPayload = null;
        let bestVersion = -1;
        while (cursor.remaining() >= 8) {
            const cid = cursor.readFourCc();
            const csize = cursor.readInt32();
            if (csize < 0 || csize > cursor.remaining()) {
                throw new Error(`Invalid EFKE chunk ${cid} size ${csize}`);
            }
            if (cid === 'BIN_') {
                const slice = bytes.subarray(cursor.pos, cursor.pos + csize);
                cursor.skip(csize);
                if (slice.length >= 8 && readFourCc(slice, 0) === 'SKFE') {
                    const v = new DataView(slice.buffer, slice.byteOffset, slice.byteLength).getInt32(4, true);
                    if (!bestPayload || v > bestVersion) {
                        bestPayload = slice;
                        bestVersion = v;
                    }
                }
            } else {
                cursor.skip(csize);
            }
        }
        if (!bestPayload) {
            throw new Error('Effekseer .efkefc archive contains no BIN_ SKFE payload');
        }
        return {fromContainer: true, containerVersion, skfeBytes: bestPayload};
    }

    function blendName(id) {
        switch (id) {
            case 0: return 'opaque';
            case 2: return 'additive';
            case 3: return 'additive';
            case 4: return 'modulate';
            default: return 'alpha';
        }
    }

    function normalizeTexId(relPath) {
        const clean = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase().replace(/[^a-z0-9._/-]/g, '_');
        return clean ? `lumenfx:${clean}` : '';
    }

    function parseBinary(rawInput) {
        const bytes = toUint8Array(rawInput);
        if (!bytes || bytes.length < 8) {
            throw new Error('Effekseer binary input is too short');
        }
        const {fromContainer, containerVersion, skfeBytes} = extractBestSkfePayload(bytes);
        const r = new BinaryCursor(skfeBytes);
        const magic = r.readFourCc();
        if (magic !== 'SKFE') throw new Error(`Expected SKFE payload, got ${magic}`);
        const version = r.readInt32();
        const colorTextures = r.readUtf16StringList();
        const normalTextures = version >= 9 ? r.readUtf16StringList() : [];
        const distortionTextures = version >= 9 ? r.readUtf16StringList() : [];
        const sounds = version >= 1 ? r.readUtf16StringList() : [];
        const models = version >= 6 ? r.readUtf16StringList() : [];
        const materials = version >= 15 ? r.readUtf16StringList() : [];
        let curves = [];
        if (version >= 1607) {
            curves = r.readUtf16StringList();
            skipProceduralModels(r, version);
        }
        const dynamicInputs = [0, 0, 0, 0];
        if (version >= 14) {
            const din = r.readInt32();
            for (let i = 0; i < din; i++) {
                const v = r.readFloat();
                if (i < 4) dynamicInputs[i] = v;
            }
            const eq = r.readInt32();
            for (let i = 0; i < eq; i++) r.skip(r.readInt32());
        }
        if (version >= 1600 && version < 1607) {
            curves = r.readUtf16StringList();
            skipProceduralModels(r, version);
        }
        if (version >= 13) r.skip(8);
        let magnification = version >= 2 ? r.readFloat() : 1.0;
        if (!Number.isFinite(magnification) || magnification <= 0) magnification = 1.0;
        const defaultRandomSeed = version >= 11 ? r.readInt32() : -1;
        let culling = null;
        if (version >= 9) {
            const cs = r.readInt32();
            if (cs === 1) {
                culling = {
                    radius: r.readFloat() * magnification,
                    center: [r.readFloat() * magnification, r.readFloat() * magnification, r.readFloat() * magnification]
                };
            }
        }
        const lodDistances = version >= 1702 ? [r.readFloat(), r.readFloat(), r.readFloat()] : [];
        const visualNodes = [];
        readNode(r, version, 0, visualNodes);

        return {
            fromContainer,
            containerVersion,
            binaryVersion: version,
            colorTextures,
            normalTextures,
            distortionTextures,
            sounds,
            models,
            materials,
            curves,
            dynamicInputs,
            magnification,
            defaultRandomSeed,
            culling,
            lodDistances,
            visualNodes
        };
    }

    function skipProceduralModels(r, version) {
        const cnt = r.readInt32();
        for (let i = 0; i < cnt; i++) {
            const type = r.readInt32();
            const meshType = r.readInt32();
            if (type === 0) r.skip(meshType <= 2 ? 16 : 48);
            else r.skip(32);
            r.skip(version >= 1607 ? 104 : 80);
        }
    }

    function readAllTypeColor(r, version) {
        const type = r.readInt32();
        if (type === 0) return {start: r.readColorRgba(), end: null};
        if (type === 1) {
            if (version >= 4) r.skip(2);
            const max = r.readColorRgba();
            const min = r.readColorRgba();
            return {start: [0.5 * (max[0] + min[0]), 0.5 * (max[1] + min[1]), 0.5 * (max[2] + min[2]), 0.5 * (max[3] + min[3])], end: null};
        }
        if (type === 2) {
            if (version >= 4) r.skip(2);
            const sMax = r.readColorRgba();
            const sMin = r.readColorRgba();
            if (version >= 4) r.skip(2);
            const eMax = r.readColorRgba();
            const eMin = r.readColorRgba();
            r.skip(12);
            return {
                start: [0.5 * (sMax[0] + sMin[0]), 0.5 * (sMax[1] + sMin[1]), 0.5 * (sMax[2] + sMin[2]), 0.5 * (sMax[3] + sMin[3])],
                end: [0.5 * (eMax[0] + eMin[0]), 0.5 * (eMax[1] + eMin[1]), 0.5 * (eMax[2] + eMin[2]), 0.5 * (eMax[3] + eMin[3])]
            };
        }
        if (type === 3) {
            for (let c = 0; c < 4; c++) skipFCurveScalar(r);
        } else if (type === 4) {
            const cc = r.readInt32();
            r.skip(cc * 20);
            const ac = r.readInt32();
            r.skip(ac * 8);
        }
        return {start: [1, 1, 1, 1], end: null};
    }

    function skipFCurveScalar(r) {
        r.skip(13);
        r.readInt32();
        const valCount = r.readInt32();
        r.skip(valCount * 4);
    }

    function skipUvParam(r, version, idx) {
        const type = r.readInt32();
        if (type === 1) r.skip(16);
        else if (type === 2) {
            r.skip(40);
            if (version >= 1600 && idx === 0) r.skip(4);
        } else if (type === 3) r.skip(48);
        else if (type === 4) {
            skipFCurveScalar(r);
            skipFCurveScalar(r);
            skipFCurveScalar(r);
            skipFCurveScalar(r);
        }
    }

    function readNode(r, version, depth, outVisuals) {
        if (depth > 64) return;
        const typeId = r.readInt32();
        if (typeId === -1) {
            const cnt = r.remaining() >= 4 ? r.readInt32() : 0;
            for (let i = 0; i < cnt; i++) readNode(r, version, depth + 1, outVisuals);
            return;
        }
        const rendered = version < 10 || r.readInt32() !== 0;
        const priority = version >= 13 ? r.readInt32() : 0;

        // CommonValues
        const cvSize = r.readInt32();
        const cvEnd = r.pos + cvSize;
        let maxGen = 1;
        let transBind = 1;
        let lifeFrames = 60;
        let genTime = 1;
        if (version >= 1802) {
            r.skip(36);
            maxGen = r.readInt32();
            transBind = r.readInt32();
            r.skip(16);
            lifeFrames = Math.max(1, 0.5 * (r.readInt32() + r.readInt32()));
            genTime = Math.max(0.1, 0.5 * (r.readFloat() + r.readFloat()));
        } else if (version >= 14) {
            r.skip(28);
            maxGen = r.readInt32();
            transBind = r.readInt32();
            r.skip(20);
            lifeFrames = Math.max(1, 0.5 * (r.readInt32() + r.readInt32()));
            genTime = Math.max(0.1, 0.5 * (r.readFloat() + r.readFloat()));
        } else {
            maxGen = r.readInt32();
            transBind = r.readInt32();
            r.skip(20);
            lifeFrames = Math.max(1, 0.5 * (r.readInt32() + r.readInt32()));
            genTime = version >= 9 ? Math.max(0.1, 0.5 * (r.readFloat() + r.readFloat())) : Math.max(0.1, r.readFloat());
        }
        r.pos = cvEnd;

        if (version >= 1600 && (transBind === 4 || transBind === 5)) r.skip(16);
        if (version >= 1700 && version < 1802) {
            const fl = r.readUint8();
            if (fl & 1) r.skip(2);
            if (fl & 2) r.skip(2);
            if (fl & 4) r.skip(2);
        }
        if (version >= 1702) r.skip(8);

        // Translation
        const trType = r.readInt32();
        if (trType === 4) r.skip(16);
        else if (trType === 5) r.skip(8);
        else r.skip(r.readInt32());

        // LocalForceFields / LocationAbs
        if (version >= 1600) {
            const ffCount = r.readInt32();
            for (let i = 0; i < ffCount; i++) {
                const ft = r.readInt32();
                r.skip(32);
                if (ft !== 0) {
                    if (ft === 1) r.skip(4);
                    else if (ft === 3) r.skip(4);
                    else if (ft === 4) r.skip(20);
                    else if (ft === 6) r.skip(12);
                    else if (ft === 7) r.skip(16);
                    const falloff = r.readInt32();
                    if (falloff !== 0) {
                        r.skip(12);
                        if (falloff === 2 || falloff === 3) r.skip(12);
                    }
                }
            }
        } else {
            if (version >= 1500) {
                const ffCount = r.readInt32();
                for (let i = 0; i < ffCount; i++) {
                    if (r.readInt32() !== 0) {
                        const ft = r.readInt32();
                        r.skip(28);
                        if (ft === 1) r.skip(4);
                        else if (ft === 4) r.skip(20);
                        else if (ft === 6) r.skip(12);
                        else if (ft === 7) r.skip(16);
                        const falloff = r.readInt32();
                        if (falloff !== 0) {
                            r.skip(12);
                            if (falloff === 2 || falloff === 3) r.skip(12);
                        }
                    }
                }
            }
            r.readInt32(); // locAbsType
            r.skip(r.readInt32());
        }

        // Rotation & Scaling
        r.readInt32(); r.skip(r.readInt32());
        r.readInt32(); r.skip(r.readInt32());

        // GenerationLocation
        r.readInt32();
        const genType = r.readInt32();
        if (genType === 0 || genType === 1) r.skip(24);
        else if (genType === 2) {
            if (version >= 1602) r.skip(4);
            r.skip(8);
            if (version >= 1802) r.skip(4);
        } else if (genType === 3) {
            r.skip(32);
            if (version >= 10) r.skip(12);
        } else if (genType === 4) r.skip(64);

        // Depth
        let softParticle = 0;
        if (version >= 12) {
            r.skip(12);
            if (version >= 15) r.skip(8);
            if (version >= 13) r.skip(8);
            softParticle = Math.max(0, r.readFloat());
        }
        if (version >= 1704) {
            const kt = r.readInt32();
            r.skip(4);
            if (kt === 1) r.skip(28);
            else if (kt === 2) r.skip(16);
            else if (kt === 3) r.skip(20);
        }
        if (version >= 1801) r.skip(40);

        let texIdx = -1;
        let alphaBlend = 1;
        let zTest = true;
        let zWrite = false;
        let emissiveScaling = 1.0;

        if (version >= 3) {
            if (version >= 15) {
                const mt = r.readInt32();
                if ((mt === 0 || mt === 2) && version >= 1600) emissiveScaling = r.readFloat();
                if (mt === 0 || mt === 1 || mt === 2) {
                    texIdx = r.readInt32();
                    r.readInt32();
                    if (version >= 1600) r.skip(20);
                } else {
                    r.readInt32();
                    const tc = r.readInt32();
                    for (let i = 0; i < tc; i++) {
                        const tt = r.readInt32();
                        const ti = r.readInt32();
                        if (i === 0 && tt === 0) texIdx = ti;
                    }
                    r.skip(r.readInt32() * 16);
                    if (version >= 1703) {
                        const gc = r.readInt32();
                        for (let i = 0; i < gc; i++) {
                            r.skip(r.readInt32() * 20);
                            r.skip(r.readInt32() * 8);
                        }
                    }
                }
            } else {
                texIdx = r.readInt32();
            }
            alphaBlend = r.readInt32();
            r.skip(8);
            if (version >= 15) r.skip(8);
            if (version >= 1600) r.skip(40);
            if (version >= 5) {
                zTest = r.readInt32() !== 0;
                zWrite = r.readInt32() !== 0;
            }
            if (r.readInt32() !== 0) r.skip(16);
            if (r.readInt32() !== 0) r.skip(16);
            skipUvParam(r, version, 0);
            if (version >= 1600) {
                skipUvParam(r, version, 1);
                skipUvParam(r, version, 2);
                r.skip(4);
                skipUvParam(r, version, 3);
                r.skip(4);
                skipUvParam(r, version, 4);
                skipUvParam(r, version, 5);
                r.skip(4);
            }
            if (version >= 1801) r.skip(4);
            if (version >= 10) r.skip(4);
            if (version >= 9) {
                if (version < 15) r.skip(4);
                r.readFloat();
            }
            if (version >= 15) {
                for (let c = 0; c < 2; c++) {
                    const ct = r.readInt32();
                    if (ct === 1) r.skip(16);
                    else if (ct === 2) r.skip(32);
                    else if (ct === 4) { skipFCurveScalar(r); skipFCurveScalar(r); }
                }
            }
        }
        if (version >= 1600) {
            const flag = version >= 1605 ? r.readInt32() : 1;
            if (flag === 1) { r.skip(4); r.skip(r.readInt32()); r.skip(12); }
        }
        if (version >= 1602 && r.readInt32() === 1) r.skip(16);
        if (version >= 1603) softParticle = Math.max(softParticle, r.readFloat());
        if (version >= 1604) r.skip(8);

        const rtype = r.readInt32();
        let color = {start: [1, 1, 1, 1], end: null};
        let width = 1.0;
        let height = 1.0;
        if (rtype === 2) {
            r.skip(4);
            if (version < 3) alphaBlend = r.readInt32();
            r.readInt32(); // billboard
            color = readAllTypeColor(r, version);
            if (r.readInt32() === 1) r.skip(16);
            const pt = r.readInt32();
            if (pt === 1 || (pt === 0 && version >= 8)) {
                const coords = [];
                for (let k = 0; k < 8; k++) coords.push(r.readFloat());
                width = Math.max(0.05, Math.max(coords[0], coords[2], coords[4], coords[6]) - Math.min(coords[0], coords[2], coords[4], coords[6]));
                height = Math.max(0.05, Math.max(coords[1], coords[3], coords[5], coords[7]) - Math.min(coords[1], coords[3], coords[5], coords[7]));
            }
            if (version < 3) texIdx = r.readInt32();
        } else if (rtype === 3) {
            if (version >= 15) { const uvT = r.readInt32(); if (uvT === 1) r.skip(16); else if (uvT === 2) r.skip(4); }
            if (version >= 1700) r.skip(4);
            if (version < 3) alphaBlend = r.readInt32();
            r.readInt32();
            color = readAllTypeColor(r, version);
            if (r.readInt32() === 1) r.skip(8);
            const pt = r.readInt32();
            if (pt === 1 || (pt === 0 && version >= 8)) { width = Math.max(0.05, Math.abs(r.readFloat() - r.readFloat())); }
            if (version >= 13) r.readInt32();
            if (version < 3) texIdx = r.readInt32();
        }
        if (version >= 1 && r.readInt32() === 1) r.skip(44);
        if (version >= 1800 && r.readInt32() !== 0) return;

        if (rendered && typeId > 0) {
            outVisuals.push({
                typeId,
                priority,
                maxGen: maxGen <= 0 ? 64 : maxGen,
                infinite: maxGen <= 0,
                lifeSec: lifeFrames / EFFEKSEER_FPS,
                rate: Math.min(200, EFFEKSEER_FPS / Math.max(0.1, genTime)),
                texIdx,
                alphaBlend,
                zTest,
                zWrite,
                emissiveScaling,
                softParticle,
                color,
                width,
                height
            });
        }
        const childCount = r.remaining() >= 4 ? r.readInt32() : 0;
        for (let i = 0; i < childCount; i++) readNode(r, version, depth + 1, outVisuals);
    }

    function toLumenFxJson(rawInput, effectName = 'effekseer_effect') {
        const parsed = parseBinary(rawInput);
        const materials = {};
        const emitters = [];
        parsed.visualNodes.forEach((n, idx) => {
            const matKey = `efk_mat_${idx}`;
            const texPath = n.texIdx >= 0 && n.texIdx < parsed.colorTextures.length ? parsed.colorTextures[n.texIdx] : '';
            const texId = normalizeTexId(texPath);
            const mat = {
                fragment_shader: texId ? 'lumenfx:core/effect' : 'lumenfx:core/color',
                blend: blendName(n.alphaBlend),
                depth_test: n.zTest,
                depth_write: n.zWrite && n.alphaBlend === 0
            };
            if (texId) mat.textures = {Sampler0: texId};
            if (n.alphaBlend === 3) mat.blend_op = 'reverse_subtract';
            if (n.softParticle > 0.001) {
                mat.soft_particles = true;
                mat.soft_fade_distance = Number((n.softParticle * parsed.magnification).toFixed(4));
            }
            if (n.emissiveScaling > 1.01) {
                mat.hdr = true;
                mat.emissive_scale = n.emissiveScaling;
            }
            materials[matKey] = mat;

            const renderer = (n.typeId === 3 || n.typeId === 6) ? 'ribbon' : ((n.typeId === 4 || n.typeId === 5) ? 'mesh' : 'sprite');
            emitters.push({
                name: `${effectName}_${renderer}_${idx}`,
                renderer,
                material: matKey,
                duration: Math.max(0.5, Number(n.lifeSec.toFixed(3))),
                loop: n.infinite,
                max_particles: Math.max(4, Math.min(2048, n.maxGen * 2)),
                rate: Number(n.rate.toFixed(2)),
                lifetime: Number(n.lifeSec.toFixed(3)),
                width: Number((n.width * parsed.magnification).toFixed(4)),
                height: Number((n.height * parsed.magnification).toFixed(4)),
                color: n.color.end
                    ? {stops: [{time: 0.0, color: n.color.start}, {time: 1.0, color: n.color.end}]}
                    : n.color.start
            });
        });

        const out = {
            format_version: 1,
            materials,
            emitters,
            effekseer_metadata: {
                from_efkefc: parsed.fromContainer,
                container_version: parsed.containerVersion,
                binary_version: parsed.binaryVersion,
                magnification: parsed.magnification,
                color_textures: parsed.colorTextures
            }
        };
        if (parsed.lodDistances.length >= 3 && parsed.lodDistances.some(d => d > 0)) {
            out.lod = {distances: parsed.lodDistances};
        }
        return out;
    }

    function registerFormat() {
        return FormatRegistry.register({
            id: 'effekseer_efkefc',
            label: 'Effekseer (.efkefc / .efk)',
            extensions: ['efkefc', 'efk'],
            canParse,
            parseBinary,
            toLumenFxJson
        });
    }

    return {canParse, parseBinary, toLumenFxJson, registerFormat};
})();
