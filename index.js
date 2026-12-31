/**
 * Lorebook Sync — SillyTavern extension
 * Syncs lorebooks, characters, personas and chats to Notion databases.
 *
 * v0.2: four independent categories, each with its own Notion database.
 */

import { extension_settings, getContext } from '../../../extensions.js';
import { getRequestHeaders, eventSource, event_types } from '../../../../script.js';
import { initVaultUi } from './vault/ui.js';
import { initTelegramUi } from './vault/telegram.js';
import { initPanel } from './panel.js';

const MODULE_NAME = 'lorebook-sync';
const EXT_VERSION = '0.13.1';

console.info('Lorebook Sync v' + EXT_VERSION + ' loaded');
const NOTION_API = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';

// Database the author uses for testing. Users can change it in settings.
const DEFAULT_DATABASE_ID = '4154bb5f-cb35-807f-ad57-ed82105923bc';

const DB_KEYS = {
    lorebooks: 'lorebooksDb',
    characters: 'charactersDb',
    personas: 'personasDb',
    chats: 'chatsDb',
};

const CAT_LABELS = {
    lorebooks: 'Лорбуки',
    characters: 'Персонажи',
    personas: 'Персоны',
    chats: 'Чаты',
};

const LANGS = ['ru', 'en', 'uk', 'sv'];

const I18N = {
    ru: {
        desc: 'Синхронизация данных SillyTavern в базы Notion.',
        show: 'Show',
        hide: 'Hide',
        test: 'Проверить связь',
        syncAll: 'Синхронизировать всё',
        create: 'Создать недостающие базы',
        findDbs: '🔍 Подобрать автоматически',
        parentLabel: 'ID страницы Notion для новых баз (необязательно)',
        parentPlaceholder: 'page id',
        databases: 'Базы Notion',
        lorebooks: '📚 Лорбуки',
        characters: '🎭 Персонажи',
        personas: '🧑 Персоны',
        chats: '💬 Чаты',
        includeEmpty: 'включать пустые лорбуки',
        chatLimit: 'чатов на персонажа',
        msgLimit: 'сообщений в чате',
        rewriteChats: 'перезаписывать чаты целиком',
        autoTitle: '🤖 Авто-синхронизация',
        autoEnable: 'авто-синхронизация активного чата',
        autoEvery: 'каждые N сообщений',
        importTitle: '⬇ Импорт из Notion',
        importOverwrite: 'перезаписывать существующее',
        restoreLorebooks: 'Восстановить лорбуки',
        restoreCharacters: 'Восстановить персонажей',
        restorePersonas: 'Восстановить персон',
        restoreChats: 'Восстановить чаты',
        uploadAvatars: 'загружать аватары в карточки Notion',
        exportTitle: '📦 Экспорт в Markdown (Obsidian)',
        exportChats: 'включать чаты (может быть долго)',
        exportButton: 'Скачать .md архив',
        dbPlaceholder: 'database id',

        vaultTitle: '🗄 Локальный vault',
        vaultDesc: 'Полный бэкап одним файлом: лорбуки, карточки, персоны, чаты, группы. Это обычный ZIP — открывается двойным кликом, внутри manifest.json и папки с данными. Без Notion и без интернета.',
        vaultBackup: 'Сделать бэкап',
        vaultImport: 'Добавить файл…',
        vaultOverwrite: 'при восстановлении перезаписывать существующее',
        vaultHistoryTitle: 'История бэкапов',
        vaultSecWorlds: 'Лорбуки',
        vaultSecCharacters: 'Персонажи',
        vaultSecPersonas: 'Персоны',
        vaultSecChats: 'Чаты',
        vaultSecGroups: 'Группы',
        vaultSecGroupChats: 'Групповые чаты',
        vaultEmpty: 'Пока пусто. Первый бэкап — и данные перестанут быть заложниками одной установки.',
        vaultHistoryBroken: 'История недоступна: ',
        vaultPickScope: 'Выбери хотя бы один раздел для бэкапа.',
        vaultCollecting: 'Собираю данные…',
        vaultPacking: 'Упаковываю в .stvault…',
        vaultNoData: 'Нечего сохранять: в выбранных разделах пусто.',
        vaultSaved: 'Бэкап готов: {size} за {seconds} с. Скачан и сохранён в истории.',
        vaultSavedNoHistory: 'Бэкап готов: {size} за {seconds} с. Скачан, но в историю не попал (нет места в браузере).',
        vaultFailed: 'Ошибка: ',
        vaultDiff: 'Δ изменения',
        vaultDiffTitle: 'Изменения',
        vaultDiffNone: 'Изменений нет — содержимое идентично.',
        vaultChatEdited: 'правки внутри',
        vaultRestore: 'Восстановить',
        vaultDownload: 'Скачать',
        vaultDelete: 'Удалить',
        vaultDeleteConfirm: 'Удалить этот бэкап из истории? Файл на диске останется.',
        vaultDeleted: 'Бэкап удалён из истории.',
        vaultSnapshotMissing: 'Снапшот не найден в истории.',
        vaultPlanning: 'Сравниваю с текущим состоянием…',
        vaultPlanTitle: 'Что будет сделано',
        vaultPlanSummary: 'создать: {create} · перезаписать: {overwrite} · пропустить: {skip}',
        vaultApply: 'Применить',
        vaultCancel: 'Отмена',
        vaultRestoring: 'Восстанавливаю…',
        vaultRestored: 'Готово: восстановлено {ok}, пропущено {skipped}, ошибок {failed}.',
        vaultRestoreErrors: 'Не удалось восстановить',
        vaultReading: 'Читаю файл…',
        vaultImported: 'Файл добавлен в историю: {name}',
        vaultBadFile: 'Это не vault-файл: ',
        vaultCountWorlds: 'лорбуков: {n}',
        vaultCountCharacters: 'карт: {n}',
        vaultCountChats: 'чатов: {n}',
        vaultCountPersonas: 'персон: {n}',
        vaultCountGroups: 'групп: {n}',
        vaultCountEmpty: 'пусто',

        openPanel: 'Открыть панель',
        vaultSearchPlaceholder: 'Поиск по дате, объёму или содержимому',
        tabVault: 'Vault',
        tabNotion: 'Notion',
        tabAuto: 'Авто',
        tabImport: 'Импорт',
        tabExport: 'Экспорт',
        notionTitle: '📓 Notion',
        refreshDbs: '⟳ Обновить список баз',
        dbNotPicked: '— база не выбрана —',
        dbUnavailable: 'недоступна интеграции · {id}',
        dbUntitled: 'без названия',
        dbNeedToken: 'Сначала укажите Notion integration token.',
        dbListLoaded: 'Видно баз: {n}. Выбери нужную в списке.',
        dbListEmpty: 'Интеграция не видит ни одной базы. Проверь Share → Connections у базы в Notion.',
        dbListFailed: 'Список баз: ',

        tgTitle: '✈️ Telegram',
        tgDesc: 'Свой бот, свой приватный канал. Бэкап уходит файлом в канал, закреплённое сообщение в канале — список версий. Токен остаётся на этом компьютере, посредников нет.',
        tgHowto: 'Как завести за 2 минуты',
        tgHowtoBody: '1) @BotFather → /newbot → скопируй токен. 2) Создай приватный канал и добавь туда бота администратором с правом писать. 3) ID канала: перешли любое сообщение из канала боту @userinfobot, либо возьми число из ссылки t.me/c/…/… — вид -100…',
        tgChat: 'ID канала (или @username)',
        tgCheck: 'Проверить',
        tgSend: 'Отправить бэкап',
        tgRefresh: '⟳ Список версий',
        tgVersionsTitle: 'Версии в канале',
        tgPull: 'Забрать',
        tgNeedToken: 'Сначала вставь токен бота.',
        tgNeedChat: 'Укажи ID канала.',
        tgChecking: 'Проверяю бота и канал…',
        tgBotOk: 'Бот {user} · канал «{chat}» · права: {rights}',
        tgRightsAdmin: 'администратор',
        tgRightsNo: 'НЕ администратор — писать в канал не сможет',
        tgCheckFailed: 'Проверка не прошла: ',
        tgSending: 'Отправляю бэкап в канал…',
        tgSent: 'Бэкап в канале: {name}',
        tgSendFailed: 'Отправка не удалась: ',
        tgLoading: 'Читаю список версий…',
        tgCount: 'Версий в канале: {n}',
        tgListFailed: 'Список версий: ',
        tgEmpty: 'В канале пока нет версий. Первая же отправка создаст закреплённый список.',
        tgPulling: 'Готовлю файл из канала…',
        tgPulled: 'Файл {name} скачивается в «Загрузки». Открой «⬇ Импорт» и выбери его — Telegram не отдаёт файл браузеру напрямую.',
        tgPullFailed: 'Не удалось забрать: ',
        tabTelegram: 'Telegram',
    },
    en: {
        desc: 'Sync SillyTavern data to Notion databases.',
        show: 'Show',
        hide: 'Hide',
        test: 'Test connection',
        syncAll: 'Sync all',
        create: 'Create missing databases',
        findDbs: 'Match automatically',
        parentLabel: 'Notion page ID for new databases (optional)',
        parentPlaceholder: 'page id',
        databases: 'Notion databases',
        lorebooks: '📚 Lorebooks',
        characters: '🎭 Characters',
        personas: '🧑 Personas',
        chats: '💬 Chats',
        includeEmpty: 'include empty lorebooks',
        chatLimit: 'chats per character',
        msgLimit: 'messages per chat',
        rewriteChats: 'rewrite chats fully',
        autoTitle: '🤖 Auto-sync',
        autoEnable: 'auto-sync the active chat',
        autoEvery: 'every N messages',
        importTitle: '⬇ Import from Notion',
        importOverwrite: 'overwrite existing',
        restoreLorebooks: 'Restore lorebooks',
        restoreCharacters: 'Restore characters',
        restorePersonas: 'Restore personas',
        restoreChats: 'Restore chats',
        uploadAvatars: 'upload avatars into Notion cards',
        exportTitle: '📦 Export to Markdown (Obsidian)',
        exportChats: 'include chats (can be slow)',
        exportButton: 'Download .md archive',
        dbPlaceholder: 'database id',

        vaultTitle: '🗄 Local vault',
        vaultDesc: 'One-file backup: lorebooks, character cards, personas, chats, groups. It is a plain ZIP — double-click to open, manifest.json plus data folders inside. No Notion, no internet.',
        vaultBackup: 'Make backup',
        vaultImport: 'Add file…',
        vaultOverwrite: 'overwrite existing on restore',
        vaultHistoryTitle: 'Backup history',
        vaultSecWorlds: 'Lorebooks',
        vaultSecCharacters: 'Characters',
        vaultSecPersonas: 'Personas',
        vaultSecChats: 'Chats',
        vaultSecGroups: 'Groups',
        vaultSecGroupChats: 'Group chats',
        vaultEmpty: 'Nothing yet. One backup and your data stops depending on a single install.',
        vaultHistoryBroken: 'History unavailable: ',
        vaultPickScope: 'Pick at least one section to back up.',
        vaultCollecting: 'Collecting data…',
        vaultPacking: 'Packing .stvault…',
        vaultNoData: 'Nothing to save: selected sections are empty.',
        vaultSaved: 'Backup ready: {size} in {seconds}s. Downloaded and saved to history.',
        vaultSavedNoHistory: 'Backup ready: {size} in {seconds}s. Downloaded, but history write failed (browser storage full).',
        vaultFailed: 'Error: ',
        vaultDiff: 'Δ changes',
        vaultDiffTitle: 'Changes',
        vaultDiffNone: 'No changes — contents are identical.',
        vaultChatEdited: 'edits inside',
        vaultRestore: 'Restore',
        vaultDownload: 'Download',
        vaultDelete: 'Delete',
        vaultDeleteConfirm: 'Remove this backup from history? The file on disk stays.',
        vaultDeleted: 'Backup removed from history.',
        vaultSnapshotMissing: 'Snapshot not found in history.',
        vaultPlanning: 'Comparing with current state…',
        vaultPlanTitle: 'What will happen',
        vaultPlanSummary: 'create: {create} · overwrite: {overwrite} · skip: {skip}',
        vaultApply: 'Apply',
        vaultCancel: 'Cancel',
        vaultRestoring: 'Restoring…',
        vaultRestored: 'Done: restored {ok}, skipped {skipped}, failed {failed}.',
        vaultRestoreErrors: 'Could not restore',
        vaultReading: 'Reading file…',
        vaultImported: 'File added to history: {name}',
        vaultBadFile: 'Not a vault file: ',
        vaultCountWorlds: 'lorebooks: {n}',
        vaultCountCharacters: 'cards: {n}',
        vaultCountChats: 'chats: {n}',
        vaultCountPersonas: 'personas: {n}',
        vaultCountGroups: 'groups: {n}',
        vaultCountEmpty: 'empty',

        openPanel: 'Open panel',
        vaultSearchPlaceholder: 'Search by date, size or contents',
        tabVault: 'Vault',
        tabNotion: 'Notion',
        tabAuto: 'Auto',
        tabImport: 'Import',
        tabExport: 'Export',
        notionTitle: '📓 Notion',
        refreshDbs: '⟳ Refresh databases',
        dbNotPicked: '— no database —',
        dbUnavailable: 'not shared with integration · {id}',
        dbUntitled: 'untitled',
        dbNeedToken: 'Set the Notion integration token first.',
        dbListLoaded: 'Visible databases: {n}. Pick one in the list.',
        dbListEmpty: 'The integration sees no databases. Check Share → Connections in Notion.',
        dbListFailed: 'Database list: ',

        tgTitle: '✈️ Telegram',
        tgDesc: 'Your own bot, your own private channel. The backup is sent there as a file, and a pinned message in the channel is the version list. The token stays on this machine, no middleman.',
        tgHowto: 'Set up in 2 minutes',
        tgHowtoBody: '1) @BotFather → /newbot → copy the token. 2) Create a private channel and add the bot as an administrator with posting rights. 3) Channel ID: forward any channel message to @userinfobot, or take the number from a t.me/c/…/… link — it looks like -100…',
        tgChat: 'Channel ID (or @username)',
        tgCheck: 'Check',
        tgSend: 'Send backup',
        tgRefresh: '⟳ Version list',
        tgVersionsTitle: 'Versions in the channel',
        tgPull: 'Pull',
        tgNeedToken: 'Paste the bot token first.',
        tgNeedChat: 'Set the channel ID.',
        tgChecking: 'Checking the bot and the channel…',
        tgBotOk: 'Bot {user} · channel "{chat}" · rights: {rights}',
        tgRightsAdmin: 'administrator',
        tgRightsNo: 'NOT an administrator — it cannot post',
        tgCheckFailed: 'Check failed: ',
        tgSending: 'Sending the backup…',
        tgSent: 'Backup is in the channel: {name}',
        tgSendFailed: 'Send failed: ',
        tgLoading: 'Reading the version list…',
        tgCount: 'Versions in the channel: {n}',
        tgListFailed: 'Version list: ',
        tgEmpty: 'No versions yet. The first send creates the pinned list.',
        tgPulling: 'Preparing the file from the channel…',
        tgPulled: '{name} is downloading to your Downloads folder. Open “⬇ Import” and pick it — Telegram does not let the browser read the file directly.',
        tgPullFailed: 'Pull failed: ',
        tabTelegram: 'Telegram',
    },
    uk: {
        desc: 'Синхронізація даних SillyTavern у бази Notion.',
        show: 'Show',
        hide: 'Hide',
        test: 'Перевірити звʼязок',
        syncAll: 'Синхронізувати все',
        create: 'Створити відсутні бази',
        findDbs: '🔍 Знайти бази за назвою',
        parentLabel: 'ID сторінки Notion для нових баз (необовʼязково)',
        parentPlaceholder: 'page id',
        databases: 'Бази Notion',
        lorebooks: '📚 Лорбуки',
        characters: '🎭 Персонажі',
        personas: '🧑 Персони',
        chats: '💬 Чати',
        includeEmpty: 'включати порожні лорбуки',
        chatLimit: 'чатів на персонажа',
        msgLimit: 'повідомлень у чаті',
        rewriteChats: 'перезаписувати чати повністю',
        autoTitle: '🤖 Автосинхронізація',
        autoEnable: 'автосинхронізація активного чату',
        autoEvery: 'кожні N повідомлень',
        importTitle: '⬇ Імпорт з Notion',
        importOverwrite: 'перезаписувати наявне',
        restoreLorebooks: 'Відновити лорбуки',
        restoreCharacters: 'Відновити персонажів',
        restorePersonas: 'Відновити персон',
        uploadAvatars: 'завантажувати аватари в картки Notion',
        exportTitle: '📦 Експорт у Markdown (Obsidian)',
        exportChats: 'включати чати (може бути довго)',
        exportButton: 'Завантажити .md архів',
        dbPlaceholder: 'database id',
        vaultSearchPlaceholder: 'Пошук за датою, обсягом або вмістом',
    },
    sv: {
        desc: 'Synkronisera SillyTavern-data till Notion-databaser.',
        show: 'Show',
        hide: 'Hide',
        test: 'Testa anslutning',
        syncAll: 'Synka allt',
        create: 'Skapa saknade databaser',
        findDbs: 'Sök databaser efter namn',
        parentLabel: 'Notion-sid-ID för nya databaser (valfritt)',
        parentPlaceholder: 'page id',
        databases: 'Notion-databaser',
        lorebooks: '📚 Lorebooks',
        characters: '🎭 Karaktärer',
        personas: '🧑 Personer',
        chats: '💬 Chattar',
        includeEmpty: 'inkludera tomma lorebooks',
        chatLimit: 'chattar per karaktär',
        msgLimit: 'meddelanden per chatt',
        rewriteChats: 'skriv över chattar helt',
        autoTitle: '🤖 Autosynk',
        autoEnable: 'autosynka den aktiva chatten',
        autoEvery: 'var N:e meddelande',
        importTitle: '⬇ Importera från Notion',
        importOverwrite: 'skriv över befintliga',
        restoreLorebooks: 'Återställ lorebooks',
        restoreCharacters: 'Återställ karaktärer',
        restorePersonas: 'Återställ personer',
        uploadAvatars: 'ladda upp avatarer till Notion-kort',
        exportTitle: '📦 Exportera till Markdown (Obsidian)',
        exportChats: 'inkludera chattar (kan ta tid)',
        exportButton: 'Ladda ner .md-arkiv',
        dbPlaceholder: 'database id',
        vaultSearchPlaceholder: 'Sök efter datum, storlek eller innehåll',
    },
};

