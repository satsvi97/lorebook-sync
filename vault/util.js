/**
 * Small pure helpers shared by the vault modules. No SillyTavern imports,
 * so they can be unit-tested in Node.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function toBytes(text) {
    return encoder.encode(text);
}

export function fromBytes(bytes) {
    return decoder.decode(bytes);
}

export function jsonBytes(value) {
    return encoder.encode(JSON.stringify(value, null, 2));
}

export function parseJson(bytes) {
    return JSON.parse(decoder.decode(bytes));
}

export async function sha256Hex(bytes) {
    if (globalThis.crypto && globalThis.crypto.subtle) {
        const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    throw new Error('sha256 is not available');
}

const CYRILLIC = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e', 'ж': 'zh', 'з': 'z',
    'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r',
    'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch',
    'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya',
    'і': 'i', 'ї': 'yi', 'є': 'ye', 'ґ': 'g', 'ў': 'u',
    'ä': 'a', 'å': 'a', 'ö': 'o', 'ø': 'o', 'æ': 'ae', 'ë': 'e',
};

/**
 * Turns an arbitrary title into a file-name safe slug. Keeps latin and
 * transliterates Cyrillic, so vaults stay readable on any filesystem.
 */
export function slug(value, fallback = 'untitled') {
    const source = String(value == null ? '' : value).toLowerCase();
    let out = '';
    for (const char of source) {
        if (/[a-z0-9]/.test(char)) out += char;
        else if (CYRILLIC[char] != null) out += CYRILLIC[char];
        else if (/[\s._-]/.test(char)) out += '-';
    }
    out = out.replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    return out || fallback;
}

/**
 * File name that survives a round-trip through a zip path: keeps the original
 * name where possible and only replaces characters that break paths.
 */
export function safeName(value, fallback = 'untitled') {
    const source = String(value == null ? '' : value).trim();
    const cleaned = source
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
        .replace(/\s+/g, ' ')
        .replace(/^\.+/, '')
        .slice(0, 120);
    return cleaned || fallback;
}

export function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return value + ' B';
    if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB';
    if (value < 1024 * 1024 * 1024) return (value / 1024 / 1024).toFixed(1) + ' MB';
    return (value / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

export function formatDate(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return String(iso || '');
    const pad = n => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
        ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}
