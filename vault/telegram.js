/**
 * Telegram transport: the vault zip goes into the user's own private channel,
 * and one pinned message holds the version index (same trick as tavo-sync).
 *
 * Bot API answers with Access-Control-Allow-Origin: *, so the browser talks to
 * it directly — the bot token never leaves this machine. Requests are multipart
 * only: a JSON body would trigger a CORS preflight that api.telegram.org rejects.
 */

import { formatBytes, formatDate } from './util.js';

const API = 'https://api.telegram.org';
const FILE_API = 'https://api.telegram.org/file';
const INDEX_HEAD = '🗄 Lorebook Sync · версии';
const INDEX_MAX = 20;
const UPLOAD_LIMIT = 50 * 1024 * 1024;
const DOWNLOAD_LIMIT = 20 * 1024 * 1024;

export function buildIndexText(entries) {
    const lines = [INDEX_HEAD, ''];
    entries.slice(0, INDEX_MAX).forEach(function (entry, index) {
        lines.push((index + 1) + '. ' + entry.date + ' · ' + entry.size + ' · ' + entry.name + ' · ' + entry.fileId);
    });
    lines.push('', 'Индекс обновляет расширение Lorebook Sync.');
    return lines.join('\n');
}

export function parseIndexText(text) {
    const entries = [];
    for (const line of String(text || '').split('\n')) {
        const match = line.match(/^\d+\.\s+(.+)$/);
        if (!match) continue;
        const parts = match[1].split(' · ');
        if (parts.length < 4) continue;
        entries.push({
            date: parts[0],
            size: parts[1],
            name: parts[2],
            fileId: parts.slice(3).join(' · '),
        });
    }
    return entries;
}

function fields(values) {
    const form = new FormData();
    for (const key of Object.keys(values)) {
        const value = values[key];
        if (value !== undefined && value !== null) {
            form.append(key, value);
        }
    }
    return form;
}

async function call(token, method, body) {
    // Telegram answers 400 with an empty body to an empty multipart request,
    // so parameterless methods (getMe) go as GET instead.
    if (body && typeof body.keys === 'function' && Array.from(body.keys()).length === 0) {
        body = null;
    }

    let response;
    let data = null;
    /* Telegram отвечает 429 и 502 под серией запросов; после паузы те же вызовы проходят. */
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            response = await fetch(API + '/bot' + token + '/' + method,
                body ? { method: 'POST', body } : { method: 'GET' });
        } catch (err) {
            throw new Error('network: ' + err.message);
        }

        try {
            data = await response.json();
        } catch (err) {
            data = null;
        }

        const retryAfter = data && data.parameters && data.parameters.retry_after;
        const transient = response.status === 429 || response.status >= 500;
        if (!transient || attempt === 2) break;
        const wait = Math.min(retryAfter ? retryAfter * 1000 : 1500 * (attempt + 1), 10000);
        await new Promise(resolve => setTimeout(resolve, wait));
    }

    if (!data || !data.ok) {
        const description = (data && data.description) || ('HTTP ' + response.status);
        const retry = data && data.parameters && data.parameters.retry_after;
        throw new Error(description + (retry ? ' (retry in ' + retry + 's)' : ''));
    }
    return data.result;
}

export async function checkBot(token, chatId) {
    const me = await call(token, 'getMe', fields({}));
    if (!chatId) {
        return { me, chat: null, member: null };
    }
    const chat = await call(token, 'getChat', fields({ chat_id: chatId }));
    let member = null;
    try {
        member = await call(token, 'getChatMember', fields({ chat_id: chatId, user_id: me.id }));
    } catch (err) {
        member = null;
    }
    return { me, chat, member };
}

export async function listVersions(token, chatId) {
    const chat = await call(token, 'getChat', fields({ chat_id: chatId }));
    const pinned = chat.pinned_message;
    if (!pinned || !/Lorebook Sync/.test(pinned.text || '')) {
        return [];
    }
    return parseIndexText(pinned.text);
}