function t(key) {
    const lang = getSettings().lang || 'ru';
    const dict = I18N[lang] || I18N.ru;
    if (dict && dict[key] != null) {
        return dict[key];
    }
    return I18N.ru[key] != null ? I18N.ru[key] : key;
}

/**
 * 1.12.x always injects Content-Type: application/json, which breaks
 * multipart uploads; strip it for FormData requests.
 */
function formHeaders() {
    const headers = Object.assign({}, getRequestHeaders());
    delete headers['Content-Type'];
    delete headers['content-type'];
    return headers;
}

function applyLanguage() {    jQuery('.lorebook-sync-settings [data-ls-i18n]').each(function () {
        const key = jQuery(this).attr('data-ls-i18n');
        if (key) {
            jQuery(this).text(t(key));
        }
    });

    jQuery('.lorebook-sync-settings [data-ls-i18n-placeholder]').each(function () {
        const key = jQuery(this).attr('data-ls-i18n-placeholder');
        if (key) {
            jQuery(this).attr('placeholder', t(key));
        }
    });

    const lang = getSettings().lang || 'ru';
    jQuery('.lorebook-sync-settings .ls-lang')
        .removeClass('active')
        .filter('[data-ls-lang="' + lang + '"]')
        .addClass('active');

    if (panelApi && typeof panelApi.updateLabels === 'function') {
        panelApi.updateLabels();
    }

    const tokenField = jQuery('#ls_token');
    const toggle = jQuery('#ls_toggle_token');
    if (tokenField.length && toggle.length) {
        toggle.text(tokenField.attr('type') === 'text' ? t('hide') : t('show'));
    }
}

const defaultSettings = Object.freeze({
    enabled: true,
    lang: 'ru',
    token: '',
    lorebooksDb: DEFAULT_DATABASE_ID,
    charactersDb: '',
    personasDb: '',
    chatsDb: '',
    parentPageId: '',
    includeEmpty: false,
    chatLimit: 5,
    msgLimit: 300,
    rewriteChats: false,
    autoSyncEnabled: false,
    autoSyncEvery: 10,
    importOverwrite: false,
    uploadAvatars: true,
    exportChats: false,
    tgToken: '',
    tgChatId: '',
    lastSync: '',
});

function getSettings() {
    if (!extension_settings[MODULE_NAME]) {
        extension_settings[MODULE_NAME] = structuredClone(defaultSettings);
    }
    const settings = extension_settings[MODULE_NAME];
    for (const key of Object.keys(defaultSettings)) {
        if (!Object.hasOwn(settings, key)) {
            settings[key] = defaultSettings[key];
        }
    }
    // Migrate the single-database config from v0.1.
    if (settings.databaseId) {
        if (!settings.lorebooksDb) {
            settings.lorebooksDb = settings.databaseId;
        }
        delete settings.databaseId;
    }
    return settings;
}

function persist() {
    const context = getContext();
    const settings = getSettings();

    // A freshly initialised block (for example after a partial settings load)
    // must never overwrite a configured one: heal from the mirror first.
    if (!settings.token && !settings.lorebooksDb && !settings.charactersDb
        && !settings.personasDb && !settings.chatsDb) {
        healSettingsFromMirror(settings);
    }

    mirrorSettings(settings);
    try {
        if (typeof context.saveSettingsDebounced === 'function') {
            context.saveSettingsDebounced();
        } else if (typeof context.saveSettings === 'function') {
            context.saveSettings();
        }
    } catch (err) {
        console.warn('Lorebook Sync: settings save failed', err);
    }
}

/**
 * A stale Tavern tab can save its old extension_settings over the fresh ones
 * (token and database ids vanish). The mirror in localStorage heals that on the
 * next load; empties are never written into it, so a stale tab cannot erase it.
 */
const MIRROR_KEY = 'lorebook-sync.settings-mirror';
const MIRROR_FIELDS = ['token', 'lorebooksDb', 'charactersDb', 'personasDb', 'chatsDb', 'parentPageId', 'tgToken', 'tgChatId'];

function mirrorSettings(settings) {
    try {
        const payload = {};
        let hasValue = false;
        for (const key of MIRROR_FIELDS) {
            payload[key] = settings[key] || '';
            if (payload[key]) {
                hasValue = true;
            }
        }
        if (!hasValue) {
            return;
        }
        localStorage.setItem(MIRROR_KEY, JSON.stringify(payload));
    } catch (err) {
        console.warn('Lorebook Sync: mirror write failed', err);
    }
}

function healSettingsFromMirror(settings) {
    try {
        const raw = localStorage.getItem(MIRROR_KEY);
        if (!raw) {
            return false;
        }
        const saved = JSON.parse(raw) || {};
        let changed = false;
        for (const key of MIRROR_FIELDS) {
            if (!settings[key] && saved[key]) {
                settings[key] = saved[key];
                changed = true;
            }
        }
        return changed;
    } catch (err) {
        return false;
    }
}

function shortId(id) {
    const value = String(id || '');
    // Notion ids share a long prefix, so the tail is what actually tells them apart.
    return value.length > 10 ? ('…' + value.slice(-6)) : value;
}

function setDbField(category, value) {
    jQuery('.lorebook-sync-settings [data-dbcat="' + category + '"], #ls_db_' + category).val(value);
}

/* ------------------------------------------------------------------ */
/* UI helpers                                                          */
/* ------------------------------------------------------------------ */

function timestamp() {
    return new Date().toLocaleTimeString();
}

const LS_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
function prefersReducedMotion() {
    try { return window.matchMedia(LS_MOTION_QUERY).matches; } catch (err) { return false; }
}

/** Морфинг текста (fade + blur) для смены подписи/статуса. */
function lsMorphText(el, text, ms) {
    if (!el) return;
    const prev = el.textContent;
    if (prev === text) return;
    if (prefersReducedMotion() || typeof el.animate !== 'function') {
        el.textContent = text;
        return;
    }
    const duration = ms || 170;
    const token = String((Number(el.dataset.lsMorphToken) || 0) + 1);
    el.dataset.lsMorphToken = token;
    const out = el.animate(
        [{ opacity: 1, filter: 'blur(0)', transform: 'translateY(0)' }, { opacity: 0, filter: 'blur(3px)', transform: 'translateY(-2px)' }],
        { duration: Math.round(duration * 0.5), easing: 'ease-in', fill: 'forwards' },
    );
    out.finished.then(function () {
        if (el.dataset.lsMorphToken !== token) return;
        el.textContent = text;
        const back = el.animate(
            [{ opacity: 0, filter: 'blur(3px)', transform: 'translateY(2px)' }, { opacity: 1, filter: 'blur(0)', transform: 'translateY(0)' }],
            { duration: Math.round(duration * 0.7), easing: 'cubic-bezier(.22,1,.36,1)' },
        );
        back.finished.then(function () { if (el.dataset.lsMorphToken === token) out.cancel && out.cancel(); }).catch(function () {});
    }).catch(function () {
        if (el.dataset.lsMorphToken === token) el.textContent = text;
    });
}

function setStatus(text, kind) {
    const hub = document.getElementById('ls_hub_state');
    if (hub) {
        hub.classList.remove('ls-ok', 'ls-error', 'ls-info', 'ls-muted');
        hub.classList.add('ls-' + (kind || 'info'));
        lsMorphText(hub, String(text));
    }

    const area = document.getElementById('ls_log');
    if (!area) {
        console.log('Lorebook Sync:', text);
        return;
    }
    const line = document.createElement('div');
    line.className = 'ls-line ls-' + (kind || 'info');
    line.textContent = '[' + timestamp() + '] ' + text;
    area.appendChild(line);
    let extra = area.childElementCount - 300;
    while (extra-- > 0 && area.firstElementChild) {
        area.firstElementChild.remove();
    }
    // без чтения scrollHeight: браузер сам ограничивает значение максимумом
    area.scrollTop = 1e9;
}

function setProgress(text) {
    const el = document.getElementById('ls_progress');
    if (el) el.textContent = text || '';
}

/* ---- кольцо → галочка: состояние кнопок и спиннера панели ---- */

const LS_ACTION_ICON = '<span class="ls-ico" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false">'
    + '<circle class="ls-ico-track" cx="12" cy="12" r="8.5"/>'
    + '<circle class="ls-ico-arc" cx="12" cy="12" r="8.5"/>'
    + '<path class="ls-ico-check" d="M7.5 12.5l3 3 6-6.5"/>'
    + '<path class="ls-ico-x" d="M8.5 8.5l7 7M15.5 8.5l-7 7"/>'
    + '</svg></span>';

const BUSY_SELECTOR = '.ls-sync-btn, #ls_test, #ls_sync_all, #ls_create_dbs, #ls_find_dbs, #ls_restore_lorebooks, #ls_restore_characters, #ls_restore_personas, #ls_export_md';

function ensureLsIcon(el) {
    if (el && !el.querySelector(':scope > .ls-ico')) {
        el.insertAdjacentHTML('afterbegin', LS_ACTION_ICON);
    }
}

function setLsButtonState(el, state, resetMs) {
    if (!el) return;
    ensureLsIcon(el);
    clearTimeout(el._lsResetTimer);
    el.dataset.lsState = state;
    el.setAttribute('aria-busy', state === 'busy' ? 'true' : 'false');
    if (state === 'done' || state === 'error') {
        el._lsResetTimer = setTimeout(function () {
            if (el.dataset.lsState === state) el.dataset.lsState = 'idle';
        }, resetMs || 1200);
    }
}

let spinnerTimer = 0;
function setSpinnerState(state) {
    const el = document.getElementById('ls_spinner');
    if (!el) return;
    clearTimeout(spinnerTimer);
    el.dataset.state = state;
    if (state === 'done' || state === 'error') {
        spinnerTimer = setTimeout(function () {
            const current = document.getElementById('ls_spinner');
            if (current && current.dataset.state === state) current.dataset.state = 'idle';
        }, 1200);
    }
}

let busyTrigger = null;

// Клик по кнопке-действию (div.menu_button в ST не получает фокус) — запоминаем,
// чтобы показать на ней кольцо → галочку.
document.addEventListener('click', function (event) {
    const button = event.target && event.target.closest
        ? event.target.closest(BUSY_SELECTOR)
        : null;
    if (button) busyTrigger = button;
}, true);

