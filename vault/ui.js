/**
 * Vault UI: local backups, history, diffs and restore plans.
 * All state stays in the browser, nothing leaves the machine.
 */

import { collectVault, DEFAULT_SCOPE } from './collect.js';
import { applyRestore, planRestore } from './restore.js';
import { diffChats, diffManifests, diffWorlds, packVault, unpackVault } from './diff.js';
import { deleteSnapshot, listSnapshots, loadSnapshot, pruneSnapshots, saveSnapshot } from './history.js';
import { formatBytes, formatDate, parseJson } from './util.js';

const SECTION_ORDER = ['worlds', 'characters', 'personas', 'chats', 'groups', 'groupChats'];
const KEEP_SNAPSHOTS = 30;

function el(html) {
    const wrap = document.createElement('div');
    wrap.innerHTML = html.trim();
    return wrap.firstElementChild;
}

function escapeHtml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function countsLine(manifest, t) {
    const counts = (manifest && manifest.counts) || {};
    const parts = [];
    const pairs = [
        ['worlds', 'vaultCountWorlds'],
        ['characters', 'vaultCountCharacters'],
        ['chats', 'vaultCountChats'],
        ['personas', 'vaultCountPersonas'],
        ['groups', 'vaultCountGroups'],
    ];
    for (const [key, label] of pairs) {
        if (counts[key]) parts.push(t(label).replace('{n}', counts[key]));
    }
    return parts.join(' · ') || t('vaultCountEmpty');
}