async function writeIndex(token, chatId, entries) {
    const text = buildIndexText(entries);
    const chat = await call(token, 'getChat', fields({ chat_id: chatId }));
    const pinned = chat.pinned_message;

    if (pinned && !pinned.document && /Lorebook Sync/.test(pinned.text || '')) {
        try {
            await call(token, 'editMessageText', fields({
                chat_id: chatId,
                message_id: pinned.message_id,
                text: text,
            }));
            return;
        } catch (err) {
            console.warn('[lorebook-sync] index edit failed, reposting', err);
        }
    }

    const sent = await call(token, 'sendMessage', fields({ chat_id: chatId, text: text }));
    await call(token, 'pinChatMessage', fields({
        chat_id: chatId,
        message_id: sent.message_id,
        disable_notification: 'true',
    }));
}

export async function sendVault(options) {
    const token = options.token;
    const chatId = options.chatId;
    const blob = options.blob;
    const filename = options.filename;

    if (blob.size > UPLOAD_LIMIT) {
        throw new Error('file is ' + formatBytes(blob.size) + ', the bot can upload at most 50 MB');
    }

    const body = new FormData();
    body.append('chat_id', chatId);
    if (options.caption) {
        body.append('caption', options.caption);
    }
    body.append('document', new File([blob], filename, { type: 'application/zip' }));

    const message = await call(token, 'sendDocument', body);
    const document = message.document || {};

    const entries = await listVersions(token, chatId).catch(function () { return []; });
    entries.unshift({
        date: formatDate(new Date().toISOString()),
        size: formatBytes(document.file_size || blob.size),
        name: filename,
        fileId: document.file_id,
    });
    await writeIndex(token, chatId, entries);

    return { messageId: message.message_id, entries };
}

/* Сам файл Telegram отдаёт без Access-Control-Allow-Origin, поэтому браузер не может
   прочитать его через fetch — только скачать по ссылке в Загрузки.
   shortcut: без локального прокси импорт из канала идёт через файл на диске, когда прокси появится — вернуть чтение байтов. */
export async function vaultFileUrl(token, entry) {
    const file = await call(token, 'getFile', fields({ file_id: entry.fileId }));
    if (!file.file_path) {
        throw new Error('Telegram did not return a file path');
    }
    if (file.file_size && file.file_size > DOWNLOAD_LIMIT) {
        throw new Error('file is ' + formatBytes(file.file_size) + ', the bot can download at most 20 MB');
    }
    return FILE_API + '/bot' + token + '/' + file.file_path;
}

/* ------------------------------------------------------------------ */
/* UI                                                                  */
/* ------------------------------------------------------------------ */