function setBusy(busy) {
    jQuery(BUSY_SELECTOR).each(function () {
        const el = this;
        el.classList.toggle('disabled', busy);
        el.setAttribute('aria-disabled', busy ? 'true' : 'false');
        if (!el.querySelector(':scope > .ls-ico')) {
            ensureLsIcon(el);
        }
    });
    const panel = document.getElementById('ls_panel');
    if (panel) panel.classList.toggle('is-busy', busy);
    const settings = document.querySelector('.lorebook-sync-settings');
    if (settings && settings !== panel) settings.classList.toggle('is-busy', busy);

    if (busy) {
        if (busyTrigger && busyTrigger.isConnected) {
            setLsButtonState(busyTrigger, 'busy');
        }
        setSpinnerState('busy');
    } else {
        if (busyTrigger && busyTrigger.isConnected) {
            setLsButtonState(busyTrigger, 'done');
        }
        busyTrigger = null;
        const spinner = document.getElementById('ls_spinner');
        if (spinner && spinner.dataset.state === 'busy') setSpinnerState('done');
    }
}

/* ------------------------------------------------------------------ */
/* Notion API                                                          */
/* ------------------------------------------------------------------ */

async function notionRequest(path, options) {
    const opts = options || {};
    const settings = getSettings();
    const headers = Object.assign(
        {
            'Authorization': 'Bearer ' + settings.token,
            'Notion-Version': NOTION_VERSION,
        },
        opts.headers || {},
    );
    if (opts.body) {
        headers['Content-Type'] = 'application/json';
    }

    // Notion allows roughly 3 requests per second; retry politely on 429.
    for (let attempt = 0; ; attempt++) {
        const response = await fetch(NOTION_API + path, {
            method: opts.method || 'GET',
            headers,
            body: opts.body ? JSON.stringify(opts.body) : undefined,
        });

        if (response.status === 429 && attempt < 4) {
            const retryAfter = Number(response.headers.get('retry-after') || '1');
            const wait = Math.min(30000, Math.max(700, retryAfter * 1000));
            await new Promise(function (resolve) {
                setTimeout(resolve, wait);
            });
            continue;
        }

        const text = await response.text();
        let data = {};
        if (text) {
            try {
                data = JSON.parse(text);
            } catch (err) {
                data = { message: text };
            }
        }

        if (!response.ok) {
            const message = (data && data.message) ? data.message : ('Notion HTTP ' + response.status);
            throw new Error(message);
        }

        return data;
    }
}

const titlePropertyCache = {};

async function getTitleProperty(databaseId) {
    if (titlePropertyCache[databaseId]) {
        return titlePropertyCache[databaseId];
    }
    const db = await notionRequest('/databases/' + databaseId);
    const properties = db.properties || {};
    const found = Object.keys(properties).find(function (name) {
        return properties[name].type === 'title';
    });
    const result = found || 'Name';
    titlePropertyCache[databaseId] = result;
    return result;
}

function avatarUrlForCharacter(character) {
    if (!character || !character.avatar) {
        return null;
    }
    return '/characters/' + encodeURIComponent(character.avatar);
}

function avatarUrlForPersona(avatar) {
    if (!avatar) {
        return null;
    }
    return '/User%20Avatars/' + encodeURIComponent(avatar);
}

async function uploadAvatarImage(url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error('avatar HTTP ' + response.status);
    }

    const blob = await response.blob();
    const filename = decodeURIComponent(url.split('/').pop() || 'avatar.png');

    const created = await notionRequest('/file_uploads', {
        method: 'POST',
        body: {
            filename,
            content_type: blob.type || 'image/png',
        },
    });

    const form = new FormData();
    form.append('file', blob, filename);

    const send = await fetch(created.upload_url, {
        method: 'POST',
        headers: {
            'Authorization': 'Bearer ' + getSettings().token,
            'Notion-Version': NOTION_VERSION,
        },
        body: form,
    });
    if (!send.ok) {
        throw new Error('avatar upload HTTP ' + send.status);
    }

    return created.id;
}

async function setPageAvatar(pageId, uploadId) {
    await notionRequest('/pages/' + pageId, {
        method: 'PATCH',
        body: {
            icon: { type: 'file_upload', file_upload: { id: uploadId } },
            cover: { type: 'file_upload', file_upload: { id: uploadId } },
        },
    });
}

async function applyAvatar(pageId, url, label) {
    if (!url) {
        return false;
    }
    try {
        const uploadId = await uploadAvatarImage(url);
        await setPageAvatar(pageId, uploadId);
        setStatus('🖼 ' + label + ': аватар загружен', 'ok');
        return true;
    } catch (err) {
        setStatus('🖼 ' + label + ': аватар пропущен — ' + err.message, 'muted');
        return false;
    }
}

function hashString(input) {
    const value = String(input == null ? '' : input);
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
}

const SYNC_PROPERTY = 'Sync';
const syncPropertyCache = {};

/**
 * Adds a "Sync" rich_text property to the database once, so pages can
 * remember what was already written without scanning all blocks.
 */
async function ensureSyncProperty(databaseId) {
    if (!databaseId || syncPropertyCache[databaseId]) {
        return;
    }
    const db = await notionRequest('/databases/' + databaseId);
    const properties = db.properties || {};
    if (!properties[SYNC_PROPERTY] || properties[SYNC_PROPERTY].type !== 'rich_text') {
        const body = { properties: {} };
        body.properties[SYNC_PROPERTY] = { rich_text: {} };
        await notionRequest('/databases/' + databaseId, { method: 'PATCH', body });
    }
    syncPropertyCache[databaseId] = true;
}

function markerValue(text) {
    try {
        return decodeURIComponent(text);
    } catch (err) {
        return text;
    }
}

function encodeMarker(data) {
    // Values can contain spaces (avatar files), so they are URL-encoded.
    return '⟦ls:v1 ' + Object.keys(data).map(function (key) {
        return key + '=' + encodeURIComponent(data[key]);
    }).join(' ') + '⟧';
}

function parseMarker(text) {
    const match = /^⟦ls:v1\s+(.+?)⟧$/.exec(String(text || '').trim());
    if (!match) {
        return null;
    }
    const result = {};
    for (const pair of match[1].split(/\s+/)) {
        const eq = pair.indexOf('=');
        if (eq > 0) {
            result[pair.slice(0, eq)] = markerValue(pair.slice(eq + 1));
        }
    }
    return result;
}

function readMarker(page) {
    const property = page && page.properties && page.properties[SYNC_PROPERTY];
    if (!property || !Array.isArray(property.rich_text)) {
        return null;
    }
    const text = property.rich_text.map(function (part) {
        return part.plain_text || (part.text && part.text.content) || '';
    }).join('');
    return parseMarker(text);
}

async function writeMarker(pageId, data) {
    await notionRequest('/pages/' + pageId, {
        method: 'PATCH',
        body: {
            properties: {
                [SYNC_PROPERTY]: {
                    rich_text: [{ type: 'text', text: { content: encodeMarker(data) } }],
                },
            },
        },
    });
}

async function createPage(databaseId, title) {
    const property = await getTitleProperty(databaseId);
    const properties = {};
    properties[property] = {
        title: [{ type: 'text', text: { content: title.slice(0, 1900) } }],
    };
    const created = await notionRequest('/pages', {
        method: 'POST',
        body: {
            parent: { database_id: databaseId },
            properties,
        },
    });
    return created.id;
}

function summaryLine(result) {
    const parts = [result.ok + ' обновлено'];
    if (result.skipped) {
        parts.push(result.skipped + ' без изменений');
    }
    parts.push(result.failed + ' ошибок');
    return parts.join(', ');
}

const SNAPSHOT_PREFIX = '⟦ls-snapshot:v1 ';
const SNAPSHOT_TERMINATOR = '⟧';
// Notion allows 100 rich_text parts per block and richText() splits at 1900 chars.
const SNAPSHOT_PART_CHARS = 1900 * 100 - 200; // the prefix counts as a part

const CHARACTER_FIELDS = [
    'description',
    'personality',
    'scenario',
    'first_mes',
    'mes_example',
    'creator_notes',
    'system_prompt',
    'post_history_instructions',
];

/** Splits one snapshot text into code blocks that Notion accepts. */
function snapshotBlocks(encoded) {
    const blocks = [];
    for (let index = 0; index < encoded.length; index += SNAPSHOT_PART_CHARS) {
        const part = encoded.slice(index, index + SNAPSHOT_PART_CHARS);
        blocks.push({
            object: 'block',
            type: 'code',
            code: { language: 'json', rich_text: richText(SNAPSHOT_PREFIX + part) },
        });
    }
    return blocks;
}

function snapshotBlock(kind, payload) {
    const data = { kind };
    for (const key of Object.keys(payload || {})) {
        data[key] = payload[key];
    }
    return snapshotBlocks(JSON.stringify(data) + SNAPSHOT_TERMINATOR);
}

function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let index = 0; index < bytes.length; index += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunk));
    }
    return btoa(binary);
}

function base64ToBytes(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) {
        bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
}

/**
 * Snapshots can be big (a chat with hundreds of messages), so they are
 * gzipped + base64 and stored in one code block. Falls back to plain JSON
 * when the browser has no CompressionStream.
 */
async function packedSnapshotBlock(kind, payload) {
    const data = { kind };
    for (const key of Object.keys(payload || {})) {
        data[key] = payload[key];
    }

    if (typeof CompressionStream !== 'function' || typeof Response !== 'function') {
        return snapshotBlock(kind, payload);
    }

    try {
        const bytes = new TextEncoder().encode(JSON.stringify(data));
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
        const buffer = new Uint8Array(await new Response(stream).arrayBuffer());
        return snapshotBlocks('Z' + bytesToBase64(buffer) + SNAPSHOT_TERMINATOR);
    } catch (err) {
        console.warn('Lorebook Sync: snapshot compression failed', err);
        return snapshotBlock(kind, payload);
    }
}

async function listChildBlocks(pageId) {
    const blocks = [];
    let cursor = undefined;
    for (;;) {
        const query = cursor
            ? ('?page_size=100&start_cursor=' + encodeURIComponent(cursor))
            : '?page_size=100';
        const data = await notionRequest('/blocks/' + pageId + '/children' + query);
        for (const block of (data.results || [])) {
            const payload = block[block.type] || {};
            const text = (payload.rich_text || []).map(function (part) {
                return part.plain_text || (part.text && part.text.content) || '';
            }).join('');
            blocks.push({ id: block.id, type: block.type, text });
        }
        if (!data.has_more) {
            break;
        }
        cursor = data.next_cursor;
    }
    return blocks;
}

async function readSnapshot(pageId) {
    const blocks = await listChildBlocks(pageId);
    // A big snapshot is stored across several code blocks; they are read in document order.
    const parts = blocks
        .filter(function (block) { return block.type === 'code' && block.text.startsWith(SNAPSHOT_PREFIX); })
        .map(function (block) { return block.text.slice(SNAPSHOT_PREFIX.length); });

    if (parts.length === 0) {
        return null;
    }

    const joined = parts.join('');
    const end = joined.lastIndexOf(SNAPSHOT_TERMINATOR);
    const body = joined.slice(0, end < 0 ? joined.length : end);

    if (body.startsWith('Z')) {
        try {
            const bytes = base64ToBytes(body.slice(1));
            const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
            const text = await new Response(stream).text();
            return JSON.parse(text);
        } catch (err) {
            console.warn('Lorebook Sync: snapshot unpack failed', err);
            return null;
        }
    }

    try {
        return JSON.parse(body);
    } catch (err) {
        return null;
    }
}

/**
 * Replace the snapshot block of a page (used when a chat grows and the stored
 * snapshot has to follow). Plain snapshots are removed by prefix match.
 */
async function replaceSnapshot(pageId, kind, payload) {
    const blocks = await listChildBlocks(pageId);
    for (const block of blocks) {
        if (block.type === 'code' && block.text.startsWith(SNAPSHOT_PREFIX)) {
            try {
                await notionRequest('/blocks/' + block.id, { method: 'DELETE' });
            } catch (err) {
                console.warn('Lorebook Sync: old snapshot delete failed', err);
            }
        }
    }
    await appendBlocks(pageId, await packedSnapshotBlock(kind, payload));
}

async function listDatabasePages(databaseId) {
    const pages = [];
    let cursor = undefined;
    for (;;) {
        const body = { page_size: 100 };
        if (cursor) {
            body.start_cursor = cursor;
        }
        const data = await notionRequest('/databases/' + databaseId + '/query', {
            method: 'POST',
            body,
        });
        for (const page of (data.results || [])) {
            pages.push(page);
        }
        if (!data.has_more) {
            break;
        }
        cursor = data.next_cursor;
    }
    return pages;
}

function pageTitle(page) {
    const properties = (page && page.properties) || {};
    for (const key of Object.keys(properties)) {
        const property = properties[key];
        if (property && property.type === 'title' && Array.isArray(property.title)) {
            return property.title.map(function (part) {
                return part.plain_text || (part.text && part.text.content) || '';
            }).join('');
        }
    }
    return 'Untitled';
}

function richText(content) {
    const value = String(content == null ? '' : content);
    const parts = [];
    let rest = value;
    while (rest.length > 0) {
        parts.push({ type: 'text', text: { content: rest.slice(0, 1900) } });
        rest = rest.slice(1900);
    }
    if (parts.length === 0) {
        parts.push({ type: 'text', text: { content: '' } });
    }
    return parts;
}

function headingBlock(text) {
    return {
        object: 'block',
        type: 'heading_3',
        heading_3: { rich_text: richText(String(text).slice(0, 1900)) },
    };
}

function paragraphBlock(text, italic) {
    return {
        object: 'block',
        type: 'paragraph',
        paragraph: {
            rich_text: [{
                type: 'text',
                text: { content: String(text).slice(0, 1900) },
                annotations: italic ? { italic: true, color: 'gray' } : undefined,
            }],
        },
    };
}

async function appendBlocks(pageId, blocks) {
    for (let index = 0; index < blocks.length; index += 100) {
        await notionRequest('/blocks/' + pageId + '/children', {
            method: 'PATCH',
            body: { children: blocks.slice(index, index + 100) },
        });
    }
}

async function listChildren(pageId) {
    const ids = [];
    let cursor = undefined;
    for (;;) {
        const query = cursor
            ? ('?page_size=100&start_cursor=' + encodeURIComponent(cursor))
            : '?page_size=100';
        const data = await notionRequest('/blocks/' + pageId + '/children' + query);
        for (const block of (data.results || [])) {
            ids.push(block.id);
        }
        if (!data.has_more) {
            break;
        }
        cursor = data.next_cursor;
    }
    return ids;
}

