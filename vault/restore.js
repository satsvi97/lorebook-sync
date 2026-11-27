/**
 * Restore a vault back into SillyTavern. Always two steps:
 * planRestore() builds a dry-run plan, applyRestore() executes it.
 */

import { getContext } from '../../../../extensions.js';
import { getRequestHeaders } from '../../../../../script.js';
import { listCharacters, listChats, listGroups, listWorlds, readSettings } from './collect.js';
import { parseJson } from './util.js';

/**
 * SillyTavern 1.12.x ignores the omitContentType hint and always returns
 * Content-Type: application/json, which breaks multipart uploads.
 */
export function formHeaders() {
    const headers = getRequestHeaders();
    if (typeof Headers !== 'undefined' && headers instanceof Headers) {
        headers.delete('Content-Type');
        return headers;
    }
    const copy = Object.assign({}, headers);
    delete copy['Content-Type'];
    delete copy['content-type'];
    return copy;
}

async function postJson(path, body) {    const response = await fetch(path, {
        method: 'POST',
        headers: getRequestHeaders(),
        body: JSON.stringify(body || {}),
    });
    if (!response.ok) {
        throw new Error(path + ': HTTP ' + response.status);
    }
    const text = await response.text();
    if (!text) return null;
    try {
        return JSON.parse(text);
    } catch (err) {
        return text;
    }
}

/**
 * Live state used for the dry run. Only listings, no content download.
 */
export async function readLiveState(manifest) {
    const scope = (manifest && manifest.scope) || {};
    const state = {
        worlds: new Set(),
        characters: new Map(),
        chats: new Map(),
        groups: new Set(),
        personas: new Set(),
    };

    if (scope.worlds) {
        for (const world of await listWorlds()) {
            const name = typeof world === 'string' ? world : world.name;
            if (name) state.worlds.add(name);
        }
    }

    if (scope.characters || scope.chats) {
        const characters = await listCharacters();
        for (const character of characters) {
            if (!character || !character.avatar) continue;
            state.characters.set(character.avatar, character.name);
        }
    }

    if (scope.chats) {
        for (const avatar of state.characters.keys()) {
            try {
                const chats = await listChats(avatar);
                state.chats.set(avatar, new Set(chats.map(function (chat) {
                    return String(chat.file_name || chat.file_id || '').replace(/\.jsonl$/i, '');
                })));
            } catch (err) {
                state.chats.set(avatar, new Set());
            }
        }
    }

    if (scope.groups) {
        for (const group of await listGroups()) {
            if (group && group.id) state.groups.add(group.id);
        }
    }

    if (scope.personas) {
        const settings = await readSettings();
        const personas = (settings.power_user && settings.power_user.personas) || {};
        for (const avatar of Object.keys(personas)) state.personas.add(avatar);
    }

    return state;
}

/**
 * @returns {Promise<{items: object[], summary: {create: number, overwrite: number, skip: number}}>}
 */
export async function planRestore(manifest, options = {}) {
    const mode = options.mode === 'overwrite' ? 'overwrite' : 'add-only';
    const state = options.state || await readLiveState(manifest);
    const items = [];
    const summary = { create: 0, overwrite: 0, skip: 0 };

    for (const file of manifest.files || []) {
        let exists = false;
        let target = '';

        if (file.kind === 'world') {
            exists = state.worlds.has(file.key);
            target = file.key;
        } else if (file.kind === 'character') {
            exists = state.characters.has(file.key);
            target = file.name;
        } else if (file.kind === 'personaAvatar' || file.kind === 'personas') {
            exists = file.kind === 'personas' ? state.personas.size > 0 : state.personas.has(file.key);
            target = file.name;
        } else if (file.kind === 'chat') {
            const chats = state.chats.get(file.character);
            exists = !!(chats && chats.has(file.fileName));
            target = file.characterName ? file.characterName + ' / ' + file.fileName : file.fileName;
        } else if (file.kind === 'group') {
            exists = state.groups.has(file.key);
            target = file.name;
        } else if (file.kind === 'groupChat') {
            exists = false;
            target = file.name;
        }

        let action = 'create';
        if (exists) action = mode === 'overwrite' ? 'overwrite' : 'skip';
        summary[action === 'create' ? 'create' : action === 'overwrite' ? 'overwrite' : 'skip']++;
        items.push({ kind: file.kind, key: file.key, name: target, action });
    }

    return { items, summary, mode };
}

async function restoreWorld(file, bytes, mode) {
    const book = parseJson(bytes);
    const name = file.key;
    await postJson('/api/worldinfo/edit', { name, data: book });
    return name;
}