export function initVaultUi(hooks) {
    const t = hooks.t;
    const status = hooks.status || function () {};
    const progress = hooks.progress || function () {};
    const busy = hooks.busy || function () {};
    const version = hooks.version || '0.0.0';

    const root = jQuery('.lorebook-sync-settings');
    if (!root.length || !jQuery('#ls_vault_backup').length) {
        return;
    }

    const report = jQuery('#ls_vault_report');
    const historyBox = jQuery('#ls_vault_history');
    const searchInput = document.getElementById('ls_vault_search');
    let pending = null;
    let scope = Object.assign({}, DEFAULT_SCOPE);
    let lastSnapshots = null;

    function scopeFromUi() {
        scope = {
            worlds: jQuery('#ls_vault_scope_worlds').prop('checked'),
            characters: jQuery('#ls_vault_scope_characters').prop('checked'),
            personas: jQuery('#ls_vault_scope_personas').prop('checked'),
            chats: jQuery('#ls_vault_scope_chats').prop('checked'),
            groups: jQuery('#ls_vault_scope_groups').prop('checked'),
        };
        return scope;
    }

    function showReport(html) {
        report.html(html).addClass('is-open');
    }

    function clearReport() {
        report.empty().removeClass('is-open');
        pending = null;
    }

    /** Shared with the Telegram tab: collect + pack, no download, no history. */
    async function buildBackup() {
        const selected = scopeFromUi();
        if (!Object.values(selected).some(Boolean)) {
            status(t('vaultPickScope'), 'error');
            return null;
        }

        const started = Date.now();
        const { manifest, files } = await collectVault({
            scope: selected,
            generatorVersion: version,
            onProgress(state) {
                const total = state.total ? ' / ' + state.total : '';
                progress(state.label + ' ' + (state.done + 1) + total);
            },
        });

        if (!files.length) {
            status(t('vaultNoData'), 'error');
            return null;
        }

        progress(t('vaultPacking'));
        const archive = await packVault(manifest, files);
        const blob = new Blob([archive], { type: 'application/zip' });
        const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
        return { blob, manifest, filename: 'tavern-' + stamp + '.zip', started };
    }

    async function storeBackup(manifest, blob) {
        try {
            await saveSnapshot({
                id: 'vault-' + Date.now(),
                createdAt: manifest.createdAt || new Date().toISOString(),
                size: blob.size,
                manifest,
                blob,
            });
            await pruneSnapshots(KEEP_SNAPSHOTS);
            return true;
        } catch (err) {
            console.warn('[vault] history write failed', err);
            return false;
        }
    }

    async function makeBackup(options = {}) {
        busy(true);
        status(t('vaultCollecting'), 'info');
        try {
            const backup = await buildBackup();
            if (!backup) return;

            downloadBlob(backup.blob, backup.filename);
            const stored = await storeBackup(backup.manifest, backup.blob);

            const seconds = Math.round((Date.now() - backup.started) / 1000);
            status(t(stored ? 'vaultSaved' : 'vaultSavedNoHistory')
                .replace('{size}', formatBytes(backup.blob.size))
                .replace('{seconds}', seconds), stored ? 'ok' : 'muted');
            await renderHistory();
        } catch (err) {
            console.error('[vault] backup failed', err);
            status(t('vaultFailed') + err.message, 'error');
        } finally {
            progress('');
            busy(false);
        }
    }

    function snapshotHaystack(snapshot) {
        const manifest = snapshot.manifest || {};
        const files = Array.isArray(manifest.files) ? manifest.files : [];
        return [
            formatDate(snapshot.createdAt),
            countsLine(manifest, t),
            formatBytes(snapshot.size),
            ...files.map((file) => [file.name, file.path, file.characterName, file.groupName].filter(Boolean).join(' ')),
        ].join(' ').toLowerCase();
    }

    function renderHistoryList(snapshots) {
        const query = String(searchInput?.value || '').trim().toLowerCase();
        const filtered = query ? snapshots.filter((snapshot) => snapshotHaystack(snapshot).includes(query)) : snapshots;
        if (!filtered.length) {
            historyBox.html('<small class="ls-vault-hint">' + escapeHtml(t('vaultEmpty')) + '</small>');
            return;
        }

        const rows = filtered.map((snapshot, index) => {
            // «предыдущий» для диффа — соседний по полной истории, а не по отфильтрованной
            const fullIndex = snapshots.indexOf(snapshot);
            const previous = snapshots[fullIndex + 1];
            const when = formatDate(snapshot.createdAt);
            return '' +
                '<div class="ls-vault-row" data-id="' + escapeHtml(snapshot.id) + '">' +
                    '<div class="ls-vault-row-main">' +
                        '<div class="ls-vault-row-title">' + escapeHtml(when) + '</div>' +
                        '<div class="ls-vault-row-sub">' + escapeHtml(formatBytes(snapshot.size)) + ' · ' +
                            escapeHtml(countsLine(snapshot.manifest, t)) + '</div>' +
                    '</div>' +
                    '<div class="ls-vault-row-actions">' +
                        (previous ? '<div class="menu_button ls-vault-diff" data-id="' + escapeHtml(snapshot.id) +
                            '" data-prev="' + escapeHtml(previous.id) + '">' + escapeHtml(t('vaultDiff')) + '</div>' : '') +
                        '<div class="menu_button ls-vault-restore" data-id="' + escapeHtml(snapshot.id) + '">' +
                            escapeHtml(t('vaultRestore')) + '</div>' +
                        '<div class="menu_button ls-vault-download" data-id="' + escapeHtml(snapshot.id) + '" title="' +
                            escapeHtml(t('vaultDownload')) + '">⤓</div>' +
                        '<div class="menu_button ls-vault-delete" data-id="' + escapeHtml(snapshot.id) + '" title="' +
                            escapeHtml(t('vaultDelete')) + '">✕</div>' +
                    '</div>' +
                '</div>';
        }).join('');

        historyBox.html('<div class="ls-vault-rows">' + rows + '</div>');
    }

    async function renderHistory() {
        let snapshots = [];
        try {
            snapshots = await listSnapshots();
        } catch (err) {
            historyBox.html('<small class="ls-vault-hint">' + escapeHtml(t('vaultHistoryBroken') + err.message) + '</small>');
            return;
        }

        lastSnapshots = snapshots;
        if (!snapshots.length) {
            historyBox.html('<small class="ls-vault-hint">' + escapeHtml(t('vaultEmpty')) + '</small>');
            return;
        }
        renderHistoryList(snapshots);
    }

    searchInput?.addEventListener('input', () => {
        if (lastSnapshots) renderHistoryList(lastSnapshots);
    });

    function sectionTitle(section) {
        const keys = {
            worlds: 'vaultSecWorlds',
            characters: 'vaultSecCharacters',
            personas: 'vaultSecPersonas',
            chats: 'vaultSecChats',
            groups: 'vaultSecGroups',
            groupChats: 'vaultSecGroupChats',
        };
        return t(keys[section] || section);
    }

    async function renderDiff(id, previousId) {
        busy(true);
        try {
            const current = await loadSnapshot(id);
            const previous = await loadSnapshot(previousId);
            if (!current || !previous) {
                status(t('vaultSnapshotMissing'), 'error');
                return;
            }

            const diff = diffManifests(previous.manifest, current.manifest);
            const details = {};

            // Entry-level detail for lorebooks and chats: both archives are local.
            try {
                const before = await unpackVault(new Uint8Array(await previous.blob.arrayBuffer()));
                const after = await unpackVault(new Uint8Array(await current.blob.arrayBuffer()));

                for (const section of SECTION_ORDER) {
                    const changed = diff.sections[section].changed;
                    if (!changed.length) continue;
                    const lines = [];
                    for (const file of changed) {
                        const a = before.files.get(file.path);
                        const b = after.files.get(file.path);
                        if (!a || !b) continue;
                        if (file.kind === 'world') {
                            const worldDiff = diffWorlds(parseJson(a), parseJson(b));
                            const parts = [];
                            if (worldDiff.added.length) parts.push('+' + worldDiff.added.length);
                            if (worldDiff.removed.length) parts.push('−' + worldDiff.removed.length);
                            if (worldDiff.changed.length) parts.push('~' + worldDiff.changed.length);
                            const names = []
                                .concat(worldDiff.added.map(entry => '+ ' + entry.label))
                                .concat(worldDiff.changed.map(entry => '~ ' + entry.after.label))
                                .concat(worldDiff.removed.map(entry => '− ' + entry.label));
                            lines.push('<li><b>' + escapeHtml(file.name) + '</b> ' + parts.join(' ') +
                                (names.length ? '<div class="ls-vault-names">' + escapeHtml(names.slice(0, 12).join(' · ')) + '</div>' : '') +
                                '</li>');
                        } else if (file.kind === 'chat') {
                            const chatDiff = diffChats(parseJson(a), parseJson(b));
                            const sign = chatDiff.delta > 0 ? '+' + chatDiff.delta : String(chatDiff.delta);
                            lines.push('<li>' + escapeHtml(file.name) + ': ' + chatDiff.before + ' → ' + chatDiff.after +
                                ' (' + sign + (chatDiff.edited ? ', ' + t('vaultChatEdited') : '') + ')</li>');
                        }
                    }
                    if (lines.length) details[section] = lines;
                }
            } catch (err) {
                console.warn('[vault] detail diff failed', err);
            }

            const blocks = SECTION_ORDER.map(section => {
                const entry = diff.sections[section];
                if (!entry || !entry.total) return '';
                const badges = [
                    entry.added.length ? '<span class="ls-vault-badge plus">+' + entry.added.length + '</span>' : '',
                    entry.removed.length ? '<span class="ls-vault-badge minus">−' + entry.removed.length + '</span>' : '',
                    entry.changed.length ? '<span class="ls-vault-badge tilde">~' + entry.changed.length + '</span>' : '',
                ].join(' ');
                const names = entry.added.concat(entry.changed).slice(0, 8)
                    .map(file => escapeHtml(file.name || file.key)).join(', ');
                const detail = details[section] ? '<ul class="ls-vault-detail">' + details[section].join('') + '</ul>' : '';
                return '<div class="ls-vault-diff-block"><div><b>' + escapeHtml(sectionTitle(section)) + '</b> ' + badges + '</div>' +
                    (details[section] ? '' : (names ? '<div class="ls-vault-names">' + names + '</div>' : '')) + detail + '</div>';
            }).join('');

            const header = '<div class="ls-vault-report-head">' + escapeHtml(t('vaultDiffTitle')) + ': ' +
                escapeHtml(formatDate(previous.manifest.createdAt)) + ' → ' + escapeHtml(formatDate(current.manifest.createdAt)) +
                '<div class="ls-vault-report-close">✕</div></div>';

            showReport(header + (blocks || '<div class="ls-vault-hint">' + escapeHtml(t('vaultDiffNone')) + '</div>'));
        } catch (err) {
            console.error('[vault] diff failed', err);
            status(t('vaultFailed') + err.message, 'error');
        } finally {
            busy(false);
        }
    }

    async function startRestore(id) {
        busy(true);
        status(t('vaultPlanning'), 'info');
        try {
            const snapshot = await loadSnapshot(id);
            if (!snapshot) {
                status(t('vaultSnapshotMissing'), 'error');
                return;
            }
            const mode = jQuery('#ls_vault_overwrite').prop('checked') ? 'overwrite' : 'add-only';
            const plan = await planRestore(snapshot.manifest, { mode });
            pending = { id, mode, plan };

            const summary = plan.summary;
            const SECTION_KINDS = {
                worlds: ['world'],
                characters: ['character'],
                personas: ['personaAvatar', 'personas'],
                chats: ['chat'],
                groups: ['group'],
                groupChats: ['groupChat'],
            };
            const rows = SECTION_ORDER.map(section => {
                const items = plan.items.filter(item => SECTION_KINDS[section].includes(item.kind));
                if (!items.length) return '';
                const parts = [
                    items.filter(i => i.action === 'create').length ? '+' + items.filter(i => i.action === 'create').length : '',
                    items.filter(i => i.action === 'overwrite').length ? '~' + items.filter(i => i.action === 'overwrite').length : '',
                    items.filter(i => i.action === 'skip').length ? '=' + items.filter(i => i.action === 'skip').length : '',
                ].filter(Boolean).join(' ');
                return '<div class="ls-vault-diff-block"><b>' + escapeHtml(sectionTitle(section)) + '</b> ' + parts + '</div>';
            }).join('');

            showReport(
                '<div class="ls-vault-report-head">' + escapeHtml(t('vaultPlanTitle')) + ': ' +
                    escapeHtml(formatDate(snapshot.manifest.createdAt)) + '<div class="ls-vault-report-close">✕</div></div>' +
                '<div class="ls-vault-plan">' + rows + '</div>' +
                '<div class="ls-vault-plan-summary">' +
                    escapeHtml(t('vaultPlanSummary')
                        .replace('{create}', summary.create)
                        .replace('{overwrite}', summary.overwrite)
                        .replace('{skip}', summary.skip)) +
                '</div>' +
                '<div class="ls-vault-plan-actions">' +
                    '<div class="menu_button ls-vault-apply">' + escapeHtml(t('vaultApply')) + '</div>' +
                    '<div class="menu_button ls-vault-cancel">' + escapeHtml(t('vaultCancel')) + '</div>' +
                '</div>'
            );
        } catch (err) {
            console.error('[vault] plan failed', err);
            status(t('vaultFailed') + err.message, 'error');
        } finally {
            busy(false);
        }
    }

    async function applyPending() {
        if (!pending) return;
        const snapshot = await loadSnapshot(pending.id);
        if (!snapshot) {
            status(t('vaultSnapshotMissing'), 'error');
            return;
        }

        busy(true);
        status(t('vaultRestoring'), 'info');
        try {
            const archive = await unpackVault(new Uint8Array(await snapshot.blob.arrayBuffer()));
            const result = await applyRestore(archive.manifest, archive.files, pending.plan, {
                onProgress(state) {
                    progress(state.label + ' ' + state.done + ' / ' + state.total);
                },
            });

            const text = t('vaultRestored')
                .replace('{ok}', result.restored)
                .replace('{skipped}', result.skipped)
                .replace('{failed}', result.failed);
            status(text, result.failed ? 'error' : 'ok');

            if (result.errors.length) {
                showReport('<div class="ls-vault-report-head">' + escapeHtml(t('vaultRestoreErrors')) +
                    '<div class="ls-vault-report-close">✕</div></div><ul class="ls-vault-detail">' +
                    result.errors.slice(0, 20).map(error => '<li>' + escapeHtml(error) + '</li>').join('') + '</ul>');
            } else {
                clearReport();
            }

            if (typeof hooks.afterRestore === 'function') {
                hooks.afterRestore(result);
            }
        } catch (err) {
            console.error('[vault] restore failed', err);
            status(t('vaultFailed') + err.message, 'error');
        } finally {
            progress('');
            busy(false);
        }
    }

    async function importBuffer(buffer, name) {
        const { manifest } = await unpackVault(buffer);
        await storeBackup(manifest, new Blob([buffer], { type: 'application/zip' }));
        await renderHistory();
        return manifest;
    }

    async function importFile(file) {
        busy(true);
        status(t('vaultReading'), 'info');
        try {
            await importBuffer(new Uint8Array(await file.arrayBuffer()), file.name);
            status(t('vaultImported').replace('{name}', file.name), 'ok');
        } catch (err) {
            console.error('[vault] import failed', err);
            status(t('vaultBadFile') + err.message, 'error');
        } finally {
            busy(false);
        }
    }

    jQuery('#ls_vault_backup').on('click', () => makeBackup());

    jQuery('#ls_vault_pick').on('click', () => jQuery('#ls_vault_file').trigger('click'));

    jQuery('#ls_vault_file').on('change', function () {
        const file = this.files && this.files[0];
        this.value = '';
        if (file) importFile(file);
    });

    historyBox.on('click', '.ls-vault-diff', function () {
        renderDiff(jQuery(this).attr('data-id'), jQuery(this).attr('data-prev'));
    });

    historyBox.on('click', '.ls-vault-restore', function () {
        startRestore(jQuery(this).attr('data-id'));
    });

    historyBox.on('click', '.ls-vault-download', async function () {
        const snapshot = await loadSnapshot(jQuery(this).attr('data-id'));
        if (!snapshot) return;
        const stamp = String(snapshot.createdAt).slice(0, 16).replace(/[:T]/g, '-');
        downloadBlob(snapshot.blob, 'tavern-' + stamp + '.zip');
    });

    historyBox.on('click', '.ls-vault-delete', async function () {
        const id = jQuery(this).attr('data-id');
        if (!confirm(t('vaultDeleteConfirm'))) return;
        await deleteSnapshot(id);
        await renderHistory();
        status(t('vaultDeleted'), 'muted');
    });

    report.on('click', '.ls-vault-apply', applyPending);
    report.on('click', '.ls-vault-cancel', clearReport);
    report.on('click', '.ls-vault-report-close', clearReport);

    renderHistory();

    return { makeBackup, renderHistory, buildBackup, importBuffer };
}