async function clearPage(pageId) {
    const ids = await listChildren(pageId);
    for (const id of ids) {
        try {
            await notionRequest('/blocks/' + id, { method: 'DELETE' });
        } catch (err) {
            // A block may already be gone; keep going.
        }
    }
}

async function findPageByTitle(databaseId, title) {
    const property = await getTitleProperty(databaseId);
    const data = await notionRequest('/databases/' + databaseId + '/query', {
        method: 'POST',
        body: {
            filter: { property: property, title: { equals: title } },
            page_size: 1,
        },
    });
    return (data.results && data.results[0]) || null;
}

/**
 * Create the page if missing, otherwise rewrite its content.
 */
async function upsertPage(databaseId, title, blocks) {
    const property = await getTitleProperty(databaseId);
    let pageId;

    const existing = await findPageByTitle(databaseId, title);
    if (existing) {
        pageId = existing.id;
        await clearPage(pageId);
    } else {
        const properties = {};
        properties[property] = {
            title: [{ type: 'text', text: { content: title.slice(0, 1900) } }],
        };
        const created = await notionRequest('/pages', {
            method: 'POST',
            body: {
                parent: { database_id: databaseId },
                properties,
            },
        });
        pageId = created.id;
    }

    await appendBlocks(pageId, blocks);
    return pageId;
}

/* ------------------------------------------------------------------ */
/* SillyTavern sources                                                 */
/* ------------------------------------------------------------------ */

async function listLorebooks() {
    // 1.12.x dropped /api/worldinfo/list: the list ships with the settings payload.
    try {
        const response = await fetch('/api/settings/get', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({}),
        });
        if (response.ok) {
            const settings = await response.json();
            if (Array.isArray(settings && settings.world_names)) {
                return settings.world_names.map(function (name) {
                    return { name: name };
                });
            }
        }
    } catch (err) {
        console.warn('Lorebook Sync: world_names lookup failed', err);
    }

    const response = await fetch('/api/worldinfo/list', {
        method: 'POST',
        headers: getRequestHeaders(),
        body: JSON.stringify({}),
    });
    if (!response.ok) {
        throw new Error('SillyTavern /api/worldinfo/list: HTTP ' + response.status);
    }
    const data = await response.json();
    return Array.isArray(data) ? data : [];
}

async function readLorebook(name) {
    const response = await fetch('/api/worldinfo/get', {
        method: 'POST',
        headers: getRequestHeaders(),
        body: JSON.stringify({ name }),
    });
    if (!response.ok) {
        throw new Error('SillyTavern /api/worldinfo/get: HTTP ' + response.status);
    }
    return await response.json();
}

async function listCharacterChats(character) {
    const response = await fetch('/api/characters/chats', {
        method: 'POST',
        headers: getRequestHeaders(),
        body: JSON.stringify({ avatar_url: character.avatar }),
    });
    if (!response.ok) {
        return [];
    }
    const data = await response.json();
    return Array.isArray(data) ? data : [];
}

function chatFileName(file) {
    return String((file && (file.file_name || file.file_id)) || '').replace(/\.jsonl$/i, '');
}

async function readChat(character, file) {
    const response = await fetch('/api/chats/get', {
        method: 'POST',
        headers: getRequestHeaders(),
        body: JSON.stringify({
            ch_name: character.name,
            file_name: chatFileName(file),
            avatar_url: character.avatar,
        }),
    });
    if (!response.ok) {
        return [];
    }
    const data = await response.json();
    return Array.isArray(data) ? data : [];
}

/* ------------------------------------------------------------------ */
/* Block builders                                                      */
/* ------------------------------------------------------------------ */

function entryBlocks(entries) {
    const blocks = [];
    for (const uid of Object.keys(entries)) {
        const entry = entries[uid] || {};
        const primaryKeys = [entry.key, entry.keysecondary].filter(Boolean).join(', ');
        const label = (entry.comment && String(entry.comment).trim()) || primaryKeys || ('Entry ' + uid);
        const heading = primaryKeys && entry.comment ? (label + ' — ' + primaryKeys) : label;

        blocks.push(headingBlock(heading));

        const content = (entry.content || '').trim();
        if (content) {
            blocks.push(paragraphBlock(content, false));
        }

        const flags = [];
        if (entry.disable) flags.push('disabled');
        if (entry.constant) flags.push('constant');
        if (entry.vectorized) flags.push('vectorized');
        if (flags.length) {
            blocks.push(paragraphBlock('[' + flags.join(', ') + ']', true));
        }
    }
    return blocks;
}

function characterBlocks(character) {
    const blocks = [];
    const sections = [
        ['Описание', character.description],
        ['Личность', character.personality],
        ['Сценарий', character.scenario],
        ['Первое сообщение', character.first_mes],
        ['Примеры диалога', character.mes_example],
        ['Заметки автора', character.creator_notes],
        ['Системный промпт', character.system_prompt],
        ['Пост-инструкции', character.post_history_instructions],
    ];

    for (const pair of sections) {
        const value = (pair[1] || '').trim();
        if (!value) {
            continue;
        }
        blocks.push(headingBlock(pair[0]));
        blocks.push(paragraphBlock(value, false));
    }

    const greetings = Array.isArray(character.alternate_greetings)
        ? character.alternate_greetings.filter(Boolean)
        : [];
    if (greetings.length) {
        blocks.push(headingBlock('Альтернативные приветствия (' + greetings.length + ')'));
        greetings.forEach(function (greeting, index) {
            blocks.push(paragraphBlock((index + 1) + '. ' + greeting, false));
        });
    }

    if (Array.isArray(character.tags) && character.tags.length) {
        blocks.push(paragraphBlock('Теги: ' + character.tags.join(', '), true));
    }
    if (character.avatar) {
        blocks.push(paragraphBlock('Аватар: ' + character.avatar, true));
    }

    return blocks;
}

function personaBlocks(avatar, name, description) {
    const blocks = [];
    const info = description || {};
    if (info.title) {
        blocks.push(paragraphBlock('Заголовок: ' + info.title, true));
    }
    const text = (info.description || '').trim();
    if (text) {
        blocks.push(headingBlock('Описание'));
        blocks.push(paragraphBlock(text, false));
    }
    blocks.push(paragraphBlock('Аватар: ' + avatar, true));
    return blocks;
}

function chatBlocks(messages, limit) {
    const list = messages.filter(function (message) {
        return message && typeof message.mes === 'string' && message.mes.length > 0;
    });
    const tail = limit > 0 ? list.slice(-limit) : list;
    const blocks = [];

    if (limit > 0 && list.length > limit) {
        blocks.push(paragraphBlock('Показаны последние ' + limit + ' из ' + list.length + ' сообщений.', true));
    }

    for (const message of tail) {
        const who = message.name || (message.is_user ? 'User' : 'Character');
        blocks.push(paragraphBlock(who + ': ' + message.mes, false));
    }
    return blocks;
}

/* ------------------------------------------------------------------ */
/* Sync per category                                                   */
/* ------------------------------------------------------------------ */

async function syncLorebooks() {
    const settings = getSettings();
    await ensureSyncProperty(settings.lorebooksDb);

    const books = await listLorebooks();
    setStatus('Лорбуки: найдено ' + books.length, 'info');

    let ok = 0;
    let failed = 0;
    let skipped = 0;

    for (const book of books) {
        try {
            const data = await readLorebook(book.name);
            const entries = data.entries || {};
            const count = Object.keys(entries).length;

            if (count === 0 && !settings.includeEmpty) {
                setStatus('— ' + book.name + ': пустой, пропуск', 'muted');
                skipped++;
                continue;
            }

            const blocks = entryBlocks(entries);
            const signature = hashString(JSON.stringify(entries));

            const existing = await findPageByTitle(settings.lorebooksDb, book.name);
            if (existing) {
                const marker = readMarker(existing);
                if (marker && marker.kind === 'lorebook' && marker.hash === signature && marker.snap === '1') {
                    setStatus('— ' + book.name + ': без изменений', 'muted');
                    skipped++;
                    continue;
                }
            }

            const pageId = await upsertPage(settings.lorebooksDb, book.name, blocks);
            await appendBlocks(pageId, snapshotBlock('lorebook', { name: book.name, entries }));
            await writeMarker(pageId, { kind: 'lorebook', hash: signature, snap: 1 });
            setStatus('— ' + book.name + ': ' + count + ' записей', 'ok');
            ok++;
        } catch (err) {
            failed++;
            setStatus('— ' + book.name + ': ' + err.message, 'error');
        }
    }

    return { ok, failed, skipped };
}

async function syncCharacters() {
    const settings = getSettings();
    await ensureSyncProperty(settings.charactersDb);

    const characters = getContext().characters || [];
    setStatus('Персонажи: найдено ' + characters.length, 'info');

    // Two cards can share a name (Kian, Майкл Крист), so the page identity is the avatar file.
    const pages = await listDatabasePages(settings.charactersDb);
    const byAvatar = new Map();
    const used = new Set();
    const titles = new Set();

    for (const page of pages) {
        titles.add(normalizeTitle(pageTitle(page)));
        const marker = readMarker(page);
        if (marker && marker.avatar) {
            byAvatar.set(marker.avatar, page);
        }
    }

    function uniqueTitle(name) {
        let title = name;
        let index = 2;
        while (titles.has(normalizeTitle(title))) {
            title = name + ' (' + index + ')';
            index++;
        }
        titles.add(normalizeTitle(title));
        return title;
    }

    let ok = 0;
    let failed = 0;
    let skipped = 0;

    for (const character of characters) {
        try {
            const name = character.name || 'Unnamed';
            const avatar = character.avatar || '';
            const blocks = characterBlocks(character);
            const signature = hashString(JSON.stringify(blocks));

            let existing = byAvatar.get(avatar) || null;
            if (!existing) {
                // Older markers stored the avatar raw, so a name with a space broke them.
                const legacy = pages.find(function (candidate) {
                    return !used.has(candidate.id) && normalizeTitle(pageTitle(candidate)) === normalizeTitle(name);
                });
                if (legacy) {
                    existing = legacy;
                }
            }
            if (existing) {
                used.add(existing.id);
            }
            const marker = existing ? readMarker(existing) : null;
            const unchanged = Boolean(existing && marker && marker.kind === 'character'
                && marker.hash === signature && marker.snap === '1' && marker.avatar === avatar);
            const needsAvatar = Boolean(settings.uploadAvatars && (!marker || marker.av !== '1'));

            if (unchanged && !needsAvatar) {
                setStatus('— ' + name + ': без изменений', 'muted');
                skipped++;
                continue;
            }

            if (unchanged && needsAvatar) {
                const done = await applyAvatar(existing.id, avatarUrlForCharacter(character), name);
                if (done) {
                    await writeMarker(existing.id, { kind: 'character', hash: signature, snap: 1, av: 1, avatar });
                }
                setStatus('— ' + name + ': контент без изменений', 'muted');
                skipped++;
                continue;
            }

            let pageId;
            if (existing) {
                pageId = existing.id;
                await clearPage(pageId);
                await appendBlocks(pageId, blocks);
            } else {
                pageId = await createPage(settings.charactersDb, uniqueTitle(name));
                await appendBlocks(pageId, blocks);
            }
            const fields = {};
            for (const field of CHARACTER_FIELDS) {
                fields[field] = character[field] == null ? '' : character[field];
            }
            await appendBlocks(pageId, snapshotBlock('character', { name, avatar, fields }));

            let avatarDone = false;
            if (settings.uploadAvatars) {
                avatarDone = await applyAvatar(pageId, avatarUrlForCharacter(character), name);
            }

            await writeMarker(pageId, {
                kind: 'character',
                hash: signature,
                snap: 1,
                av: avatarDone ? 1 : 0,
                avatar,
            });
            setStatus('— ' + name + ': обновлён' + (existing ? '' : ' (новая страница)'), 'ok');
            ok++;
        } catch (err) {
            failed++;
            setStatus('— ' + (character.name || '?') + ': ' + err.message, 'error');
        }
    }

    return { ok, failed, skipped };
}

async function syncPersonas() {
    const settings = getSettings();
    await ensureSyncProperty(settings.personasDb);

    const powerUser = getContext().powerUserSettings || {};
    const personas = powerUser.personas || {};
    const descriptions = powerUser.persona_descriptions || {};
    const avatars = Object.keys(personas);

    setStatus('Персоны: найдено ' + avatars.length, 'info');

    // Persona names repeat ("Селена" with two different bios), so the page
    // identity is the avatar file, not the title.
    const pages = await listDatabasePages(settings.personasDb);
    const byAvatar = new Map();
    const titles = new Set();
    const unclaimed = [];

    for (const page of pages) {
        titles.add(normalizeTitle(pageTitle(page)));
        const marker = readMarker(page);
        if (marker && marker.kind === 'persona' && marker.avatar) {
            byAvatar.set(marker.avatar, page);
        } else {
            const snapshot = await readSnapshot(page.id);
            if (snapshot && snapshot.avatar) {
                byAvatar.set(snapshot.avatar, page);
            } else {
                unclaimed.push(page);
            }
        }
    }

    function uniqueTitle(name) {
        let title = name;
        let index = 2;
        while (titles.has(normalizeTitle(title))) {
            title = name + ' (' + index + ')';
            index++;
        }
        titles.add(normalizeTitle(title));
        return title;
    }

    let ok = 0;
    let failed = 0;
    let skipped = 0;

    for (const avatar of avatars) {
        const name = personas[avatar] || avatar;
        try {
            const blocks = personaBlocks(avatar, name, descriptions[avatar]);
            const signature = hashString(JSON.stringify(blocks));

            let page = byAvatar.get(avatar) || null;
            if (!page) {
                const legacy = unclaimed.findIndex(function (candidate) {
                    return normalizeTitle(pageTitle(candidate)) === normalizeTitle(name);
                });
                if (legacy >= 0) {
                    page = unclaimed.splice(legacy, 1)[0];
                }
            }

            const marker = page ? readMarker(page) : null;
            const unchanged = Boolean(page && marker && marker.kind === 'persona'
                && marker.hash === signature && marker.snap === '1' && marker.avatar === avatar);
            const needsAvatar = Boolean(settings.uploadAvatars && (!marker || marker.av !== '1'));

            if (unchanged && !needsAvatar) {
                setStatus('— ' + name + ': без изменений', 'muted');
                skipped++;
                continue;
            }

            if (unchanged && needsAvatar) {
                const done = await applyAvatar(page.id, avatarUrlForPersona(avatar), name);
                if (done) {
                    await writeMarker(page.id, { kind: 'persona', hash: signature, snap: 1, av: 1, avatar });
                }
                setStatus('— ' + name + ': контент без изменений', 'muted');
                skipped++;
                continue;
            }

            let pageId = page ? page.id : null;
            if (pageId) {
                await clearPage(pageId);
            } else {
                pageId = await createPage(settings.personasDb, uniqueTitle(name));
            }
            await appendBlocks(pageId, blocks);
            await appendBlocks(pageId, snapshotBlock('persona', { name, avatar, description: descriptions[avatar] || {} }));

            let avatarDone = false;
            if (settings.uploadAvatars) {
                avatarDone = await applyAvatar(pageId, avatarUrlForPersona(avatar), name);
            }

            await writeMarker(pageId, { kind: 'persona', hash: signature, snap: 1, av: avatarDone ? 1 : 0, avatar });
            setStatus('— ' + name + ': обновлён' + (page ? '' : ' (новая страница)'), 'ok');
            ok++;
        } catch (err) {
            failed++;
            setStatus('— ' + name + ': ' + err.message, 'error');
        }
    }

    return { ok, failed, skipped };
}

