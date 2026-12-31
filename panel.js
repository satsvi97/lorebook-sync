/**
 * The extension lives in a separate panel: SillyTavern settings only keeps a
 * compact hub with a button, everything else is grouped into tabs.
 * Nodes are moved, not re-created, so all existing bindings keep working.
 *
 * 0.13.0: панель — нативный <dialog> (focus-trap, Esc, возврат фокуса),
 * вкладки — <button role="tab">, спиннер — SVG-кольцо → галочка.
 */

const TABS = [
    { id: 'vault', icon: '🗄', label: 'tabVault' },
    { id: 'telegram', icon: '✈️', label: 'tabTelegram' },
    { id: 'notion', icon: '📓', label: 'tabNotion' },
    { id: 'auto', icon: '🤖', label: 'tabAuto' },
    { id: 'import', icon: '⬇', label: 'tabImport' },
    { id: 'export', icon: '📦', label: 'tabExport' },
];

const SPINNER_HTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
        '<circle class="ls-ring-track" cx="12" cy="12" r="8.5"/>' +
        '<circle class="ls-ring-arc" cx="12" cy="12" r="8.5"/>' +
        '<path class="ls-ring-check" d="M7.5 12.5l3 3 6-6.5"/>' +
        '<path class="ls-ring-x" d="M8.5 8.5l7 7M15.5 8.5l-7 7"/>' +
    '</svg>';

const CLOSE_MS = 170;

function prefersReducedMotion() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

export function initPanel(hooks) {
    const t = hooks.t;
    const onOpen = hooks.onOpen || function () {};
    const onClose = hooks.onClose || function () {};

    const source = document.getElementById('ls_panel_source');
    if (!source || document.getElementById('ls_panel')) {
        return { open: function () {}, close: function () {}, isOpen: function () { return false; } };
    }

    const dialog = document.createElement('dialog');
    dialog.id = 'ls_panel';
    dialog.className = 'lorebook-sync-settings ls-panel';
    dialog.setAttribute('aria-label', 'Lorebook Sync');
    dialog.innerHTML =
        '<div class="ls-panel-card" role="document">' +
            '<div class="ls-panel-head">' +
                '<div class="ls-panel-title">✦ LOREBOOK SYNC ✦</div>' +
                '<div class="ls-panel-tabs" role="tablist" aria-label="Разделы"></div>' +
                '<div class="ls-panel-head-right">' +
                    '<span id="ls_spinner" class="ls-spinner" data-state="idle" role="status" aria-label="Идёт операция">' + SPINNER_HTML + '</span>' +
                    '<button type="button" class="ls-panel-close" aria-label="Закрыть" title="Закрыть">✕</button>' +
                '</div>' +
            '</div>' +
            '<div class="ls-panel-body"></div>' +
            '<div class="ls-panel-foot"></div>' +
            '<div class="ls-panel-credit">сделано с любовью · ✦ Selena\'s Tavern ✦</div>' +
        '</div>';
    document.body.appendChild(dialog);

    const tabBar = dialog.querySelector('.ls-panel-tabs');
    const body = dialog.querySelector('.ls-panel-body');
    const foot = dialog.querySelector('.ls-panel-foot');

    for (const tab of TABS) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ls-panel-tab';
        button.dataset.lsTabButton = tab.id;
        button.setAttribute('role', 'tab');
        button.setAttribute('aria-selected', 'false');
        button.setAttribute('aria-controls', 'ls_tab_pane_' + tab.id);
        button.innerHTML = '<span class="ls-panel-tab-icon" aria-hidden="true">' + tab.icon + '</span><span>' + t(tab.label) + '</span>';
        button.addEventListener('click', function () {
            activate(tab.id);
        });
        button.addEventListener('keydown', function (event) {
            const index = TABS.findIndex((item) => item.id === tab.id);
            if (event.key === 'ArrowRight') {
                event.preventDefault();
                const next = TABS[(index + 1) % TABS.length];
                activate(next.id);
                tabBar.querySelector('[data-ls-tab-button="' + next.id + '"]')?.focus();
            } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                const prev = TABS[(index - 1 + TABS.length) % TABS.length];
                activate(prev.id);
                tabBar.querySelector('[data-ls-tab-button="' + prev.id + '"]')?.focus();
            }
        });
        tabBar.appendChild(button);
    }

    for (const pane of Array.from(source.querySelectorAll('.ls-tab-pane'))) {
        const id = pane.dataset.lsTab || '';
        pane.id = 'ls_tab_pane_' + id;
        pane.setAttribute('role', 'tabpanel');
        body.appendChild(pane);
    }
    source.remove();

    const progress = document.getElementById('ls_progress');
    const log = document.getElementById('ls_log');
    if (progress) foot.appendChild(progress);
    if (log) foot.appendChild(log);

    function activate(id) {
        for (const tab of tabBar.querySelectorAll('.ls-panel-tab')) {
            const active = tab.dataset.lsTabButton === id;
            tab.classList.toggle('is-active', active);
            tab.setAttribute('aria-selected', active ? 'true' : 'false');
            tab.tabIndex = active ? 0 : -1;
        }
        for (const pane of body.querySelectorAll('.ls-tab-pane')) {
            pane.classList.toggle('is-active', pane.dataset.lsTab === id);
        }
        body.scrollTop = 0;
    }

    function isOpen() {
        return dialog.open;
    }

    function open(tabId) {
        if (dialog.open) return;
        dialog.classList.remove('is-closing');
        dialog.showModal();
        document.body.classList.add('ls-panel-open');
        activate(tabId || activeTabId() || 'vault');
        try {
            onOpen();
        } catch (err) {
            console.warn('[lorebook-sync] panel open hook failed', err);
        }
    }

    function finishClose() {
        dialog.classList.remove('is-closing');
        if (dialog.open) dialog.close();
    }

    function close() {
        if (!dialog.open) return;
        if (dialog.classList.contains('is-closing')) return;
        if (prefersReducedMotion()) {
            finishClose();
            return;
        }
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            dialog.removeEventListener('animationend', onEnd);
            finishClose();
        };
        const onEnd = (event) => {
            if (event.target === dialog.querySelector('.ls-panel-card')) finish();
        };
        dialog.classList.add('is-closing');
        dialog.addEventListener('animationend', onEnd);
        setTimeout(finish, CLOSE_MS + 90);
    }

    function activeTabId() {
        const active = body.querySelector('.ls-tab-pane.is-active');
        return active ? active.dataset.lsTab : null;
    }

    dialog.querySelector('.ls-panel-close').addEventListener('click', close);
    dialog.addEventListener('click', function (event) {
        if (event.target === dialog) close();
    });
    dialog.addEventListener('cancel', function (event) {
        event.preventDefault();
        close();
    });
    dialog.addEventListener('close', function () {
        document.body.classList.remove('ls-panel-open');
        dialog.classList.remove('is-closing');
        try { onClose(); } catch (err) { console.warn('[lorebook-sync] panel close hook failed', err); }
    });

    jQuery('#ls_open_panel').on('click', function () {
        open('vault');
    });

    function updateLabels() {
        for (const tab of TABS) {
            const button = tabBar.querySelector('[data-ls-tab-button="' + tab.id + '"] span:last-child');
            if (button) button.textContent = t(tab.label);
        }
    }

    activate('vault');
    for (const tab of tabBar.querySelectorAll('.ls-panel-tab')) {
        tab.tabIndex = tab.classList.contains('is-active') ? 0 : -1;
    }

    return { open, close, isOpen, updateLabels };
}
