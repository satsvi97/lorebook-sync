/**
 * Minimal ZIP writer / reader without dependencies.
 * Uses deflate-raw through CompressionStream when available (Chrome 80+, Node 18+),
 * falls back to stored entries.
 *
 * Works in the SillyTavern browser context and in Node for tests.
 */

const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        table[i] = c >>> 0;
    }
    return table;
})();

export function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
        crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const hasCompression = typeof CompressionStream === 'function' && typeof Response === 'function';

async function deflateRaw(bytes) {
    if (!hasCompression) return null;
    try {
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
        const buffer = await new Response(stream).arrayBuffer();
        return new Uint8Array(buffer);
    } catch (err) {
        return null;
    }
}

async function inflateRaw(bytes) {
    if (!hasCompression) throw new Error('deflate is not supported in this browser');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
}

function u16(value) {
    return new Uint8Array([value & 0xff, (value >>> 8) & 0xff]);
}

function u32(value) {
    return new Uint8Array([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]);
}

function dosTimestamp(date) {
    const d = date || new Date();
    const time = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() / 2) & 0x1f);
    const day = (((d.getFullYear() - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f);
    return { time: time & 0xffff, date: day & 0xffff };
}

function concat(chunks) {
    let size = 0;
    for (const chunk of chunks) size += chunk.length;
    const out = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.length;
    }
    return out;
}

/**
 * Build a ZIP archive.
 * @param {Array<{path: string, bytes: Uint8Array}>} entries
 * @param {{compress?: boolean}} options
 * @returns {Promise<Uint8Array>}
 */
export async function makeZip(entries, options = {}) {
    const compress = options.compress !== false;
    const stamp = dosTimestamp(options.date);
    const localChunks = [];
    const centralChunks = [];
    let offset = 0;

    for (const entry of entries) {
        const nameBytes = encoder.encode(entry.path);
        const raw = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes);
        const crc = crc32(raw);

        let body = compress ? await deflateRaw(raw) : null;
        let method = 8;
        if (!body || body.length >= raw.length) {
            body = raw;
            method = 0;
        }

        const flags = 0x0800; // UTF-8 names
        const local = concat([
            u32(0x04034b50),
            u16(20),
            u16(flags),
            u16(method),
            u16(stamp.time),
            u16(stamp.date),
            u32(crc),
            u32(body.length),
            u32(raw.length),
            u16(nameBytes.length),
            u16(0),
            nameBytes,
        ]);

        localChunks.push(local, body);

        centralChunks.push(concat([
            u32(0x02014b50),
            u16(20),
            u16(20),
            u16(flags),
            u16(method),
            u16(stamp.time),
            u16(stamp.date),
            u32(crc),
            u32(body.length),
            u32(raw.length),
            u16(nameBytes.length),
            u16(0),
            u16(0),
            u16(0),
            u16(0),
            u32(0),
            u32(offset),
            nameBytes,
        ]));

        offset += local.length + body.length;
    }

    const central = concat(centralChunks);
    const end = concat([
        u32(0x06054b50),
        u16(0),
        u16(0),
        u16(entries.length),
        u16(entries.length),
        u32(central.length),
        u32(offset),
        u16(0),
    ]);

    return concat([...localChunks, central, end]);
}

/**
 * Read a ZIP archive.
 * @param {ArrayBuffer|Uint8Array} input
 * @returns {Promise<Map<string, Uint8Array>>}
 */
export async function readZip(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);

    let eocd = -1;
    const stop = Math.max(0, bytes.length - 0xffff - 22);
    for (let i = bytes.length - 22; i >= stop; i--) {
        if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0) throw new Error('not a zip archive');

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint16(eocd + 10, true);
    let cursor = view.getUint32(eocd + 16, true);

    const files = new Map();

    for (let i = 0; i < count; i++) {
        if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error('broken central directory');
        const method = view.getUint16(cursor + 10, true);
        const compressedSize = view.getUint32(cursor + 20, true);
        const nameLength = view.getUint16(cursor + 28, true);
        const extraLength = view.getUint16(cursor + 30, true);
        const commentLength = view.getUint16(cursor + 32, true);
        const localOffset = view.getUint32(cursor + 42, true);
        const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));

        if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('broken local header: ' + name);
        const localNameLength = view.getUint16(localOffset + 26, true);
        const localExtraLength = view.getUint16(localOffset + 28, true);
        const dataStart = localOffset + 30 + localNameLength + localExtraLength;
        const body = bytes.subarray(dataStart, dataStart + compressedSize);

        files.set(name, method === 8 ? await inflateRaw(body) : body.slice());
        cursor += 46 + nameLength + extraLength + commentLength;
    }

    return files;
}