function chatBlocksFrom(list, from, to) {
    const blocks = [];
    for (let i = from; i < to; i++) {
        const message = list[i];
        const who = message.name || (message.is_user ? 'User' : 'Character');
        blocks.push(paragraphBlock(who + ': ' + message.mes, false));
    }
    return blocks;
}

async function syncChatFile(character, file, settings) {
    const fileName = chatFileName(file);
    const title = (character.name || 'Unnamed') + ' — ' + fileName;
    const messages = await readChat(character, file);
    const list = messages.filter(function (message) {
        return message && typeof message.mes === 'string' && message.mes.trim().length > 0;
    });

    if (!list.length) {
        return { status: 'empty', appended: 0, total: 0, title };
    }

    const existing = await findPageByTitle(settings.chatsDb, title);
    let pageId = existing ? existing.id : null;
    let from = 0;
    let windowStart = 0;

    if (pageId) {
        const marker = settings.rewriteChats ? null : readMarker(existing);
        if (marker && marker.kind === 'chat') {
            const cursor = Number(marker.cursor);
            if (Number.isFinite(cursor)) {
                if (cursor >= list.length - 1) {
                    return { status: 'skipped', appended: 0, total: list.length, title };
                }
                from = cursor + 1;
            }
            windowStart = Number.isFinite(Number(marker.start)) ? Math.max(0, Number(marker.start)) : 0;
        }

        if (settings.rewriteChats || from === 0) {
            await clearPage(pageId);
            from = settings.msgLimit > 0 ? Math.max(0, list.length - settings.msgLimit) : 0;
            windowStart = from;
        } else if (settings.msgLimit > 0) {
            from = Math.max(from, list.length - settings.msgLimit);
        }
    } else {
        pageId = await createPage(settings.chatsDb, title);
        from = settings.msgLimit > 0 ? Math.max(0, list.length - settings.msgLimit) : 0;
        windowStart = from;
    }

    const blocks = chatBlocksFrom(list, from, list.length);
    let appended = 0;
    if (blocks.length) {
        await appendBlocks(pageId, blocks);
        appended = list.length - from;
    }

    // Machine-readable copy of exactly what the page shows, so the chat can be
    // pulled back without guessing roles from the text.
    const snapshotMessages = list.slice(windowStart, list.length).map(function (message) {
        return {
            name: message.name || '',
            is_user: Boolean(message.is_user),
            is_system: Boolean(message.is_system),
            mes: message.mes,
            send_date: message.send_date || '',
        };
    });

    await replaceSnapshot(pageId, 'chat', {
        name: character.name || title,
        character: character.avatar,
        characterName: character.name,
        file: fileName,
        total: list.length,
        truncated: windowStart > 0,
        messages: snapshotMessages,
    });

    await writeMarker(pageId, { kind: 'chat', cursor: list.length - 1, start: windowStart });
    return { status: 'updated', appended, total: list.length, title };
}

async function syncChats() {
    const settings = getSettings();
    await ensureSyncProperty(settings.chatsDb);

    const characters = getContext().characters || [];
    setStatus('Чаты: персонажей ' + characters.length, 'info');

    let ok = 0;
    let failed = 0;
    let skipped = 0;

    for (const character of characters) {
        let chats = [];
        try {
            chats = await listCharacterChats(character);
        } catch (err) {
            setStatus('— ' + character.name + ': список чатов недоступен', 'error');
            failed++;
            continue;
        }

        if (!chats.length) {
            continue;
        }

        chats.sort(function (a, b) {
            return chatFileName(b).localeCompare(chatFileName(a));
        });
        const selected = chats.slice(0, Math.max(1, settings.chatLimit));

        for (const file of selected) {
            try {
                const result = await syncChatFile(character, file, settings);
                if (result.status === 'skipped') {
                    setStatus('— ' + result.title + ': без изменений (' + result.total + ')', 'muted');
                    skipped++;
                } else if (result.status === 'updated') {
                    setStatus('— ' + result.title + ': +' + result.appended + ' сообщений (всего ' + result.total + ')', 'ok');
                    ok++;
                } else {
                    setStatus('— ' + result.title + ': нет текста, пропуск', 'muted');
                    skipped++;
                }
            } catch (err) {
                failed++;
                setStatus('— ' + (character.name || '?') + ': ' + err.message, 'error');
            }
        }
    }

    return { ok, failed, skipped };
}

async function autoSyncTick() {
    const settings = getSettings();
    if (!settings.autoSyncEnabled || !settings.token || !settings.chatsDb) {
        return;
    }
    if (autoSyncRunning) {
        return;
    }

    const every = Math.max(1, Number(settings.autoSyncEvery) || 10);
    autoSyncCounter++;
    updateAutoState();
    if (autoSyncCounter < every) {
        return;
    }
    autoSyncCounter = 0;
    updateAutoState();

    const context = getContext();
    const character = context.characters && context.characters[context.characterId];
    const chatFileId = context.chatId;

    if (!character || !character.avatar || !chatFileId) {
        setStatus('🤖 Авто-синк: активный одиночный чат не найден — пропуск', 'muted');
        return;
    }

    autoSyncRunning = true;
    setBusy(true);
    setStatus('🤖 Авто-синк: ' + every + ' сообщений → ' + (character.name || 'персонаж'), 'info');

    try {
        const result = await syncChatFile(character, { file_id: chatFileId }, settings);
        if (result.status === 'updated') {
            setStatus('🤖 Авто-синк: +' + result.appended + ' сообщений (всего ' + result.total + ')', 'ok');
        } else if (result.status === 'skipped') {
            setStatus('🤖 Авто-синк: без изменений', 'muted');
        }
    } catch (err) {
        setStatus('🤖 Авто-синк: ' + err.message, 'error');
    } finally {
        autoSyncRunning = false;
        setBusy(false);
    }
}


const SYNC_FUNCTIONS = {
    lorebooks: syncLorebooks,
    characters: syncCharacters,
    personas: syncPersonas,
    chats: syncChats,
};

async function runCategory(category) {
    const settings = getSettings();
    if (!settings.token) {
        setStatus('Сначала укажите Notion integration token.', 'error');
        return;
    }
    if (!settings[DB_KEYS[category]]) {
        setStatus(CAT_LABELS[category] + ': укажите database ID.', 'error');
        return;
    }

    setBusy(true);
    setProgress('Синхронизация: ' + CAT_LABELS[category] + '...');
    setStatus('▶ ' + CAT_LABELS[category] + ': старт (база ' + shortId(settings[DB_KEYS[category]]) + ')', 'info');

    try {
        const result = await SYNC_FUNCTIONS[category]();
        settings.lastSync = new Date().toISOString();
        persist();
        setStatus(
            CAT_LABELS[category] + ': готово — ' + summaryLine(result),
            result.failed > 0 ? 'error' : 'ok',
        );
    } catch (err) {
        setStatus(CAT_LABELS[category] + ': ошибка — ' + err.message, 'error');
    } finally {
        setProgress('');
        setBusy(false);
    }
}

async function syncAll() {
    const settings = getSettings();
    if (!settings.token) {
        setStatus('Сначала укажите Notion integration token.', 'error');
        return;
    }

    const categories = Object.keys(DB_KEYS).filter(function (category) {
        return Boolean(settings[DB_KEYS[category]]);
    });

    if (!categories.length) {
        setStatus('Не указана ни одна база Notion.', 'error');
        return;
    }

    setBusy(true);
    setStatus('▶ Синхронизация всех категорий: старт (' + categories.length + ')', 'info');
    setStatus('⏳ Это может занять несколько минут — не закрывайте вкладку.', 'muted');

    let totalOk = 0;
    let totalFailed = 0;

    try {
        for (const category of categories) {
            setProgress('Синхронизация: ' + CAT_LABELS[category] + '...');
            setStatus('▶ ' + CAT_LABELS[category] + ': старт (база ' + shortId(settings[DB_KEYS[category]]) + ')', 'info');
            try {
                const result = await SYNC_FUNCTIONS[category]();
                totalOk += result.ok;
                totalFailed += result.failed;
                setStatus(
                    CAT_LABELS[category] + ': готово — ' + summaryLine(result),
                    result.failed > 0 ? 'error' : 'ok',
                );
            } catch (err) {
                totalFailed++;
                setStatus(CAT_LABELS[category] + ': ошибка — ' + err.message, 'error');
            }
        }

        settings.lastSync = new Date().toISOString();
        persist();
        setStatus(
            'Всё готово — ' + totalOk + ' страниц, ' + totalFailed + ' ошибок.',
            totalFailed > 0 ? 'error' : 'ok',
        );
    } catch (err) {
        setStatus('Синхронизация прервана: ' + err.message, 'error');
    } finally {
        setProgress('');
        setBusy(false);
        setStatus('⏹ Синхронизация завершена, кнопки снова активны.', 'muted');
    }
}

async function testConnection() {
    const settings = getSettings();
    if (!settings.token) {
        setStatus('Введите Notion integration token.', 'error');
        return;
    }

    setBusy(true);
    try {
        const me = await notionRequest('/users/me');
        const workspace = (me.bot && me.bot.workspace_name) ? me.bot.workspace_name : '';
        setStatus('Notion OK: ' + (me.name || 'bot') + (workspace ? ' (' + workspace + ')' : ''), 'ok');

        for (const category of Object.keys(DB_KEYS)) {
            const databaseId = settings[DB_KEYS[category]];
            if (!databaseId) {
                setStatus(CAT_LABELS[category] + ': база не указана', 'muted');
                continue;
            }
            try {
                const db = await notionRequest('/databases/' + databaseId);
                const title = (db.title || []).map(function (part) {
                    return part.plain_text;
                }).join('');
                setStatus(CAT_LABELS[category] + ': ' + (title || databaseId) + ' — ок', 'ok');
            } catch (err) {
                setStatus(CAT_LABELS[category] + ': ' + err.message, 'error');
            }
        }
    } catch (err) {
        setStatus('Ошибка подключения: ' + err.message, 'error');
    } finally {
        setBusy(false);
    }
}

const DB_TITLES = {
    lorebooks: '✦ Lorebooks ✦',
    characters: '✦ Characters ✦',
    personas: '✦ Personas ✦',
    chats: '✦ Chats ✦',
};

/**
 * Words that identify a category even if the database was renamed
 * (for example "✦ Lorebook Sync ✦" instead of "✦ Lorebooks ✦").
 */
const DB_MATCH_KEYS = {
    lorebooks: ['lorebook'],
    characters: ['character'],
    personas: ['persona'],
    chats: ['chat'],
};

let databaseListCache = null;
let databaseListCacheAt = 0;
const DATABASE_CACHE_TTL = 5 * 60 * 1000;
let panelApi = null;

function normalizeTitle(value) {
    return String(value == null ? '' : value)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '');
}

async function listAllDatabases() {
    if (databaseListCache && (Date.now() - databaseListCacheAt) < DATABASE_CACHE_TTL) {
        return databaseListCache;
    }

    const items = [];
    let cursor = undefined;

    for (;;) {
        const body = { filter: { value: 'database', property: 'object' }, page_size: 100 };
        if (cursor) {
            body.start_cursor = cursor;
        }
        const data = await notionRequest('/search', { method: 'POST', body });
        for (const item of (data.results || [])) {
            items.push({
                id: item.id,
                title: (item.title || []).map(function (part) {
                    return part.plain_text || '';
                }).join('').trim(),
            });
        }
        if (!data.has_more) {
            break;
        }
        cursor = data.next_cursor;
    }

    databaseListCache = items;
    databaseListCacheAt = Date.now();
    return items;
}

function matchDatabase(category, databases) {
    const wanted = normalizeTitle(DB_TITLES[category]);
    const exact = databases.find(function (db) {
        return normalizeTitle(db.title) === wanted;
    });
    if (exact) {
        return { db: exact, how: 'exact' };
    }

    const keys = DB_MATCH_KEYS[category];
    const loose = databases.filter(function (db) {
        const name = normalizeTitle(db.title);
        return Boolean(name) && keys.some(function (key) {
            return name.includes(key);
        });
    });

    if (loose.length === 1) {
        return { db: loose[0], how: 'loose' };
    }
    if (loose.length > 1) {
        return { ambiguous: loose };
    }
    return null;
}

/**
 * Fill empty database fields from what the integration can see.
 * Never creates anything and never overwrites a configured id.
 */
async function findDatabasesByTitle() {
    const settings = getSettings();
    if (!settings.token) {
        setStatus('Сначала укажите Notion integration token.', 'error');
        return;
    }

    const empty = Object.keys(DB_KEYS).filter(function (category) {
        return !settings[DB_KEYS[category]];
    });

    if (!empty.length) {
        setStatus('🔍 Все четыре базы уже указаны — искать нечего.', 'muted');
        return;
    }

    setBusy(true);
    setStatus('🔍 Поиск баз в Notion: старт', 'info');

    try {
        databaseListCache = null;
        const databases = await listAllDatabases();
        setStatus('🔍 Интеграции видны баз: ' + databases.length, 'info');

        let found = 0;
        let notFound = 0;

        for (const category of empty) {
            const match = matchDatabase(category, databases);

            if (match && match.db) {
                settings[DB_KEYS[category]] = match.db.id;
                setDbField(category, match.db.id);
                found++;
                setStatus('✓ ' + CAT_LABELS[category] + ': ' + match.db.title
                    + ' (' + shortId(match.db.id) + ')', 'ok');
                continue;
            }

            notFound++;

            if (match && match.ambiguous) {
                const names = match.ambiguous.map(function (db) {
                    return db.title || shortId(db.id);
                }).join(', ');
                setStatus('? ' + CAT_LABELS[category] + ': несколько подходящих — ' + names, 'error');
                continue;
            }

            setStatus('✗ ' + CAT_LABELS[category] + ': база не найдена', 'error');
        }

        persist();

        if (found) {
            setStatus('🔍 Готово: подставлено ' + found
                + (notFound ? ', не найдено — ' + notFound : ''), 'ok');
        } else {
            setStatus('🔍 Ничего не нашли. Проверьте, что база расшарена на интеграцию:'
                + ' база → ••• → Connections.', 'error');
        }

        if (notFound) {
            setStatus('🔍 Видимые интеграции базы: ' + databases.map(function (db) {
                return (db.title || 'без названия') + ' · ' + shortId(db.id);
            }).join(' | '), 'muted');
            setStatus('🔍 Недостающие базы можно выбрать вручную в списке или создать кнопкой «Создать недостающие базы».', 'muted');
        }
    } catch (err) {
        setStatus('🔍 Поиск: ' + err.message, 'error');
    } finally {
        setBusy(false);
    }
}