function escapeHtml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function initTelegramUi(hooks) {
    const t = hooks.t;
    const status = hooks.status || function () {};
    const busy = hooks.busy || function () {};
    const getSettings = hooks.getSettings;
    const persist = hooks.persist;

    const tokenField = jQuery('#ls_tg_token');
    const chatField = jQuery('#ls_tg_chat');
    const box = jQuery('#ls_tg_versions');
    if (!tokenField.length || !chatField.length) {
        return;
    }

    const settings = getSettings();
    tokenField.val(settings.tgToken || '');
    chatField.val(settings.tgChatId || '');

    function save() {
        const current = getSettings();
        current.tgToken = String(tokenField.val() || '').trim();
        current.tgChatId = String(chatField.val() || '').trim();
        persist();
    }

    tokenField.on('input change', save);
    chatField.on('input change', save);

    jQuery('#ls_tg_toggle').on('click', function () {
        const isText = tokenField.attr('type') === 'text';
        if (isText) { tokenField.attr('type', 'password'); } else { tokenField.removeAttr('type'); }
        jQuery(this).text(isText ? 'Show' : 'Hide');
    });

    function credentials() {
        const current = getSettings();
        if (!current.tgToken) {
            status(t('tgNeedToken'), 'error');
            return null;
        }
        if (!current.tgChatId) {
            status(t('tgNeedChat'), 'error');
            return null;
        }
        return current;
    }

    function renderVersions(entries) {
        if (!entries || !entries.length) {
            box.html('<small class="ls-vault-hint">' + escapeHtml(t('tgEmpty')) + '</small>');
            return;
        }
        const rows = entries.map(function (entry, index) {
            return '' +
                '<div class="ls-vault-row">' +
                    '<div class="ls-vault-row-main">' +
                        '<div class="ls-vault-row-title">' + escapeHtml(entry.date) + '</div>' +
                        '<div class="ls-vault-row-sub">' + escapeHtml(entry.size + ' · ' + entry.name) + '</div>' +
                    '</div>' +
                    '<div class="ls-vault-row-actions">' +
                        '<div class="menu_button ls-tg-pull" data-index="' + index + '">' +
                            escapeHtml(t('tgPull')) + '</div>' +
                    '</div>' +
                '</div>';
        }).join('');
        box.html('<div class="ls-vault-rows">' + rows + '</div>');
        box.data('entries', entries);
    }

    async function refresh() {
        const current = credentials();
        if (!current) return;
        busy(true);
        status(t('tgLoading'), 'info');
        try {
            const entries = await listVersions(current.tgToken, current.tgChatId);
            renderVersions(entries);
            status(t('tgCount').replace('{n}', entries.length), entries.length ? 'ok' : 'muted');
        } catch (err) {
            console.error('[lorebook-sync] telegram list failed', err);
            box.empty();
            status(t('tgListFailed') + err.message, 'error');
        } finally {
            busy(false);
        }
    }

    jQuery('#ls_tg_check').on('click', async function () {
        const current = credentials();
        if (!current) return;
        busy(true);
        status(t('tgChecking'), 'info');
        try {
            const result = await checkBot(current.tgToken, current.tgChatId);
            const title = (result.chat && (result.chat.title || result.chat.username)) || current.tgChatId;
            const rights = result.member && (result.member.status === 'administrator' || result.member.status === 'creator')
                ? t('tgRightsAdmin')
                : t('tgRightsNo');
            status(t('tgBotOk')
                .replace('{user}', '@' + result.me.username)
                .replace('{chat}', title)
                .replace('{rights}', rights), rights === t('tgRightsAdmin') ? 'ok' : 'error');
        } catch (err) {
            status(t('tgCheckFailed') + err.message, 'error');
        } finally {
            busy(false);
        }
    });

    jQuery('#ls_tg_send').on('click', async function () {
        const current = credentials();
        if (!current) return;
        if (typeof hooks.buildBackup !== 'function') return;

        busy(true);
        try {
            const backup = await hooks.buildBackup();
            if (!backup) return;
            status(t('tgSending'), 'info');
            const result = await sendVault({
                token: current.tgToken,
                chatId: current.tgChatId,
                blob: backup.blob,
                filename: backup.filename,
            });
            renderVersions(result.entries);
            status(t('tgSent').replace('{name}', backup.filename), 'ok');
        } catch (err) {
            console.error('[lorebook-sync] telegram send failed', err);
            status(t('tgSendFailed') + err.message, 'error');
        } finally {
            busy(false);
        }
    });

    jQuery('#ls_tg_refresh').on('click', refresh);

    box.on('click', '.ls-tg-pull', async function () {
        const current = credentials();
        if (!current) return;
        const entries = box.data('entries') || [];
        const entry = entries[Number(jQuery(this).attr('data-index'))];
        if (!entry) return;

        busy(true);
        status(t('tgPulling'), 'info');
        try {
            const url = await vaultFileUrl(current.tgToken, entry);
            const link = document.createElement('a');
            link.href = url;
            link.rel = 'noopener';
            document.body.appendChild(link);
            link.click();
            link.remove();
            status(t('tgPulled').replace('{name}', entry.name), 'ok');
        } catch (err) {
            console.error('[lorebook-sync] telegram download failed', err);
            status(t('tgPullFailed') + err.message, 'error');
        } finally {
            busy(false);
        }
    });

    renderVersions([]);
}
