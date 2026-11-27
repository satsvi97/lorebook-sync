/**
 * The extension lives in a separate panel: SillyTavern settings only keeps a
 * compact hub with a button, everything else is grouped into tabs.
 * Nodes are moved, not re-created, so all existing bindings keep working.
 */

const TABS = [
    { id: 'vault', icon: '🗄', label: 'tabVault' },
    { id: 'telegram', icon: '✈️', label: 'tabTelegram' },
    { id: 'notion', icon: '📓', label: 'tabNotion' },
    { id: 'auto', icon: '🤖', label: 'tabAuto' },
    { id: 'import', icon: '⬇', label: 'tabImport' },
    { id: 'export', icon: '📦', label: 'tabExport' },
];

export function initPanel(hooks) {
    const t = hooks.t;
    const onOpen = hooks.onOpen || function () {};

    const source = document.getElementById('ls_panel_source');
    if (!source || document.getElementById('ls_panel')) {
        return { open: function () {}, close: function () {} };
    }

    const overlay = document.createElement('div');
    overlay.id = 'ls_panel';
    overlay.className = 'lorebook-sync-settings ls-panel';
    overlay.innerHTML =
        '<div class="ls-panel-card" role="dialog" aria-modal="true">' +
            '<div class="ls-panel-head">' +
                '<div class="ls-panel-title">✦ LOREBOOK SYNC ✦</div>' +
                '<div class="ls-panel-tabs" role="tablist"></div>' +
                '<div class="ls-panel-head-right">' +
                    '<div id="ls_spinner" class="ls-spinner" aria-hidden="true" title="Идёт операция">✦</div>' +
                    '<div class="ls-panel-close" title="Закрыть">✕</div>' +
                '</div>' +
            '</div>' +
            '<div class="ls-panel-body"></div>' +
            '<div class="ls-panel-foot"></div>' +
            '<div class="ls-panel-credit">сделано с любовью · ✦ Selena\'s Tavern ✦</div>' +
        '</div>';
    document.body.appendChild(overlay);

    const tabBar = overlay.querySelector('.ls-panel-tabs');
    const body = overlay.querySelector('.ls-panel-body');
    const foot = overlay.querySelector('.ls-panel-foot');

    for (const tab of TABS) {
        const button = document.createElement('div');
        button.className = 'ls-panel-tab';
        button.dataset.lsTabButton = tab.id;
        button.innerHTML = '<span class="ls-panel-tab-icon">' + tab.icon + '</span><span>' + t(tab.label) + '</span>';
        button.addEventListener('click', function () {
            activate(tab.id);
        });
        tabBar.appendChild(button);
    }

    for (const pane of Array.from(source.querySelectorAll('.ls-tab-pane'))) {
        body.appendChild(pane);
    }
    source.remove();

    const progress = document.getElementById('ls_progress');
    const log = document.getElementById('ls_log');
    if (progress) foot.appendChild(progress);
    if (log) foot.appendChild(log);

    function activate(id) {
        overlay.querySelectorAll('.ls-panel-tab').forEach(tab => {
            tab.classList.toggle('is-active', tab.dataset.lsTabButton === id);
        });
        body.querySelectorAll('.ls-tab-pane').forEach(pane => {
            pane.classList.toggle('is-active', pane.dataset.lsTab === id);
        });
        body.scrollTop = 0;
    }

    function open(tabId) {
        overlay.classList.add('is-open');
        document.body.classList.add('ls-panel-open');
        activate(tabId || activeTabId() || 'vault');
        try {
            onOpen();
        } catch (err) {
            console.warn('[lorebook-sync] panel open hook failed', err);
        }
    }

    function close() {
        overlay.classList.remove('is-open');
        document.body.classList.remove('ls-panel-open');
    }

    function activeTabId() {
        const active = body.querySelector('.ls-tab-pane.is-active');
        return active ? active.dataset.lsTab : null;
    }

    overlay.querySelector('.ls-panel-close').addEventListener('click', close);
    overlay.addEventListener('mousedown', function (event) {
        if (event.target === overlay) close();
    });
    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && overlay.classList.contains('is-open')) {
            close();
        }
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

    return { open, close, updateLabels };
}
