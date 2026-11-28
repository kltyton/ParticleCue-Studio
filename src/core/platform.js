const Platform = (() => {
    let cachedPath = null;
    let cachedCrypto = null;
    let cachedFullFs = null;
    const scopedFsCache = new Map();

    function getNative(moduleName, options) {
        const req = __pcRequireNative || __pcRequire;
        if (typeof req !== 'function') return null;
        try {
            return req(moduleName, options);
        } catch (_err) {
            return null;
        }
    }

    function pathMod() {
        if (cachedPath) return cachedPath;
        if (typeof PathModule !== 'undefined' && PathModule) {
            cachedPath = PathModule;
            return cachedPath;
        }
        cachedPath = getNative('path');
        return cachedPath;
    }

    function cryptoMod() {
        if (cachedCrypto) return cachedCrypto;
        cachedCrypto = getNative('crypto');
        return cachedCrypto;
    }

    function getFs(scope, message) {
        if (typeof isApp !== 'undefined' && !isApp) return null;
        const normalizedScope = scope ? normalizeFsPath(scope) : '';
        if (cachedFullFs) return cachedFullFs;
        if (normalizedScope && scopedFsCache.has(normalizedScope)) {
            return scopedFsCache.get(normalizedScope);
        }
        const opts = {};
        if (normalizedScope) opts.scope = normalizedScope;
        if (message) opts.message = message;
        const mod = getNative('fs', opts);
        if (mod) {
            if (normalizedScope) scopedFsCache.set(normalizedScope, mod);
            else cachedFullFs = mod;
            return mod;
        }
        // Fallback when full fs is already granted or global fs exists in older hosts
        if (!normalizedScope && typeof fs !== 'undefined' && fs && typeof fs.readFileSync === 'function') {
            cachedFullFs = fs;
            return cachedFullFs;
        }
        return null;
    }

    function normalizeFsPath(inputPath) {
        if (!inputPath || typeof inputPath !== 'string') return '';
        const pm = pathMod();
        const trimmed = inputPath.trim();
        if (!trimmed) return '';
        if (pm && typeof pm.normalize === 'function') {
            return pm.normalize(trimmed);
        }
        return trimmed;
    }

    function toPosixPath(inputPath) {
        if (!inputPath || typeof inputPath !== 'string') return '';
        return inputPath.replace(/\\/g, '/').replace(/\/+/g, '/');
    }

    function isAbsolutePath(inputPath) {
        if (!inputPath || typeof inputPath !== 'string') return false;
        const trimmed = inputPath.trim();
        if (/^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('\\\\') || trimmed.startsWith('/')) {
            return true;
        }
        const pm = pathMod();
        return Boolean(pm && pm.isAbsolute(trimmed));
    }

    function isVirtualPath(inputPath) {
        return typeof inputPath === 'string' && inputPath.startsWith('particlecue://');
    }

    function dirname(filePath) {
        if (!filePath || typeof filePath !== 'string') return '';
        const pm = pathMod();
        if (pm) return pm.dirname(filePath);
        const norm = toPosixPath(filePath);
        const idx = norm.lastIndexOf('/');
        return idx >= 0 ? norm.slice(0, idx) : '';
    }

    function basename(filePath) {
        if (!filePath || typeof filePath !== 'string') return '';
        const norm = toPosixPath(filePath);
        const parts = norm.split('/').filter(Boolean);
        return parts.length ? parts[parts.length - 1] : '';
    }

    function extname(filePath) {
        const base = basename(filePath);
        const idx = base.lastIndexOf('.');
        return idx > 0 ? base.slice(idx).toLowerCase() : '';
    }

    function joinPath(...segments) {
        const clean = segments.filter(s => typeof s === 'string' && s.length > 0);
        if (!clean.length) return '';
        const pm = pathMod();
        if (pm) return pm.join(...clean);
        return toPosixPath(clean.join('/'));
    }

    function resolvePath(baseDir, targetPath) {
        if (!targetPath || typeof targetPath !== 'string') return '';
        if (isVirtualPath(targetPath) || isAbsolutePath(targetPath)) {
            return isVirtualPath(targetPath) ? targetPath : normalizeFsPath(targetPath);
        }
        if (!baseDir) return normalizeFsPath(targetPath);
        const pm = pathMod();
        if (pm) return pm.resolve(baseDir, targetPath);
        return toPosixPath(`${baseDir}/${targetPath}`);
    }

    function relativePath(fromDir, toTarget) {
        if (!fromDir || !toTarget) return '';
        const pm = pathMod();
        if (!pm) return '';
        try {
            const rel = pm.relative(fromDir, toTarget);
            if (!rel || isAbsolutePath(rel)) return '';
            return toPosixPath(rel);
        } catch (_err) {
            return '';
        }
    }

    function pathKey(inputPath) {
        if (!inputPath || typeof inputPath !== 'string') return '';
        if (isVirtualPath(inputPath)) return inputPath;
        const norm = toPosixPath(normalizeFsPath(inputPath));
        const isWin = typeof SystemInfo !== 'undefined' && SystemInfo?.platform === 'win32';
        return isWin ? norm.toLowerCase() : norm;
    }

    function fileExists(filePath, scopeHint) {
        if (!filePath || isVirtualPath(filePath)) return false;
        const fsMod = getFs(scopeHint || dirname(filePath), 'Check whether linked particle assets exist on disk.');
        if (!fsMod) return false;
        try {
            return fsMod.existsSync(filePath) && fsMod.statSync(filePath).isFile();
        } catch (_err) {
            return false;
        }
    }

    function readTextFile(filePath, scopeHint) {
        if (!filePath || isVirtualPath(filePath)) return null;
        const fsMod = getFs(scopeHint || dirname(filePath), 'Read particle definitions referenced by the project.');
        if (fsMod) {
            try {
                if (!fsMod.existsSync(filePath)) return null;
                return fsMod.readFileSync(filePath, 'utf8');
            } catch (_err) {
                return null;
            }
        }
        return null;
    }

    function readBinaryFile(filePath, scopeHint) {
        if (!filePath || isVirtualPath(filePath)) return null;
        const fsMod = getFs(scopeHint || dirname(filePath), 'Read particle textures or binary dependencies referenced by the project.');
        if (fsMod) {
            try {
                if (!fsMod.existsSync(filePath)) return null;
                return fsMod.readFileSync(filePath);
            } catch (_err) {
                return null;
            }
        }
        return null;
    }

    function writeBinaryFile(filePath, data, scopeHint) {
        const dir = dirname(filePath);
        const fsMod = getFs(scopeHint || dir, 'Write exported project archive or extracted assets.');
        if (fsMod) {
            fsMod.mkdirSync(dir, {recursive: true});
            fsMod.writeFileSync(filePath, data);
            return true;
        }
        if (typeof Blockbench !== 'undefined' && typeof Blockbench.writeFile === 'function') {
            Blockbench.writeFile(filePath, {content: data, savetype: typeof data === 'string' ? 'text' : 'binary'});
            return true;
        }
        throw new Error(Locale.t('msg_desktop_required'));
    }

    function writeTextFile(filePath, content, scopeHint) {
        return writeBinaryFile(filePath, String(content ?? ''), scopeHint);
    }

    function readTextFileAsync(filePath) {
        return new Promise((resolve) => {
            const sync = readTextFile(filePath);
            if (sync !== null) {
                resolve(sync);
                return;
            }
            if (typeof Blockbench !== 'undefined' && typeof Blockbench.read === 'function') {
                try {
                    Blockbench.read([filePath], {errorbox: false}, (files) => {
                        if (files && files[0] && typeof files[0].content === 'string') {
                            resolve(files[0].content);
                        } else {
                            resolve(null);
                        }
                    });
                    return;
                } catch (_err) {}
            }
            resolve(null);
        });
    }

    function listFilesRecursive(rootDir, options = {}) {
        const fsMod = getFs(rootDir, 'Scan the chosen asset root folder to locate missing particle definitions and textures.');
        if (!fsMod) {
            throw new Error(Locale.t('msg_desktop_required'));
        }
        const maxFiles = options.maxFiles || 25000;
        const filterExt = Array.isArray(options.extensions)
            ? new Set(options.extensions.map(e => e.toLowerCase()))
            : null;
        const results = [];
        const stack = [normalizeFsPath(rootDir)];

        while (stack.length && results.length < maxFiles) {
            const current = stack.pop();
            let entries;
            try {
                entries = fsMod.readdirSync(current, {withFileTypes: true});
            } catch (_err) {
                continue;
            }
            for (const entry of entries) {
                if (results.length >= maxFiles) break;
                const full = joinPath(current, entry.name);
                if (entry.isDirectory()) {
                    if (entry.name === '.git' || entry.name === 'node_modules') continue;
                    stack.push(full);
                } else if (entry.isFile()) {
                    const lowerName = entry.name.toLowerCase();
                    if (filterExt) {
                        const ext = extname(lowerName);
                        if (!filterExt.has(ext)) continue;
                    }
                    results.push({
                        fullPath: full,
                        relPath: relativePath(rootDir, full) || entry.name,
                        name: entry.name,
                        lowerName
                    });
                }
            }
        }
        return results;
    }

    function sha256(data) {
        const c = cryptoMod();
        if (c && typeof c.createHash === 'function') {
            const h = c.createHash('sha256');
            if (typeof data === 'string') h.update(data, 'utf8');
            else h.update(data);
            return h.digest('hex');
        }
        // Pure-JS FNV-1a 64-bit fallback for web/restricted environments
        const str = typeof data === 'string'
            ? data
            : (data instanceof Uint8Array ? Array.from(data).join(',') : String(data));
        let h1 = 0x811c9dc5;
        let h2 = 0x9e3779b9;
        for (let i = 0; i < str.length; i++) {
            const ch = str.charCodeAt(i);
            h1 ^= ch;
            h1 = Math.imul(h1, 0x01000193);
            h2 ^= (ch + i);
            h2 = Math.imul(h2, 0x01000193);
        }
        return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
    }

    function bytesToBase64(bytes) {
        if (typeof Buffer !== 'undefined') {
            return Buffer.from(bytes).toString('base64');
        }
        let binary = '';
        const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        for (let i = 0; i < arr.length; i++) binary += String.fromCharCode(arr[i]);
        return btoa(binary);
    }

    function base64ToUint8Array(b64) {
        if (typeof Buffer !== 'undefined') {
            const buf = Buffer.from(b64, 'base64');
            return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        }
        const binary = atob(b64);
        const arr = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
        return arr;
    }

    function toFileUrl(filePath) {
        if (!filePath || typeof filePath !== 'string') return '';
        if (filePath.startsWith('data:') || filePath.startsWith('file://') || filePath.startsWith('blob:')) {
            return filePath;
        }
        const posix = toPosixPath(normalizeFsPath(filePath));
        const encoded = posix.split('/').map((seg, idx) => {
            if (idx === 0 && /^[a-zA-Z]:$/.test(seg)) return seg;
            return encodeURIComponent(seg);
        }).join('/');
        return encoded.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`;
    }

    function guessMimeType(filePath) {
        const ext = extname(filePath);
        switch (ext) {
            case '.png': return 'image/png';
            case '.jpg':
            case '.jpeg': return 'image/jpeg';
            case '.webp': return 'image/webp';
            case '.tga': return 'image/x-tga';
            case '.json': return 'application/json';
            default: return 'application/octet-stream';
        }
    }

    function binaryToDataUrl(bytes, mime) {
        return `data:${mime || 'application/octet-stream'};base64,${bytesToBase64(bytes)}`;
    }

    function dataUrlToBinary(dataUrl) {
        if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
        const comma = dataUrl.indexOf(',');
        if (comma < 0) return null;
        const meta = dataUrl.slice(5, comma);
        const payload = dataUrl.slice(comma + 1);
        const mime = meta.split(';')[0] || 'application/octet-stream';
        const isBase64 = meta.includes(';base64');
        const bytes = isBase64
            ? base64ToUint8Array(payload)
            : new TextEncoder().encode(decodeURIComponent(payload));
        return {mime, bytes};
    }

    function validateArchiveEntryPath(rawName) {
        if (typeof rawName !== 'string' || !rawName.length) {
            return {ok: false, reason: 'Empty archive entry path'};
        }
        if (rawName.includes('\0')) {
            return {ok: false, reason: `Null byte in entry path: ${rawName}`};
        }
        if (rawName.includes('\\')) {
            return {ok: false, reason: `Backslash path separator not allowed in portable ZIP: ${rawName}`};
        }
        if (rawName.startsWith('/') || /^[a-zA-Z]:/.test(rawName)) {
            return {ok: false, reason: `Absolute or drive-prefixed entry path not allowed: ${rawName}`};
        }
        const trimmed = rawName.endsWith('/') ? rawName.slice(0, -1) : rawName;
        const segments = trimmed.split('/');
        for (const seg of segments) {
            if (!seg || seg === '.' || seg === '..') {
                return {ok: false, reason: `Invalid or traversal segment in entry path: ${rawName}`};
            }
            if (/[<>:"|?*]/.test(seg)) {
                return {ok: false, reason: `Illegal filename character in entry path: ${rawName}`};
            }
            if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(seg)) {
                return {ok: false, reason: `Reserved Windows device name in entry path: ${rawName}`};
            }
        }
        return {ok: true, normalized: trimmed};
    }

    function sanitizeFilename(name) {
        const cleaned = String(name || 'asset')
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
            .replace(/\s+/g, '_')
            .replace(/^\.+/, '');
        return cleaned || 'asset';
    }

    function pickDirectory(options = {}) {
        if (typeof Blockbench !== 'undefined' && typeof Blockbench.pickDirectory === 'function') {
            return Blockbench.pickDirectory(options);
        }
        if (typeof Filesystem !== 'undefined' && typeof Filesystem.pickDirectory === 'function') {
            return Filesystem.pickDirectory(options);
        }
        return null;
    }

    function readPngDimensions(bytes) {
        if (!bytes || bytes.length < 24) return null;
        if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4E || bytes[3] !== 0x47) return null;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const width = view.getUint32(16, false);
        const height = view.getUint32(20, false);
        if (width > 0 && height > 0) return {width, height};
        return null;
    }

    return {
        getNative,
        getFs,
        pathMod,
        normalizeFsPath,
        toPosixPath,
        isAbsolutePath,
        isVirtualPath,
        dirname,
        basename,
        extname,
        joinPath,
        resolvePath,
        relativePath,
        pathKey,
        fileExists,
        readTextFile,
        readTextFileAsync,
        readBinaryFile,
        writeTextFile,
        writeBinaryFile,
        listFilesRecursive,
        sha256,
        bytesToBase64,
        base64ToUint8Array,
        toFileUrl,
        guessMimeType,
        binaryToDataUrl,
        dataUrlToBinary,
        validateArchiveEntryPath,
        sanitizeFilename,
        pickDirectory,
        readPngDimensions
    };
})();
