'use strict';

// A tray icon exists only for an active session. The controls never start a
// watcher or a link, and cannot approve or interrupt a controller transfer.
function backgroundControls({ platform, window, blocked, makeTray, menu, applicationMenu, stopGames, stopLink }) {
  let games = 0, link = false, tray, hidden = false, attention = false;
  const active = () => !!(games || link);
  const live = () => {
    const win = window();
    if (win && !win.isDestroyed()) return win;
  };
  function show() {
    const win = live();
    if (!win) return;
    hidden = false;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  function background() {
    const win = live();
    if (!win || !active() || blocked()) return false;
    // Some Linux desktops omit the notification area entirely. Keep a task
    // switcher entry there, and whenever the host could not create an icon.
    if (!tray || platform === 'linux' || win.isFullScreen()) win.minimize();
    else { hidden = true; win.hide(); }
    return true;
  }
  const actions = [
    { id: 'session-show', label: 'Show VKB Unleashed', click: show },
    { id: 'session-background', label: 'Run in Background', enabled: active, click: background },
    { id: 'session-stop-games', label: 'Stop All Game Detection', enabled: () => games > 0,
      click() { if (games) { show(); stopGames(); } } },
    { id: 'session-stop-link', label: 'Stop Controller Link', enabled: () => link,
      click() { if (link) { show(); stopLink(); } } },
  ];
  const items = () => actions.map(({ enabled, ...action }) => ({ ...action, enabled: !enabled || enabled() }));
  function remove() {
    const previous = tray;
    tray = undefined;
    if (previous && !previous.isDestroyed()) previous.destroy();
  }
  function refresh() {
    const appMenu = applicationMenu();
    const commands = items();
    for (const { id, enabled } of commands) {
      const item = appMenu?.getMenuItemById(id);
      if (item) item.enabled = enabled;
    }
    if (active()) {
      try {
        if (!tray) {
          tray = makeTray();
          if (platform !== 'darwin') tray.on('click', show);
        }
        const label = [attention && 'Review needed', games && ('Game detection · ' + games + (games === 1 ? ' controller' : ' controllers')),
          link && 'Controller link active'].filter(Boolean).join(' / ');
        tray.setToolTip('VKB Unleashed · ' + label);
        tray.setContextMenu(menu([
          { label, enabled: false }, { type: 'separator' },
          ...commands.filter(item => item.enabled && item.id !== 'session-background'),
        ]));
        return;
      } catch {
        // A missing notification service must never break USB cleanup.
        remove();
      }
    } else remove();
    if (hidden) show();
  }
  return {
    items, show, background,
    games(count) { if (games !== count) { games = count; refresh(); } },
    link(value) { if (link !== value) { link = value; refresh(); } },
    attention(value) { if (attention !== value) { attention = value; if (active()) refresh(); } },
    clear() { games = 0; link = false; attention = false; refresh(); },
  };
}

module.exports = { backgroundControls };