/**
 * Explicit database picker: the integration can see these databases, pick one.
 * No guessing by title — that silently failed on renamed/duplicated bases.
 */
const DB_SELECT_IDS = {
    lorebooks: '#ls_select_lorebooks',
    characters: '#ls_select_characters',
    personas: '#ls_select_personas',
    chats: '#ls_select_chats',
};

function dbOptionLabel(db) {
    const title = db.title || t('dbUntitled');
    return title + ' · ' + shortId(db.id);
}

function fillDatabaseSelects(databases) {
    const settings = getSettings();

    for (const category of Object.keys(DB_KEYS)) {
        const select = jQuery(DB_SELECT_IDS[category]);
        if (!select.length) {
            continue;
        }

        const current = settings[DB_KEYS[category]] || '';
        select.empty();
        jQuery('<option>').val('').text(t('dbNotPicked')).appendTo(select);

        for (const db of databases) {
            jQuery('<option>').val(db.id).text(dbOptionLabel(db)).appendTo(select);
        }

        if (current && !databases.some(function (db) { return db.id === current; })) {
            jQuery('<option>').val(current).text(t('dbUnavailable').replace('{id}', shortId(current))).appendTo(select);
        }

        select.val(current);
    }
}

async function refreshDatabaseOptions(options = {}) {
    const settings = getSettings();
    if (!settings.token) {
        if (!options.silent) {
            setStatus(t('dbNeedToken'), 'error');
        }
        return;
    }

    // Тихий вызов при каждом открытии панели не дёргает Notion заново,
    // пока кэш свежий (кнопка «Обновить список баз» сбрасывает его).
    if (options.silent && databaseListCache && (Date.now() - databaseListCacheAt) < DATABASE_CACHE_TTL) {
        return;
    }
    if (!options.silent) databaseListCache = null;

    setBusy(true);
    try {
        const databases = await listAllDatabases();
        fillDatabaseSelects(databases);

        if (!options.silent) {
            setStatus(t('dbListLoaded').replace('{n}', databases.length), 'ok');
            if (!databases.length) {
                setStatus(t('dbListEmpty'), 'error');
            }
        }
    } catch (err) {
        if (!options.silent) {
            setStatus(t('dbListFailed') + err.message, 'error');
        }
    } finally {
        setBusy(false);
    }
}


/**
 * Databases live under a Notion page. Reuse the page of any configured
 * database, or the page id the user pasted manually.
 */
async function resolveParentPageId() {
    const settings = getSettings();
    if (settings.parentPageId) {
        return settings.parentPageId;
    }
    for (const category of Object.keys(DB_KEYS)) {
        const databaseId = settings[DB_KEYS[category]];
        if (!databaseId) {
            continue;
        }
        try {
            const db = await notionRequest('/databases/' + databaseId);
            if (db.parent && db.parent.type === 'page_id') {
                return db.parent.page_id;
            }
        } catch (err) {
            // Try the next configured database.
        }
    }
    return null;
}

async function createMissingDatabases() {
    const settings = getSettings();
    if (!settings.token) {
        setStatus('Сначала укажите Notion integration token.', 'error');
        return;
    }

    const missing = Object.keys(DB_KEYS).filter(function (category) {
        return !settings[DB_KEYS[category]];
    });

    if (!missing.length) {
        setStatus('Все четыре базы уже указаны — создавать нечего.', 'muted');
        return;
    }

    setBusy(true);
    setProgress('Создаю базы Notion...');
    setStatus('▶ Создать недостающие базы: старт', 'info');

    try {
        for (const category of missing) {
            const match = matchDatabase(category, await listAllDatabases());

            if (match && match.db) {
                settings[DB_KEYS[category]] = match.db.id;
                setDbField(category, match.db.id);
                setStatus('= ' + (match.db.title || DB_TITLES[category]) + ': найдена готовая ('
                    + shortId(match.db.id) + ')', 'info');
                continue;
            }

            if (match && match.ambiguous) {
                const names = match.ambiguous.map(function (db) {
                    return db.title || shortId(db.id);
                }).join(', ');
                setStatus('? ' + CAT_LABELS[category] + ': несколько подходящих баз — ' + names
                    + '. Укажите ID вручную.', 'error');
                continue;
            }

            const parentPageId = await resolveParentPageId();
            if (!parentPageId) {
                throw new Error('не нашла страницу-родителя. Укажите ID страницы Notion ниже.');
            }

            const created = await notionRequest('/databases', {
                method: 'POST',
                body: {
                    parent: { type: 'page_id', page_id: parentPageId },
                    title: [{ type: 'text', text: { content: DB_TITLES[category] } }],
                    properties: { Name: { title: {} } },
                },
            });
            settings[DB_KEYS[category]] = created.id;
            setDbField(category, created.id);
            databaseListCache = null;
            setStatus('+ ' + DB_TITLES[category] + ': создана (' + shortId(created.id) + ')', 'ok');
        }

        persist();

        for (const category of missing) {
            const value = getSettings()[DB_KEYS[category]];
            setDbField(category, value || '');
            setStatus('  ' + CAT_LABELS[category] + ': ' + (value ? shortId(value) : 'пусто'), value ? 'ok' : 'error');
        }

        setStatus('Готово: проверено категорий — ' + missing.length, 'ok');
    } catch (err) {
        setStatus('Не удалось создать базы: ' + err.message, 'error');
    } finally {
        setProgress('');
        setBusy(false);
    }
}

let autoFillDone = false;

async function autoFillMissingDatabases() {
    if (autoFillDone) {
        return;
    }
    autoFillDone = true;

    const settings = getSettings();
    if (!settings.token) {
        return;
    }

    const missing = Object.keys(DB_KEYS).filter(function (category) {
        return !settings[DB_KEYS[category]];
    });
    if (!missing.length) {
        return;
    }

    try {
        const databases = await listAllDatabases();
        for (const category of missing) {
            const match = matchDatabase(category, databases);
            if (match && match.db) {
                settings[DB_KEYS[category]] = match.db.id;
                setDbField(category, match.db.id);
                setStatus('Автопоиск: ' + CAT_LABELS[category] + ' → ' + (match.db.title || shortId(match.db.id)), 'info');
            } else {
                setStatus('Автопоиск: ' + CAT_LABELS[category]
                    + ' не найдена — нажмите «Найти базы по названию»', 'muted');
            }
        }
    } catch (err) {
        setStatus('Автопоиск: ' + err.message, 'error');
        return;
    }

    persist();
}

async function fileExists(url) {
    try {
        const response = await fetch(url, { method: 'GET', cache: 'no-store' });
        return response.ok;
    } catch (err) {
        return false;
    }
}

async function notionCoverBlob(pageId) {
    let page;
    try {
        page = await notionRequest('/pages/' + pageId);
    } catch (err) {
        return null;
    }

    const cover = page.cover || page.icon || null;
    if (!cover) {
        return null;
    }

    const url = cover.type === 'file'
        ? (cover.file && cover.file.url)
        : (cover.type === 'external' ? (cover.external && cover.external.url) : null);
    if (!url) {
        return null;
    }

    try {
        const response = await fetch(url);
        if (!response.ok) {
            return null;
        }
        return await response.blob();
    } catch (err) {
        return null;
    }
}

/**
 * Rebuild world info entries from the visible page text, for pages that
 * were written before snapshots existed.
 */
function entriesFromBlocks(blocks) {
    const entries = {};
    let current = null;
    let counter = 0;

    for (const block of blocks) {
        if (block.type === 'code') {
            continue;
        }

        const text = String(block.text || '').trim();
        if (!text) {
            continue;
        }

        if (block.type && block.type.startsWith('heading')) {
            counter++;
            const parts = text.split(' — ');
            const label = parts[0].trim();
            const keys = parts.length > 1 ? parts.slice(1).join(' — ') : '';
            const keyList = keys
                ? keys.split(',').map(function (key) { return key.trim(); }).filter(Boolean)
                : [];
            if (!keyList.length) {
                keyList.push(label);
            }

            current = {
                uid: counter,
                key: keyList,
                keysecondary: [],
                comment: label,
                content: '',
                constant: false,
                selective: true,
                selectiveLogic: 0,
                order: 100,
                position: 0,
                disable: false,
                excludeRecursion: false,
                preventRecursion: false,
            };
            entries[String(counter - 1)] = current;
            continue;
        }

        if (!current) {
            continue;
        }

        if (text.startsWith('[') && text.endsWith(']')) {
            const flags = text.slice(1, -1).split(',').map(function (flag) { return flag.trim(); });
            if (flags.includes('disabled')) current.disable = true;
            if (flags.includes('constant')) current.constant = true;
            if (flags.includes('vectorized')) current.vectorized = true;
            continue;
        }

        current.content = current.content ? (current.content + '\n' + text) : text;
    }

    return entries;
}

function parsePersonaBlocks(blocks) {
    let avatar = '';
    let description = '';
    let collect = false;

    for (const block of blocks) {
        const text = String(block.text || '').trim();
        if (!text) {
            continue;
        }

        if (text.indexOf('Аватар:') === 0) {
            avatar = text.slice('Аватар:'.length).trim();
            continue;
        }

        if (block.type && block.type.startsWith('heading')) {
            collect = normalizeTitle(text) === 'описание';
            continue;
        }

        if (collect) {
            description = description ? (description + '\n' + text) : text;
        }
    }

    return { avatar, description };
}

function personaFromSnapshot(snapshot, blocks) {
    if (snapshot && snapshot.kind === 'persona') {
        const info = snapshot.description || {};
        return {
            avatar: snapshot.avatar || '',
            description: info.description || '',
        };
    }
    return parsePersonaBlocks(blocks);
}

async function restoreLorebooks() {
    const settings = getSettings();
    const pages = await listDatabasePages(settings.lorebooksDb);
    const existing = new Set((await listLorebooks()).map(function (book) {
        return book.name;
    }));

    let ok = 0;
    let failed = 0;
    let skipped = 0;

    for (const page of pages) {
        const title = pageTitle(page);
        try {
            const snapshot = await readSnapshot(page.id);
            const name = (snapshot && snapshot.name) || title;

            if (!settings.importOverwrite && existing.has(name)) {
                setStatus('⬇ ' + name + ': уже есть в Таверне, пропуск', 'muted');
                skipped++;
                continue;
            }

            let entries;
            if (snapshot && snapshot.kind === 'lorebook' && snapshot.entries) {
                entries = snapshot.entries;
            } else {
                const blocks = await listChildBlocks(page.id);
                entries = entriesFromBlocks(blocks);
                setStatus('⬇ ' + name + ': снимка нет, собираю из текста страницы', 'info');
            }

            if (!entries || Object.keys(entries).length === 0) {
                setStatus('⬇ ' + name + ': пусто, пропуск', 'muted');
                skipped++;
                continue;
            }

            const response = await fetch('/api/worldinfo/edit', {
                method: 'POST',
                headers: getRequestHeaders(),
                body: JSON.stringify({ name, data: { entries } }),
            });
            if (!response.ok) {
                throw new Error('worldinfo/edit: HTTP ' + response.status);
            }

            setStatus('⬇ ' + name + ': восстановлен (' + Object.keys(entries).length + ' записей)', 'ok');
            existing.add(name);
            ok++;
        } catch (err) {
            failed++;
            setStatus('⬇ ' + title + ': ' + err.message, 'error');
        }
    }

    return { ok, failed, skipped };
}

async function createCharacterFromPage(page, name, fields) {
    const form = new FormData();
    form.append('ch_name', name);

    for (const field of CHARACTER_FIELDS) {
        form.append(field, fields[field] == null ? '' : String(fields[field]));
    }

    if (Array.isArray(fields.alternate_greetings)) {
        for (const greeting of fields.alternate_greetings) {
            form.append('alternate_greetings', String(greeting));
        }
    }

    if (Array.isArray(fields.tags)) {
        form.append('tags', fields.tags.join(', '));
    }

    const blob = await notionCoverBlob(page.id);
    if (blob) {
        form.append('avatar', blob, safeFileName(name) + '.png');
    }

    const response = await fetch('/api/characters/create', {
        method: 'POST',
        headers: formHeaders(),
        body: form,
    });
    if (!response.ok) {
        throw new Error('characters/create: HTTP ' + response.status);
    }

    return await response.text();
}

/**
 * Fresh character list straight from the server, merged with the page cache.
 * Prevents duplicate cards when import runs twice without a reload.
 */
async function listServerCharacters() {
    const byName = new Map();

    const cached = getContext().characters || [];
    for (const character of cached) {
        if (character && character.name) {
            byName.set(character.name, character);
        }
    }

    try {
        const response = await fetch('/api/characters/all', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({}),
        });
        if (response.ok) {
            const list = await response.json();
            for (const character of Array.isArray(list) ? list : []) {
                if (character && character.name) {
                    byName.set(character.name, Object.assign({}, byName.get(character.name) || {}, character));
                }
            }
        }
    } catch (err) {
        console.warn('Lorebook Sync: /api/characters/all failed', err);
    }

    return Array.from(byName.values());
}