async function restoreCharacter(file, bytes) {
    const form = new FormData();
    const blob = new Blob([bytes], { type: 'image/png' });
    form.append('avatar', blob, file.key);
    form.append('file_type', 'png');
    form.append('preserved_name', file.key.replace(/\.png$/i, ''));
    const response = await fetch('/api/characters/import', {
        method: 'POST',
        headers: formHeaders(),
        body: form,
    });
    if (!response.ok) throw new Error('characters/import: HTTP ' + response.status);
    const data = await response.json().catch(() => null);
    if (data && data.error) throw new Error('characters/import: rejected');
    return file.name;
}

async function restorePersonaAvatar(file, bytes) {
    const form = new FormData();
    form.append('avatar', new Blob([bytes]), file.key);
    form.append('overwrite_name', file.key);
    const response = await fetch('/api/avatars/upload', {
        method: 'POST',
        headers: formHeaders(),
        body: form,
    });
    if (!response.ok) throw new Error('avatars/upload: HTTP ' + response.status);
    return file.name;
}

async function restorePersonasIndex(bytes, mode) {
    const data = parseJson(bytes);
    const context = getContext();
    const powerUser = context.powerUserSettings || {};
    powerUser.personas = powerUser.personas || {};
    powerUser.persona_descriptions = powerUser.persona_descriptions || {};

    let merged = 0;
    for (const avatar of Object.keys(data.personas || {})) {
        if (mode !== 'overwrite' && powerUser.personas[avatar]) continue;
        powerUser.personas[avatar] = data.personas[avatar];
        const description = (data.persona_descriptions || {})[avatar];
        if (description) {
            powerUser.persona_descriptions[avatar] = Object.assign(
                {}, powerUser.persona_descriptions[avatar] || {}, description);
        }
        merged++;
    }

    if (merged > 0 && typeof context.saveSettings === 'function') {
        await context.saveSettings();
    }
    return merged + ' personas';
}

async function restoreChat(file, bytes) {
    const chat = parseJson(bytes);
    await postJson('/api/chats/save', {
        avatar_url: file.character,
        file_name: String(file.fileName).replace(/\.jsonl$/i, ''),
        chat,
        force: true,
    });
    return file.characterName + ' / ' + file.fileName;
}

async function restoreGroup(file, bytes) {
    const group = parseJson(bytes);
    await postJson('/api/groups/edit', group);
    return group.name || group.id;
}

async function restoreGroupChat(file, bytes) {
    const chat = parseJson(bytes);
    await postJson('/api/chats/group/save', { id: file.key, chat });
    return file.name;
}

const ORDER = ['world', 'character', 'personaAvatar', 'personas', 'chat', 'group', 'groupChat'];

/**
 * @param {object} manifest
 * @param {Map<string, Uint8Array>} files
 * @param {object} plan result of planRestore
 * @param {object} options {onProgress}
 */
export async function applyRestore(manifest, files, plan, options = {}) {
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : function () {};
    const skip = new Set(plan.items.filter(item => item.action === 'skip').map(item => item.kind + '\u0000' + item.key));
    const results = { restored: 0, skipped: 0, failed: 0, errors: [] };
    const total = (manifest.files || []).length;
    let done = 0;

    for (const kind of ORDER) {
        for (const file of manifest.files || []) {
            if (file.kind !== kind) continue;
            const bytes = files.get(file.path);
            done++;
            if (skip.has(kind + '\u0000' + file.key)) {
                results.skipped++;
                continue;
            }
            if (!bytes) {
                results.failed++;
                results.errors.push(file.path + ': missing in archive');
                continue;
            }

            onProgress({ label: file.kind + ': ' + (file.name || file.key), done, total });
            try {
                if (kind === 'world') await restoreWorld(file, bytes);
                else if (kind === 'character') await restoreCharacter(file, bytes);
                else if (kind === 'personaAvatar') await restorePersonaAvatar(file, bytes);
                else if (kind === 'personas') await restorePersonasIndex(bytes, plan.mode);
                else if (kind === 'chat') await restoreChat(file, bytes);
                else if (kind === 'group') await restoreGroup(file, bytes);
                else if (kind === 'groupChat') await restoreGroupChat(file, bytes);
                results.restored++;
            } catch (err) {
                results.failed++;
                results.errors.push((file.name || file.path) + ': ' + err.message);
                console.warn('[vault] restore failed', file.path, err);
            }
        }
    }

    onProgress({ label: 'done', done: total, total });
    return results;
}
