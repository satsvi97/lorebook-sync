/**
 * Snapshot collector: reads everything that matters from SillyTavern through
 * its own API and turns it into a portable vault (manifest + file list).
 */

import { getContext } from '../../../../extensions.js';
import { getRequestHeaders } from '../../../../../script.js';
import { jsonBytes, safeName, sha256Hex, slug, toBytes } from './util.js';

export const VAULT_FORMAT = 'stvault';
export const VAULT_VERSION = 1;

export const DEFAULT_SCOPE = {
    worlds: true,
    characters: true,
    personas: true,
    chats: true,
    groups: true,
};

function headers() {
    return getRequestHeaders();
}

async function postJson(path, body) {
    const response = await fetch(path, {
        method: 'POST',
        headers: headers(),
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

async function getBytes(url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(url + ': HTTP ' + response.status);
    }
    return new Uint8Array(await response.arrayBuffer());
}

export async function listWorlds() {
    // SillyTavern has no /api/worldinfo/list; the canonical list arrives with
    // the settings payload as `world_names`.
    const settings = await readSettings();
    if (Array.isArray(settings.world_names)) {
        return settings.world_names.map(name => ({ name }));
    }
    try {
        const list = await postJson('/api/worldinfo/list', {});
        return Array.isArray(list) ? list : [];
    } catch (err) {
        return [];
    }
}

export async function listCharacters() {
    const list = await postJson('/api/characters/all', {});
    return Array.isArray(list) ? list : [];
}

export async function listChats(avatar) {
    const list = await postJson('/api/characters/chats', { avatar_url: avatar });
    return Array.isArray(list) ? list : [];
}

export async function listGroups() {
    const list = await postJson('/api/groups/all', {});
    return Array.isArray(list) ? list : [];
}

export async function readSettings() {
    const settings = await postJson('/api/settings/get', {});
    return settings && typeof settings === 'object' ? settings : {};
}

/**
 * Collect a full vault.
 * @param {object} options
 * @param {object} options.scope which categories to include
 * @param {(state: {label: string, done: number, total: number|null}) => void} options.onProgress
 * @param {string} options.generatorVersion
 * @returns {Promise<{manifest: object, files: Array<{path: string, bytes: Uint8Array}>}>}
 */
export async function collectVault(options = {}) {
    const scope = Object.assign({}, DEFAULT_SCOPE, options.scope || {});
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : function () {};
    const files = [];
    const entries = [];
    const counts = { worlds: 0, characters: 0, personas: 0, chats: 0, groups: 0, groupChats: 0 };

    async function addFile(path, bytes, meta) {
        files.push({ path, bytes });
        entries.push(Object.assign({
            path,
            bytes: bytes.length,
            sha256: await sha256Hex(bytes),
        }, meta));
    }

    if (scope.worlds) {
        const worlds = await listWorlds();
        let done = 0;
        for (const world of worlds) {
            const name = typeof world === 'string' ? world : world.name;
            if (!name) continue;
            onProgress({ label: 'world: ' + name, done, total: worlds.length });
            try {
                const book = await postJson('/api/worldinfo/get', { name });
                const rel = 'worlds/' + safeName(name) + '.json';
                await addFile(rel, jsonBytes(book), { kind: 'world', key: name, name });
                counts.worlds++;
            } catch (err) {
                console.warn('[vault] world failed', name, err);
            }
            done++;
        }
    }

    if (scope.characters) {
        const characters = await listCharacters();
        let done = 0;
        for (const character of characters) {
            if (!character || !character.avatar) continue;
            onProgress({ label: 'character: ' + character.name, done, total: characters.length });
            try {
                const bytes = await getBytes('/characters/' + encodeURIComponent(character.avatar));
                await addFile('characters/' + safeName(character.avatar), bytes, {
                    kind: 'character',
                    key: character.avatar,
                    name: character.name || character.avatar,
                });
                counts.characters++;
            } catch (err) {
                console.warn('[vault] character failed', character.name, err);
            }
            done++;
        }
    }

    if (scope.personas) {
        // powerUserSettings from the client is authoritative: /api/settings/get
        // can come back without the persona block.
        const context = getContext();
        const powerUser = (context && context.powerUserSettings)
            || ((await readSettings()).power_user || {});
        const personas = powerUser.personas || {};
        const descriptions = powerUser.persona_descriptions || {};
        const avatars = Object.keys(personas);
        onProgress({ label: 'personas', done: 0, total: avatars.length });

        if (avatars.length) {
            await addFile('personas/index.json', jsonBytes({
                personas,
                persona_descriptions: descriptions,
            }), { kind: 'personas', key: 'personas', name: 'personas' });
        }
        counts.personas = avatars.length;

        let done = 0;
        for (const avatar of avatars) {
            onProgress({ label: 'persona: ' + personas[avatar], done, total: avatars.length });
            try {
                const bytes = await getBytes('/User%20Avatars/' + encodeURIComponent(avatar));
                await addFile('personas/avatars/' + safeName(avatar), bytes, {
                    kind: 'personaAvatar',
                    key: avatar,
                    name: personas[avatar] || avatar,
                });
            } catch (err) {
                /* built-in or missing avatar is not fatal */
            }
            done++;
        }
    }

    if (scope.chats) {
        const characters = await listCharacters();
        let done = 0;
        for (const character of characters) {
            if (!character || !character.avatar) continue;
            const folder = slug(character.name || character.avatar, 'character');
            let chats = [];
            try {
                chats = await listChats(character.avatar);
            } catch (err) {
                console.warn('[vault] chats list failed', character.name, err);
            }
            onProgress({ label: 'chats: ' + character.name, done, total: characters.length });
            for (const chat of chats) {
                if (!chat || !chat.file_name) continue;
                try {
                    const chatName = String(chat.file_name || chat.file_id || '').replace(/\.jsonl$/i, '');
                    const messages = await postJson('/api/chats/get', {
                        avatar_url: character.avatar,
                        file_name: chatName,
                    });
                    if (!Array.isArray(messages)) {
                        throw new Error('chat is empty or unreadable');
                    }
                    const rel = 'chats/' + folder + '/' + safeName(chatName) + '.json';
                    await addFile(rel, jsonBytes(messages), {
                        kind: 'chat',
                        key: folder + '/' + chatName,
                        name: chatName,
                        character: character.avatar,
                        characterName: character.name,
                        fileName: chatName,
                    });
                    counts.chats++;
                } catch (err) {
                    console.warn('[vault] chat failed', character.name, chat.file_name, err);
                }
            }
            done++;
        }
    }

    if (scope.groups) {
        const groups = await listGroups();
        let done = 0;
        for (const group of groups) {
            if (!group || !group.id) continue;
            onProgress({ label: 'group: ' + group.name, done, total: groups.length });
            const folder = slug(group.name || group.id, 'group');
            await addFile('groups/' + folder + '.json', jsonBytes(group), {
                kind: 'group',
                key: group.id,
                name: group.name || group.id,
            });
            counts.groups++;

            for (const chatId of group.chats || []) {
                try {
                    const messages = await postJson('/api/chats/group/get', { id: chatId });
                    await addFile('group-chats/' + folder + '/' + safeName(chatId) + '.json', jsonBytes(messages), {
                        kind: 'groupChat',
                        key: chatId,
                        name: chatId,
                        groupId: group.id,
                        groupName: group.name,
                    });
                    counts.groupChats++;
                } catch (err) {
                    console.warn('[vault] group chat failed', group.name, chatId, err);
                }
            }
            done++;
        }
    }

    const context = getContext();
    const manifest = {
        format: VAULT_FORMAT,
        version: VAULT_VERSION,
        createdAt: new Date().toISOString(),
        generator: {
            name: 'lorebook-sync',
            version: options.generatorVersion || '0.0.0',
        },
        scope,
        counts,
        files: entries,
    };

    return { manifest, files };
}