async function restoreCharacters() {
    const settings = getSettings();
    const pages = await listDatabasePages(settings.charactersDb);
    const characters = await listServerCharacters();
    const created = new Set();

    let ok = 0;
    let failed = 0;
    let skipped = 0;

    for (const page of pages) {
        const title = pageTitle(page);
        try {
            const snapshot = await readSnapshot(page.id);
            const fields = (snapshot && snapshot.fields) || {};
            const name = (snapshot && snapshot.name) || title;
            const character = characters.find(function (item) {
                return item.name === name;
            });

            if (!character) {
                if (!Object.keys(fields).length) {
                    setStatus('⬇ ' + name + ': нет снимка — сначала синхронизируйте персонажей', 'muted');
                    skipped++;
                    continue;
                }
                if (created.has(name)) {
                    skipped++;
                    continue;
                }

                const avatarName = await createCharacterFromPage(page, name, fields);
                created.add(name);
                setStatus('⬇ ' + name + ': создан (' + avatarName + ')', 'ok');
                ok++;
                continue;
            }

            if (!Object.keys(fields).length) {
                setStatus('⬇ ' + name + ': нет снимка, пропуск', 'muted');
                skipped++;
                continue;
            }

            let changed = 0;
            for (const field of CHARACTER_FIELDS) {
                if (!Object.hasOwn(fields, field)) {
                    continue;
                }
                const value = fields[field] == null ? '' : fields[field];
                const current = character[field] == null ? '' : character[field];
                if (String(current) === String(value)) {
                    continue;
                }
                if (!settings.importOverwrite && String(current).trim()) {
                    continue;
                }

                const response = await fetch('/api/characters/edit-attribute', {
                    method: 'POST',
                    headers: getRequestHeaders(),
                    body: JSON.stringify({
                        avatar_url: character.avatar,
                        ch_name: character.name,
                        field,
                        value,
                    }),
                });
                if (!response.ok) {
                    throw new Error('edit-attribute ' + field + ': HTTP ' + response.status);
                }
                character[field] = value;
                changed++;
            }

            if (changed > 0) {
                setStatus('⬇ ' + name + ': обновлено полей — ' + changed, 'ok');
                ok++;
            } else {
                setStatus('⬇ ' + name + ': без изменений', 'muted');
                skipped++;
            }
        } catch (err) {
            failed++;
            setStatus('⬇ ' + title + ': ' + err.message, 'error');
        }
    }

    return { ok, failed, skipped };
}

async function uploadPersonaAvatar(fileName, blob) {
    const form = new FormData();
    form.append('avatar', blob, fileName);
    form.append('overwrite_name', fileName);

    const response = await fetch('/api/avatars/upload', {
        method: 'POST',
        headers: formHeaders(),
        body: form,
    });
    if (!response.ok) {
        throw new Error('avatars/upload: HTTP ' + response.status);
    }
    return fileName;
}

async function restorePersonas() {
    const settings = getSettings();
    const pages = await listDatabasePages(settings.personasDb);
    const powerUser = getContext().powerUserSettings || {};

    if (!powerUser.personas) {
        powerUser.personas = {};
    }
    if (!powerUser.persona_descriptions) {
        powerUser.persona_descriptions = {};
    }

    const personas = powerUser.personas;
    const descriptions = powerUser.persona_descriptions;

    const byNameList = new Map();
    for (const avatar of Object.keys(personas)) {
        const key = normalizeTitle(personas[avatar]);
        if (!byNameList.has(key)) {
            byNameList.set(key, []);
        }
        byNameList.get(key).push({ avatar, name: personas[avatar] });
    }
    const claimed = new Set();

    /**
     * The most reliable link is the Notion page itself: an imported persona
     * remembers where it came from, so re-imports never duplicate it.
     */
    function findByPageId(pageId) {
        for (const avatar of Object.keys(personas)) {
            if (claimed.has(avatar)) {
                continue;
            }
            const info = descriptions[avatar] || {};
            if (info.ls_page_id && info.ls_page_id === pageId) {
                return { avatar, name: personas[avatar] };
            }
        }
        return null;
    }

    /**
     * Two Notion pages can describe the same persona (a copied page). Only the
     * first one is imported, the rest are reported as duplicates.
     */
    function findDuplicateInRun(name, parsed) {
        const wanted = String(parsed.description || '').trim();
        if (!wanted) {
            return null;
        }
        const list = byNameList.get(normalizeTitle(name)) || [];
        return list.find(function (item) {
            return claimed.has(item.avatar)
                && String((descriptions[item.avatar] || {}).description || '').trim() === wanted;
        }) || null;
    }

    /**
     * Same display name is normal ("Селена" with two bios), so a candidate is
     * the same persona only if the description or the avatar file matches.
     */
    function pickExisting(name, parsed) {        const key = normalizeTitle(name);
        const candidates = (byNameList.get(key) || []).filter(function (item) {
            return !claimed.has(item.avatar);
        });
        if (!candidates.length) {
            return null;
        }

        const wanted = String(parsed.description || '').trim();
        if (wanted) {
            const byDescription = candidates.find(function (item) {
                return String((descriptions[item.avatar] || {}).description || '').trim() === wanted;
            });
            if (byDescription) {
                return byDescription;
            }
        }

        if (parsed.avatar) {
            const byAvatar = candidates.find(function (item) {
                return item.avatar === parsed.avatar;
            });
            if (byAvatar) {
                return byAvatar;
            }
        }

        return null;
    }

    let ok = 0;
    let failed = 0;
    let skipped = 0;

    for (const page of pages) {
        const title = pageTitle(page);
        try {
            const snapshot = await readSnapshot(page.id);
            const blocks = snapshot ? [] : await listChildBlocks(page.id);
            const parsed = personaFromSnapshot(snapshot, blocks);
            const name = (snapshot && snapshot.name) || title;

            if (findDuplicateInRun(name, parsed)) {
                setStatus('⬇ ' + name + ': такая персона уже восстановлена из другой страницы — пропуск', 'muted');
                skipped++;
                continue;
            }

            const existing = findByPageId(page.id) || pickExisting(name, parsed);

            if (existing && !settings.importOverwrite) {
                const current = descriptions[existing.avatar] || {};
                if (String(current.description || '').trim()) {
                    claimed.add(existing.avatar);
                    setStatus('⬇ ' + name + ': персона уже есть — пропуск (включи «перезаписывать существующее», чтобы подтянуть из Notion)', 'muted');
                    skipped++;
                    continue;
                }
            }

            // The avatar file is the persona key: never let a different persona
            // take over an occupied one, or names and descriptions get clobbered.
            let targetFile = existing ? existing.avatar : '';

            if (!targetFile) {
                const base = safeFileName(name);
                let candidate = base + '.png';
                let index = 2;
                for (;;) {
                    const taken = Boolean(personas[candidate]);
                    const onDisk = await fileExists('/User%20Avatars/' + encodeURIComponent(candidate));
                    if (!taken && !onDisk) {
                        break;
                    }
                    candidate = base + ' (' + index + ').png';
                    index++;
                    if (index > 50) {
                        candidate = base + '-' + Date.now() + '.png';
                        break;
                    }
                }
                targetFile = candidate;
            }

            const exists = await fileExists('/User%20Avatars/' + encodeURIComponent(targetFile));
            if (!exists) {
                const blob = await notionCoverBlob(page.id);
                if (!blob) {
                    setStatus('⬇ ' + name + ': нет аватара ни в Таверне, ни в Notion — пропуск', 'muted');
                    skipped++;
                    continue;
                }
                await uploadPersonaAvatar(targetFile, blob);
            } else if (settings.importOverwrite && existing) {
                // Overwrite means "take the Notion version", including its picture.
                const blob = await notionCoverBlob(page.id);
                if (blob) {
                    await uploadPersonaAvatar(targetFile, blob);
                }
            }

            const occupied = personas[targetFile] && normalizeTitle(personas[targetFile]) !== normalizeTitle(name);
            if (occupied && !settings.importOverwrite) {
                setStatus('⬇ ' + name + ': аватар занят другой персоной — пропуск', 'muted');
                skipped++;
                continue;
            }

            personas[targetFile] = name;
            descriptions[targetFile] = Object.assign({}, descriptions[targetFile] || {}, {
                description: parsed.description || '',
                title: name,
                position: 0,
                ls_page_id: page.id,
            });
            claimed.add(targetFile);

            const nameKey = normalizeTitle(name);
            const list = byNameList.get(nameKey) || [];
            if (!list.some(function (item) { return item.avatar === targetFile; })) {
                list.push({ avatar: targetFile, name });
                byNameList.set(nameKey, list);
            }

            setStatus('⬇ ' + name + ': персона ' + (existing ? 'обновлена' : 'добавлена'), 'ok');
            ok++;
        } catch (err) {
            failed++;
            setStatus('⬇ ' + title + ': ' + err.message, 'error');
        }
    }

    if (ok > 0) {
        const context = getContext();
        try {
            if (typeof context.saveSettings === 'function') {
                await context.saveSettings();
            } else {
                persist();
            }
        } catch (err) {
            setStatus('⬇ Персоны добавлены, но настройки не записались: ' + err.message, 'error');
        }
    }

    return { ok, failed, skipped };
}

/**
 * Rebuild messages from a chat page when there is no machine-readable snapshot.
 * Role comes from the speaker name, which is a guess — the snapshot path is exact.
 */
function messagesFromChatBlocks(blocks, characterName) {
    const messages = [];
    for (const block of blocks) {
        if (block.type === 'code' && block.text.startsWith(SNAPSHOT_PREFIX)) {
            continue;
        }
        if (block.type !== 'paragraph') {
            continue;
        }
        const text = String(block.text || '');
        if (!text.trim()) {
            continue;
        }
        if (/^Показаны последние \d+ из \d+/.test(text)) {
            continue;
        }
        const separator = text.indexOf(': ');
        if (separator <= 0) {
            messages.push({ name: 'System', is_user: false, is_system: false, mes: text, send_date: '' });
            continue;
        }
        const speaker = text.slice(0, separator);
        messages.push({
            name: speaker,
            is_user: speaker !== characterName,
            is_system: false,
            mes: text.slice(separator + 2),
            send_date: '',
        });
    }
    return messages;
}

async function restoreChats() {
    const settings = getSettings();
    const pages = await listDatabasePages(settings.chatsDb);
    const characters = new Map();
    for (const character of await listServerCharacters()) {
        if (character && character.name) {
            characters.set(character.name, character);
        }
    }

    function findCharacter(name) {
        if (characters.has(name)) {
            return characters.get(name);
        }
        const wanted = normalizeTitle(name);
        for (const [key, character] of characters) {
            if (normalizeTitle(key) === wanted) {
                return character;
            }
        }
        return null;
    }

    let ok = 0;
    let failed = 0;
    let skipped = 0;

    for (const page of pages) {
        const title = pageTitle(page);
        try {
            const separator = title.lastIndexOf(' — ');
            const characterName = separator > 0 ? title.slice(0, separator) : title;
            const fileName = (separator > 0 ? title.slice(separator + 3) : 'chat').replace(/\.jsonl$/i, '');
            const character = findCharacter(characterName);

            if (!character) {
                skipped++;
                setStatus('⬇ ' + title + ': персонаж не найден в Таверне — пропуск', 'muted');
                continue;
            }

            const existing = await listCharacterChats(character);
            const already = existing.some(function (chat) {
                return String(chat.file_name).replace(/\.jsonl$/i, '') === fileName;
            });

            if (already && !settings.importOverwrite) {
                skipped++;
                setStatus('⬇ ' + title + ': чат уже есть — пропуск (включи «перезаписывать существующее»)', 'muted');
                continue;
            }

            const snapshot = await readSnapshot(page.id);
            let messages = [];
            let source = 'snapshot';

            if (snapshot && snapshot.kind === 'chat' && Array.isArray(snapshot.messages) && snapshot.messages.length) {
                messages = snapshot.messages;
            } else {
                messages = messagesFromChatBlocks(await listChildBlocks(page.id), characterName);
                source = 'text';
            }

            if (!messages.length) {
                skipped++;
                setStatus('⬇ ' + title + ': в странице нет сообщений — пропуск', 'muted');
                continue;
            }

            const response = await fetch('/api/chats/save', {
                method: 'POST',
                headers: getRequestHeaders(),
                body: JSON.stringify({
                    avatar_url: character.avatar,
                    file_name: fileName,
                    chat: messages,
                    force: true,
                }),
            });
            if (!response.ok) {
                throw new Error('chats/save: HTTP ' + response.status);
            }

            ok++;
            setStatus('⬇ ' + title + ': ' + messages.length + ' сообщений'
                + (source === 'text' ? ' (собрано из текста страницы)' : ''), 'ok');
        } catch (err) {
            failed++;
            setStatus('⬇ ' + title + ': ' + err.message, 'error');
        }
    }

    return { ok, failed, skipped };
}

async function runImport(category) {
    const settings = getSettings();
    if (!settings.token) {
        setStatus('Сначала укажите Notion integration token.', 'error');
        return;
    }

    const databaseId = settings[DB_KEYS[category]];
    if (!databaseId) {
        setStatus(CAT_LABELS[category] + ': укажите database ID.', 'error');
        return;
    }

    setBusy(true);
    setStatus('⬇ Импорт: ' + CAT_LABELS[category] + ' — старт', 'info');

    try {
        let result;
        if (category === 'lorebooks') {
            result = await restoreLorebooks();
        } else if (category === 'characters') {
            result = await restoreCharacters();
        } else if (category === 'chats') {
            result = await restoreChats();
        } else {
            result = await restorePersonas();
        }
        const parts = [result.ok + ' восстановлено'];
        if (result.skipped) {
            parts.push(result.skipped + ' пропущено');
        }
        if (result.failed) {
            parts.push(result.failed + ' ошибок');
        }
        setStatus('⬇ Импорт завершён: ' + parts.join(', '), result.failed > 0 ? 'error' : 'ok');
        if (result.skipped && !settings.importOverwrite) {
            setStatus('⬇ Пропущено то, что уже есть в Таверне. Включи «перезаписывать существующее», чтобы заменить.', 'muted');
        }
        setStatus('⟳ Обновите страницу Таверны (F5), чтобы увидеть изменения.', 'muted');
    } catch (err) {
        setStatus('⬇ Импорт: ' + err.message, 'error');
    } finally {
        setBusy(false);
    }
}

let autoSyncCounter = 0;
let autoSyncRunning = false;

function updateAutoState() {
    const element = jQuery('#ls_auto_state');
    if (!element.length) {
        return;
    }
    const settings = getSettings();
    if (!settings.autoSyncEnabled) {
        element.text('');
        return;
    }
    const every = Math.max(1, Number(settings.autoSyncEvery) || 10);
    element.text(autoSyncCounter + ' / ' + every);
}

/* ------------------------------------------------------------------ */
/* Markdown export (Obsidian vault)                                    */
/* ------------------------------------------------------------------ */

const CAT_FOLDERS = {
    lorebooks: 'Lorebooks',
    characters: 'Characters',
    personas: 'Personas',
    chats: 'Chats',
};

