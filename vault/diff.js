/**
 * Vault packing and manifest diffing. Pure functions — no SillyTavern imports.
 */

import { jsonBytes, parseJson } from './util.js';
import { makeZip, readZip } from './zip.js';

export const KIND_SECTIONS = [
    { kind: 'world', section: 'worlds', title: 'lorebooks' },
    { kind: 'character', section: 'characters', title: 'characters' },
    { kind: 'personaAvatar', section: 'personas', title: 'personas' },
    { kind: 'chat', section: 'chats', title: 'chats' },
    { kind: 'group', section: 'groups', title: 'groups' },
    { kind: 'groupChat', section: 'groupChats', title: 'group chats' },
];

/**
 * @param {object} manifest
 * @param {Array<{path: string, bytes: Uint8Array}>} files
 * @returns {Promise<Uint8Array>}
 */
export async function packVault(manifest, files) {
    const entries = [{ path: 'manifest.json', bytes: jsonBytes(manifest) }];
    for (const file of files) {
        entries.push({ path: file.path, bytes: file.bytes });
    }
    return makeZip(entries);
}

/**
 * @param {ArrayBuffer|Uint8Array} input
 * @returns {Promise<{manifest: object, files: Map<string, Uint8Array>}>}
 */
export async function unpackVault(input) {
    const files = await readZip(input);
    const raw = files.get('manifest.json');
    if (!raw) throw new Error('not a vault: manifest.json is missing');

    const manifest = parseJson(raw);
    if (manifest.format !== 'stvault') throw new Error('not a vault: bad format tag');
    if (!(manifest.version >= 1)) throw new Error('unsupported vault version');

    files.delete('manifest.json');
    return { manifest, files };
}

function indexByKey(manifest) {
    const index = new Map();
    for (const file of manifest.files || []) {
        index.set(file.kind + '\u0000' + file.key, file);
    }
    return index;
}

/**
 * Structural diff between two vault manifests.
 * @returns {{sections: Object<string, {added: object[], removed: object[], changed: object[], total: number}>, totals: {added: number, removed: number, changed: number}}}
 */
export function diffManifests(before, after) {
    const left = indexByKey(before || { files: [] });
    const right = indexByKey(after || { files: [] });
    const sections = {};
    const totals = { added: 0, removed: 0, changed: 0 };

    for (const { kind, section } of KIND_SECTIONS) {
        const entry = { added: [], removed: [], changed: [], total: 0 };

        for (const [key, file] of right) {
            if (file.kind !== kind) continue;
            const old = left.get(key);
            if (!old) {
                entry.added.push(file);
                totals.added++;
            } else if (old.sha256 !== file.sha256) {
                entry.changed.push(file);
                totals.changed++;
            }
        }
        for (const [key, file] of left) {
            if (file.kind !== kind) continue;
            if (!right.has(key)) {
                entry.removed.push(file);
                totals.removed++;
            }
        }

        entry.total = entry.added.length + entry.removed.length + entry.changed.length;
        sections[section] = entry;
    }

    return { sections, totals };
}

function worldEntries(book) {
    const entries = (book && book.entries) || {};
    const map = new Map();
    for (const uid of Object.keys(entries)) {
        const entry = entries[uid] || {};
        const label = String(entry.comment || entry.key || entry.content || uid).trim().slice(0, 80) || uid;
        map.set(uid, { uid, label, content: String(entry.content || ''), enabled: !!entry.enabled });
    }
    return map;
}

/**
 * Entry-level diff of two lorebook payloads.
 */
export function diffWorlds(before, after) {
    const left = worldEntries(before);
    const right = worldEntries(after);
    const added = [];
    const removed = [];
    const changed = [];

    for (const [uid, entry] of right) {
        const old = left.get(uid);
        if (!old) added.push(entry);
        else if (old.content !== entry.content || old.enabled !== entry.enabled || old.label !== entry.label) {
            changed.push({ before: old, after: entry });
        }
    }
    for (const [uid, entry] of left) {
        if (!right.has(uid)) removed.push(entry);
    }

    return { added, removed, changed };
}

/**
 * Message-level diff of two chat payloads.
 */
export function diffChats(before, after) {
    const left = Array.isArray(before) ? before : [];
    const right = Array.isArray(after) ? after : [];
    const delta = right.length - left.length;
    let edited = false;

    const shared = Math.min(left.length, right.length);
    for (let i = 0; i < shared; i++) {
        if (JSON.stringify(left[i]) !== JSON.stringify(right[i])) {
            edited = true;
            break;
        }
    }

    return { before: left.length, after: right.length, delta, edited };
}