const ZIP_CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let index = 0; index < 256; index++) {
        let value = index;
        for (let bit = 0; bit < 8; bit++) {
            value = (value & 1) ? (0xEDB88320 ^ (value >>> 1)) : (value >>> 1);
        }
        table[index] = value >>> 0;
    }
    return table;
})();

function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let index = 0; index < bytes.length; index++) {
        crc = ZIP_CRC_TABLE[(crc ^ bytes[index]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

function utf8Bytes(text) {
    return new TextEncoder().encode(text);
}

/**
 * Minimal ZIP writer (stored, no compression) so the export needs no libraries.
 */
function buildZip(files) {
    const chunks = [];
    const central = [];
    let offset = 0;

    for (const file of files) {
        const nameBytes = utf8Bytes(file.path);
        const dataBytes = utf8Bytes(file.content);
        const crc = crc32(dataBytes);
        const size = dataBytes.length;

        const local = new Uint8Array(30 + nameBytes.length);
        const localView = new DataView(local.buffer);
        localView.setUint32(0, 0x04034b50, true);
        localView.setUint16(4, 20, true);
        localView.setUint16(6, 0x0800, true);
        localView.setUint16(8, 0, true);
        localView.setUint16(10, 0, true);
        localView.setUint16(12, 0x21, true);
        localView.setUint32(14, crc, true);
        localView.setUint32(18, size, true);
        localView.setUint32(22, size, true);
        localView.setUint16(26, nameBytes.length, true);
        localView.setUint16(28, 0, true);
        local.set(nameBytes, 30);

        chunks.push(local, dataBytes);

        const entry = new Uint8Array(46 + nameBytes.length);
        const entryView = new DataView(entry.buffer);
        entryView.setUint32(0, 0x02014b50, true);
        entryView.setUint16(4, 20, true);
        entryView.setUint16(6, 20, true);
        entryView.setUint16(8, 0x0800, true);
        entryView.setUint16(10, 0, true);
        entryView.setUint16(12, 0, true);
        entryView.setUint16(14, 0x21, true);
        entryView.setUint32(16, crc, true);
        entryView.setUint32(20, size, true);
        entryView.setUint32(24, size, true);
        entryView.setUint16(28, nameBytes.length, true);
        entryView.setUint32(42, offset, true);
        entry.set(nameBytes, 46);
        central.push(entry);

        offset += local.length + size;
    }

    const centralSize = central.reduce(function (sum, part) {
        return sum + part.length;
    }, 0);

    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, files.length, true);
    endView.setUint16(10, files.length, true);
    endView.setUint32(12, centralSize, true);
    endView.setUint32(16, offset, true);

    return new Blob(chunks.concat(central, [end]), { type: 'application/zip' });
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () {
        URL.revokeObjectURL(url);
    }, 10000);
}

function yamlString(value) {
    return '"' + String(value == null ? '' : value)
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"') + '"';
}

function safeFileName(title) {
    const cleaned = String(title || 'Untitled')
        .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return (cleaned || 'Untitled').slice(0, 120);
}

function notionBlocksToMarkdown(blocks) {
    const lines = [];

    for (const block of blocks) {
        if (block.type === 'code' && String(block.text || '').startsWith(SNAPSHOT_PREFIX)) {
            continue;
        }

        const text = String(block.text || '').trim();
        if (!text) {
            continue;
        }

        switch (block.type) {
            case 'heading_1': lines.push('# ' + text); break;
            case 'heading_2': lines.push('## ' + text); break;
            case 'heading_3': lines.push('### ' + text); break;
            case 'bulleted_list_item': lines.push('- ' + text); break;
            case 'numbered_list_item': lines.push('1. ' + text); break;
            case 'quote':
            case 'callout': lines.push('> ' + text); break;
            case 'to_do': lines.push('- [ ] ' + text); break;
            case 'code': lines.push('```\n' + text + '\n```'); break;
            case 'divider': lines.push('---'); break;
            default: lines.push(text);
        }

        lines.push('');
    }

    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

async function exportDatabase(category, settings) {
    const databaseId = settings[DB_KEYS[category]];
    if (!databaseId) {
        setStatus('📦 ' + CAT_LABELS[category] + ': database ID не задан — пропуск', 'muted');
        return { files: [], pages: 0 };
    }

    const pages = await listDatabasePages(databaseId);
    const files = [];
    const used = new Set();
    let done = 0;

    for (const page of pages) {
        done++;
        const title = pageTitle(page);
        setProgress('📦 ' + CAT_LABELS[category] + ': ' + done + ' / ' + pages.length);

        let name = safeFileName(title);
        if (used.has(name)) {
            let suffix = 2;
            while (used.has(name + ' (' + suffix + ')')) {
                suffix++;
            }
            name = name + ' (' + suffix + ')';
        }
        used.add(name);

        const blocks = await listChildBlocks(page.id);
        const header = [
            '---',
            'title: ' + yamlString(title),
            'category: ' + yamlString(category),
            'notion_id: ' + yamlString(page.id),
            'notion_url: ' + yamlString(page.url || ''),
            'last_edited: ' + yamlString(page.last_edited_time || ''),
            '---',
            '',
            '# ' + title,
            '',
        ].join('\n');

        files.push({
            path: CAT_FOLDERS[category] + '/' + name + '.md',
            content: header + notionBlocksToMarkdown(blocks),
        });
    }

    setProgress('');
    return { files, pages: pages.length };
}

async function runExport() {
    const settings = getSettings();
    if (!settings.token) {
        setStatus('Сначала укажите Notion integration token.', 'error');
        return;
    }

    const categories = ['lorebooks', 'characters', 'personas'];
    if (settings.exportChats) {
        categories.push('chats');
    }

    setBusy(true);
    setStatus('📦 Экспорт в Markdown: старт', 'info');

    try {
        const files = [];
        let totalPages = 0;

        for (const category of categories) {
            const result = await exportDatabase(category, settings);
            files.push.apply(files, result.files);
            totalPages += result.pages;
            setStatus('📦 ' + CAT_LABELS[category] + ': страниц — ' + result.pages, 'ok');
        }

        if (files.length === 0) {
            setStatus('📦 Нечего экспортировать: базы пусты.', 'muted');
            return;
        }

        const stamp = new Date().toISOString().slice(0, 10);
        downloadBlob(buildZip(files), 'lorebook-sync-' + stamp + '.zip');
        setStatus('📦 Готово: ' + files.length + ' файлов из ' + totalPages + ' страниц — архив скачан.', 'ok');
        setStatus('📦 Распакуйте архив в папку vault Obsidian.', 'muted');
    } catch (err) {
        setStatus('📦 Экспорт: ' + err.message, 'error');
    } finally {
        setProgress('');
        setBusy(false);
    }
}

/* ------------------------------------------------------------------ */
/* UI wiring                                                           */
/* ------------------------------------------------------------------ */

function bindDbInput(category) {
    const selector = '.lorebook-sync-settings [data-dbcat="' + category + '"], #ls_db_' + category;
    jQuery(selector)
        .val(getSettings()[DB_KEYS[category]])
        .on('input', function () {
            getSettings()[DB_KEYS[category]] = String(jQuery(this).val()).trim();
            persist();
        });
}

function bindUi() {
    const settings = getSettings();

    jQuery('#ls_token')
        .val(settings.token)
        .on('input', function () {
            settings.token = String(jQuery(this).val()).trim();
            persist();
        });

    jQuery('#ls_toggle_token').on('click', function () {
        const field = jQuery('#ls_token');
        const hidden = field.attr('type') === 'password';
        field.attr('type', hidden ? 'text' : 'password');
        jQuery(this).text(hidden ? t('hide') : t('show'));
    });

    for (const category of Object.keys(DB_KEYS)) {
        bindDbInput(category);
    }

    jQuery('#ls_include_empty')
        .prop('checked', Boolean(settings.includeEmpty))
        .on('change', function () {
            settings.includeEmpty = Boolean(jQuery(this).prop('checked'));
            persist();
        });

    jQuery('#ls_chat_limit')
        .val(settings.chatLimit)
        .on('input', function () {
            settings.chatLimit = Math.max(1, Number(jQuery(this).val()) || 1);
            persist();
        });

    jQuery('#ls_msg_limit')
        .val(settings.msgLimit)
        .on('input', function () {
            settings.msgLimit = Math.max(1, Number(jQuery(this).val()) || 1);
            persist();
        });

    jQuery('#ls_rewrite_chats')
        .prop('checked', Boolean(settings.rewriteChats))
        .on('change', function () {
            settings.rewriteChats = Boolean(jQuery(this).prop('checked'));
            persist();
        });

    jQuery('#ls_auto_sync')
        .prop('checked', Boolean(settings.autoSyncEnabled))
        .on('change', function () {
            settings.autoSyncEnabled = Boolean(jQuery(this).prop('checked'));
            autoSyncCounter = 0;
            updateAutoState();
            persist();
        });

    jQuery('#ls_auto_every')
        .val(settings.autoSyncEvery)
        .on('input', function () {
            settings.autoSyncEvery = Math.max(1, Number(jQuery(this).val()) || 1);
            updateAutoState();
            persist();
        });

    jQuery('#ls_upload_avatars')
        .prop('checked', Boolean(settings.uploadAvatars))
        .on('change', function () {
            settings.uploadAvatars = Boolean(jQuery(this).prop('checked'));
            persist();
        });

    jQuery('#ls_import_overwrite')
        .prop('checked', Boolean(settings.importOverwrite))
        .on('change', function () {
            settings.importOverwrite = Boolean(jQuery(this).prop('checked'));
            persist();
        });

    jQuery('#ls_restore_lorebooks').on('click', function () {
        runImport('lorebooks');
    });

    jQuery('#ls_restore_characters').on('click', function () {
        runImport('characters');
    });

    jQuery('#ls_restore_personas').on('click', function () {
        runImport('personas');
    });

    jQuery('#ls_restore_chats').on('click', function () {
        runImport('chats');
    });

    jQuery('#ls_export_chats')
        .prop('checked', Boolean(settings.exportChats))
        .on('change', function () {
            settings.exportChats = Boolean(jQuery(this).prop('checked'));
            persist();
        });

    jQuery('#ls_export_md').on('click', runExport);

    updateAutoState();

    jQuery('#ls_test').on('click', testConnection);
    jQuery('#ls_sync_all').on('click', syncAll);
    jQuery('#ls_create_dbs').on('click', createMissingDatabases);
    jQuery('#ls_find_dbs').on('click', findDatabasesByTitle);
    jQuery('#ls_refresh_dbs').on('click', function () {
        refreshDatabaseOptions();
    });

    jQuery('.ls-db-select').on('change', function () {
        const category = String(jQuery(this).attr('data-dbcat') || '');
        if (!DB_KEYS[category]) {
            return;
        }
        settings[DB_KEYS[category]] = String(jQuery(this).val() || '');
        setDbField(category, settings[DB_KEYS[category]]);
        persist();
        setStatus(CAT_LABELS[category] + ': ' + (settings[DB_KEYS[category]] || t('dbNotPicked')), 'muted');
    });

    jQuery('#ls_version').text('v' + EXT_VERSION);

    jQuery('.lorebook-sync-settings .ls-lang').on('click', function () {
        settings.lang = String(jQuery(this).attr('data-ls-lang') || 'ru');
        applyLanguage();
        persist();
    });

    applyLanguage();

    jQuery('#ls_parent_page')
        .val(settings.parentPageId)
        .on('input', function () {
            settings.parentPageId = String(jQuery(this).val()).trim();
            persist();
        });

    jQuery('.ls-sync-btn').on('click', function () {
        const category = jQuery(this).data('cat');
        if (category) {
            runCategory(category);
        }
    });
}

if (eventSource && event_types && event_types.MESSAGE_RECEIVED) {
    eventSource.on(event_types.MESSAGE_RECEIVED, autoSyncTick);
}

/**
 * Vault restore writes through the SillyTavern API, so the in-memory lists
 * have to be re-read afterwards.
 */
async function refreshAfterRestore() {
    const context = getContext();
    try {
        if (typeof context.getCharacters === 'function') {
            await context.getCharacters();
        }
        if (typeof context.updateWorldInfoList === 'function') {
            await context.updateWorldInfoList();
        }
    } catch (err) {
        console.warn('Lorebook Sync: refresh after restore failed', err);
    }
    setStatus('Если список персонажей не обновился — перезагрузи страницу (F5).', 'muted');
}

jQuery(async function () {
    try {
        const html = await getContext().renderExtensionTemplateAsync(
            'third-party/lorebook-sync',
            'settings',
        );
        const holder = Array.from(document.querySelectorAll('#top-settings-holder'))
            .find((h) => h.parentElement === document.body);
        const extBtn = holder && Array.from(holder.children).find((c) => c.id === 'extensions-settings-button');
        const host = (extBtn && extBtn.querySelector('#extensions_settings2')) || document.getElementById('extensions_settings2');
        jQuery(host).append(html);
        if (healSettingsFromMirror(getSettings())) {
            persist();
        }
        bindUi();
        panelApi = initPanel({
            t,
            onOpen: function () {
                refreshDatabaseOptions({ silent: true });
            },
        });
        const vaultApi = initVaultUi({
            t,
            version: EXT_VERSION,
            status: setStatus,
            progress: setProgress,
            busy: setBusy,
            afterRestore: refreshAfterRestore,
        });
        initTelegramUi({
            t,
            status: setStatus,
            progress: setProgress,
            busy: setBusy,
            getSettings,
            persist,
            buildBackup: vaultApi && vaultApi.buildBackup,
        });
        setStatus('Lorebook Sync v' + EXT_VERSION + ': готов', 'muted');
        console.log('Lorebook Sync: ready v' + EXT_VERSION);
        autoFillMissingDatabases();
    } catch (err) {
        console.error('Lorebook Sync: failed to render settings', err);
    }

    /* ✦ Selena's Hub — необязательная надстройка: без hub.js всё работает как обычно.
       open() возвращает true только когда панель реально открылась — иначе хаб
       сам покажет шторку с настройками расширения и клик не «проглотится». */
    try {
        await import('./hub.js');
        window.SelenaHub?.register({
            id: 'lorebook-sync',
            name: 'Lorebook Sync',
            icon: '🕯',
            description: 'Синхронизация лорбуков с Notion',
            open: () => {
                if (!panelApi || typeof panelApi.open !== 'function') return false;
                panelApi.open('vault');
                return true;
            },
        });
    } catch (e) { /* хаб недоступен */ }
});
