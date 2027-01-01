const { app, BrowserWindow, Tray, Menu, screen, ipcMain, nativeImage, systemPreferences, powerMonitor, shell, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const T = require('./i18n');
const { startTracker, readMacDockInfo, dockSlots } = require('./tracker');
const { createUpdater } = require('./updater');
const { describeScreens, toggleScreen, screenName, showScreenChoice } = require('./screens');

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const TEST = process.env.SNOW_TEST === '1';

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

// Power saving: Chromium features this little overlay app never needs.
app.commandLine.appendSwitch('disable-features',
  'SpareRendererForSitePerProcess,CalculateNativeWinOcclusion,MediaRouter,DialMediaRouteProvider,AutofillServerCommunication,OptimizationHints,Translate');
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-breakpad');
app.commandLine.appendSwitch('disable-renderer-accessibility');
// Sounds are made in the overlay without a click first.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// A smaller JavaScript heap: the overlay needs only a few MB.
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=96 --max-semi-space-size=2');

const DEFAULTS = {
  lang: 'uk', enabled: true, amount: 60, size: 3, speed: 3, wind: 1, shape: 'mix',
  windows: true, gnomes: true, pile: true, garland: true, autostart: true, hideFullscreen: true,
  mouse: true, snowman: true, countdown: true, sounds: true, musicBox: false,
  gamePause: true, batteryPause: false, autoUpdate: true,
  screensOff: [] // keys of the monitors without snow (see screens.js)
};

let settings = null;
let firstRun = false;
let tray = null;
let settingsWin = null;
let tracker = null;
let pausedUntil = 0;
let pauseTimer = null;
let lastWindows = [];
let fullscreenActive = false;
let dockInfo = null;
let runningApps = [];
let lastDockKey = '';
let dockRect = null;      // real Dock bar [x, y, w, h], read via Accessibility
let askedAccess = false;
let dockDenied = false;   // the Dock can't be read (no Accessibility access for this copy of the app)
let locked = false;       // screen locked / Mac asleep: nothing is visible, so do nothing
let gameActive = false;   // a full-screen game is in front
let onBattery = false;
let cursorTimer = null, lastCursor = '', cursorDisplay = null;
let updater = null, updateState = null, notifiedVersion = '';
const overlays = new Map(); // display.id -> BrowserWindow

// ---------- settings ----------
function settingsFile() { return path.join(app.getPath('userData'), 'settings.json'); }

function cleanKeys(v) { return Array.isArray(v) ? v.filter((k) => typeof k === 'string') : []; }

function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch (e) { firstRun = true; }
  const lang = (app.getLocale() || '').toLowerCase().startsWith('en') ? 'en' : 'uk';
  settings = Object.assign({}, DEFAULTS, { lang }, saved);
  settings.screensOff = cleanKeys(settings.screensOff);
}

let saveTimer = null;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
      fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
    } catch (e) { console.error('save failed', e); }
  }, 300);
}

function applyLoginItem() {
  if (TEST || !app.isPackaged) return;
  try { app.setLoginItemSettings({ openAtLogin: !!settings.autostart }); } catch (e) { /* not supported */ }
}

function batteryPaused() { return !!(settings.batteryPause && onBattery); }
function snowActive() { return settings.enabled && !locked && !batteryPaused() && Date.now() >= pausedUntil; }

// The window/Dock helpers run only while snow is on: off, paused, a locked screen
// or no chosen monitor connected costs nothing.
function syncTrackers() {
  if (TEST || !settings) return;
  const need = snowActive() && overlays.size > 0;
  if (need && !tracker) {
    tracker = startTracker(onWindowsUpdate, isMac ? onDockUpdate : null);
  } else if (!need && tracker) {
    tracker.stop(); tracker = null;
    gameActive = false;
  }
  syncCursor();
}

// ---------- mouse ----------
// The overlay lets clicks through, so it can't see the mouse: read the pointer here
// (cheap, no permission needed) and tell the screen it is on. Only while it moves.
function syncCursor() {
  const need = !TEST && settings && settings.mouse && overlays.size > 0 && snowActive() && !(gameActive && settings.gamePause);
  if (need && !cursorTimer) cursorTimer = setInterval(pollCursor, 40);
  else if (!need && cursorTimer) { clearInterval(cursorTimer); cursorTimer = null; sendCursor(null); }
}

function sendCursor(p) {
  let d = null;
  if (p) d = screen.getDisplayNearestPoint(p).id;
  if (cursorDisplay !== null && cursorDisplay !== d) {
    const old = overlays.get(cursorDisplay);
    if (old && !old.isDestroyed()) { old.setIgnoreMouseEvents(true); old.webContents.send('cursor', null); }
  }
  cursorDisplay = d;
  const w = d !== null ? overlays.get(d) : null;
  if (w && !w.isDestroyed()) w.webContents.send('cursor', p);
}

function pollCursor() {
  const p = screen.getCursorScreenPoint();
  const key = p.x + ',' + p.y;
  if (key === lastCursor) return;
  lastCursor = key;
  sendCursor(p);
}

function setLocked(v) {
  if (locked === v) return;
  locked = v;
  broadcast('settings', stateForRenderer());
  syncTrackers();
}

function stateForRenderer() {
  return Object.assign({}, settings, { active: snowActive(), game: gameActive && settings.gamePause, onBattery, version: app.getVersion(), screens: screenList() });
}

function broadcast(channel, payload) {
  for (const w of overlays.values()) if (!w.isDestroyed()) w.webContents.send(channel, payload);
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send(channel, payload);
}

function updateSettings(patch) {
  const before = settings;
  settings = Object.assign({}, settings, patch);
  saveSettings();
  if (before.autostart !== settings.autostart) applyLoginItem();
  if (before.hideFullscreen !== settings.hideFullscreen) refreshOverlayVisibility();
  if (before.screensOff.join('\n') !== settings.screensOff.join('\n')) syncDisplays(false);
  if (!before.autoUpdate && settings.autoUpdate && updater) updater.check();
  broadcast('settings', stateForRenderer());
  buildTrayMenu();
  syncTrackers();
}

// ---------- overlays ----------
function screenList() {
  return describeScreens(screen.getAllDisplays(), screen.getPrimaryDisplay().id, settings.screensOff);
}

function displayInfo(d) {
  const s = screenList().find((x) => x.id === d.id);
  return { id: d.id, bounds: d.bounds, workArea: d.workArea, main: !!(s && s.main) };
}

function createOverlay(display) {
  const b = display.bounds;
  const win = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    transparent: true, frame: false, resizable: false, movable: false, focusable: false,
    skipTaskbar: true, hasShadow: false, alwaysOnTop: true, enableLargerThanScreen: true,
    show: false, backgroundColor: '#00000000', roundedCorners: false,
    type: isWin ? 'toolbar' : undefined,
    acceptFirstMouse: true, // a click on a gnome counts right away
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false, spellcheck: false, enableWebSQL: false }
  });
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(true, 'screen-saver');
  if (isMac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  win.setBounds(b);
  win.loadFile(path.join(__dirname, 'overlay.html'));
  win.webContents.on('did-finish-load', () => {
    if (TEST) win.webContents.insertCSS('body{background:#1B2D5A}');
    win.webContents.send('init', { display: displayInfo(display), settings: stateForRenderer(), dock: dockForRenderer(), platform: process.platform });
    win.webContents.send('windows', lastWindows);
    win.showInactive();
  });
  win.isMain = displayInfo(display).main;
  overlays.set(display.id, win);
}

// Keeps one overlay on every monitor that should have snow.
// moved: the monitors themselves changed (not just the choice in settings).
function syncDisplays(moved) {
  const on = new Set(screenList().filter((s) => s.on).map((s) => s.id));
  const displays = screen.getAllDisplays().filter((d) => on.has(d.id));
  const ids = new Set(displays.map((d) => d.id));
  for (const [id, w] of overlays) {
    if (!ids.has(id)) { if (!w.isDestroyed()) w.destroy(); overlays.delete(id); }
  }
  for (const d of displays) {
    const w = overlays.get(d.id);
    if (!w) createOverlay(d);
    else if (!w.isDestroyed()) {
      const info = displayInfo(d);
      if (!moved && w.isMain === info.main) continue; // nothing new: keep its drifts as they are
      w.isMain = info.main;
      w.setBounds(d.bounds);
      w.webContents.send('display', info);
    }
  }
}

function onDisplaysChanged() {
  syncDisplays(true);
  broadcast('settings', stateForRenderer());
  buildTrayMenu();
  syncTrackers();
}

function refreshOverlayVisibility() {
  for (const w of overlays.values()) {
    if (w.isDestroyed()) continue;
    // Snow hides itself over full-screen apps (see overlay.js); the garland stays.
    if (!w.isVisible()) w.showInactive();
  }
}

function dockForRenderer() {
  if (!dockInfo && !dockRect) return null;
  if (!dockInfo) return { orientation: 'bottom', autohide: false, slots: 0, rect: dockRect };
  return { orientation: dockInfo.orientation, autohide: dockInfo.autohide, slots: dockSlots(dockInfo, runningApps), rect: dockRect };
}

function pushDock() {
  const d = dockForRenderer();
  const key = JSON.stringify(d);
  if (key === lastDockKey) return;
  lastDockKey = key;
  for (const w of overlays.values()) if (!w.isDestroyed()) w.webContents.send('dock', d);
}

function setDockDenied(v) {
  if (dockDenied === v) return;
  dockDenied = v;
  buildTrayMenu();
}

function openAccessibilitySettings() {
  try { systemPreferences.isTrustedAccessibilityClient(true); } catch (e) { /* not supported */ }
  shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
}

function onDockUpdate({ rect, error }) {
  if (rect) { dockRect = rect; setDockDenied(false); pushDock(); return; }
  if (dockRect) { dockRect = null; pushDock(); }
  setDockDenied(true);
  // Reading the Dock needs Accessibility access: ask macOS once, then fall back to the estimate.
  if (!askedAccess && isMac && !settings.askedAccessibility) {
    askedAccess = true;
    try {
      if (!systemPreferences.isTrustedAccessibilityClient(false)) {
        systemPreferences.isTrustedAccessibilityClient(true);
        settings.askedAccessibility = true;
        saveSettings();
      }
    } catch (e) { /* not supported */ }
  }
}

function setGame(v) {
  if (gameActive === v) return;
  gameActive = v;
  broadcast('settings', stateForRenderer());
  syncCursor();
}

function onWindowsUpdate({ windows, fullscreen, apps, game }) {
  setGame(!!game);
  if (apps) { runningApps = apps; pushDock(); }
  lastWindows = windows.map(([id, x, y, w, h]) => {
    let r = { x, y, width: w, height: h };
    if (isWin) r = screen.screenToDipRect(null, r);
    return [String(id), Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
  });
  for (const w of overlays.values()) if (!w.isDestroyed()) w.webContents.send('windows', lastWindows);
  if (fullscreen !== fullscreenActive) {
    fullscreenActive = fullscreen;
    refreshOverlayVisibility();
  }
}

// ---------- settings window ----------
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 1180, height: 790, resizable: false, maximizable: false, fullscreenable: false,
    show: false, backgroundColor: '#0B1530', title: T[settings.lang].appName,
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 16, y: 15 },
    titleBarOverlay: isWin ? { color: '#08102A', symbolColor: '#EAF2FF', height: 44 } : undefined,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), spellcheck: false, enableWebSQL: false }
  });
  settingsWin.setMenuBarVisibility(false);
  settingsWin.loadFile(path.join(__dirname, 'settings.html'));
  settingsWin.once('ready-to-show', () => {
    settingsWin.show();
    if (isMac) app.focus({ steal: true });
  });
  settingsWin.on('closed', () => { settingsWin = null; });
}

// ---------- tray / menu bar ----------
function trayImage() {
  if (isMac) {
    const img = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'trayTemplate.png'));
    img.setTemplateImage(true);
    return img;
  }
  return nativeImage.createFromPath(path.join(__dirname, '..', 'assets', isWin ? 'tray.ico' : 'tray.png'));
}

function pause(ms) {
  pausedUntil = ms ? Date.now() + ms : 0;
  clearTimeout(pauseTimer);
  if (ms) pauseTimer = setTimeout(() => { pausedUntil = 0; broadcast('settings', stateForRenderer()); buildTrayMenu(); syncTrackers(); }, ms);
  broadcast('settings', stateForRenderer());
  buildTrayMenu();
  syncTrackers();
}

function buildTrayMenu() {
  if (!tray) return;
  const t = T[settings.lang];
  const paused = Date.now() < pausedUntil;
  tray.setToolTip(t.appName);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t.appName, enabled: false },
    { type: 'separator' },
    { label: t.trayOn, type: 'checkbox', checked: settings.enabled, click: (i) => updateSettings({ enabled: i.checked }) },
    { label: t.shake, click: () => broadcast('shake') },
    { label: t.fireworks, click: () => broadcast('fireworks') },
    paused ? { label: t.resume, click: () => pause(0) } : { label: t.pause, click: () => pause(60 * 60 * 1000) },
    ...screensMenu(t),
    { label: t.settings, click: openSettings },
    ...(isMac && dockDenied ? [{ type: 'separator' }, { label: t.dockAccess, click: openAccessibilitySettings }] : []),
    ...updateMenu(t),
    { type: 'separator' },
    { label: t.quit, click: () => app.quit() }
  ]));
}

function screensMenu(t) {
  const list = screenList();
  if (!showScreenChoice(list)) return [];
  return [{
    label: t.screens,
    submenu: list.map((s) => ({
      label: screenName(s, t) + (s.primary && list.length > 1 ? ' (' + t.screenMain + ')' : ''), type: 'checkbox', checked: s.on,
      click: (i) => updateSettings({ screensOff: toggleScreen(settings.screensOff, s.key, i.checked) })
    }))
  }];
}

// ---------- updates ----------
function updateMenu(t) {
  const u = updateState;
  if (!u || !u.update) return [];
  if (u.status === 'downloading') return [{ type: 'separator' }, { label: t.updDownloading.replace('%', (u.progress || 0) + '%'), enabled: false }];
  if (u.status === 'installing') return [{ type: 'separator' }, { label: t.updInstalling, enabled: false }];
  return [{ type: 'separator' }, { label: t.updInstall.replace('{v}', u.update.version), click: () => updater.install() }];
}

function onUpdateState(st) {
  updateState = st;
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('update', st);
  buildTrayMenu();
  if (st.status === 'available' && st.update.version !== notifiedVersion && !settingsWin) {
    notifiedVersion = st.update.version;
    try {
      const t = T[settings.lang];
      const n = new Notification({ title: t.appName, body: t.updNotify.replace('{v}', st.update.version), silent: true });
      n.on('click', () => openSettings());
      n.show();
    } catch (e) { /* notifications not available */ }
  }
}

function startUpdater() {
  if (TEST) return;
  updater = createUpdater(onUpdateState);
  const auto = () => { if (settings.autoUpdate) updater.check(); };
  setTimeout(auto, 20000);
  setInterval(auto, 6 * 60 * 60 * 1000);
}

// ---------- IPC ----------
ipcMain.on('hot', (e, v) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w && !w.isDestroyed() && w !== settingsWin) w.setIgnoreMouseEvents(!v);
});
ipcMain.handle('update-state', () => updateState || { status: 'idle', current: app.getVersion() });
ipcMain.on('update-check', () => { if (updater) updater.check(); });
ipcMain.on('update-install', () => { if (updater) updater.install(); });
ipcMain.on('fireworks', () => broadcast('fireworks'));
ipcMain.handle('get-settings', () => stateForRenderer());
ipcMain.on('set-settings', (_e, patch) => {
  const allowed = {};
  for (const k of Object.keys(DEFAULTS)) if (k in patch) allowed[k] = patch[k];
  if ('screensOff' in allowed) allowed.screensOff = cleanKeys(allowed.screensOff);
  updateSettings(allowed);
});
ipcMain.on('reset-settings', () => updateSettings(Object.assign({}, DEFAULTS, { lang: settings.lang })));
ipcMain.on('close-settings', () => { if (settingsWin) settingsWin.close(); });

// ---------- app lifecycle ----------
app.on('second-instance', () => openSettings());
app.on('window-all-closed', (e) => { /* keep running in the tray */ });
app.on('before-quit', () => { if (tracker) tracker.stop(); });

app.whenReady().then(() => {
  if (isMac && app.dock) app.dock.hide();
  loadSettings();
  applyLoginItem();

  const start = () => {
    syncDisplays(true);
    for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, onDisplaysChanged);

    tray = new Tray(trayImage());
    buildTrayMenu();
    if (!isMac) tray.on('click', openSettings);

    if (TEST) runTestMode();
    else syncTrackers();

    for (const ev of ['lock-screen', 'suspend']) powerMonitor.on(ev, () => setLocked(true));
    for (const ev of ['unlock-screen', 'resume']) powerMonitor.on(ev, () => setLocked(false));
    const setBattery = (v) => { if (onBattery === v) return; onBattery = v; broadcast('settings', stateForRenderer()); buildTrayMenu(); syncTrackers(); };
    try { onBattery = powerMonitor.isOnBatteryPower(); } catch (e) { /* unknown */ }
    powerMonitor.on('on-battery', () => setBattery(true));
    powerMonitor.on('on-ac', () => setBattery(false));
    startUpdater();

    if (firstRun && !TEST) openSettings();
    if (firstRun) saveSettings();
  };

  readMacDockInfo((info) => {
    dockInfo = info;
    start();
    if (isMac) setInterval(() => { if (snowActive()) readMacDockInfo((i) => { if (i) { dockInfo = i; pushDock(); } }); }, 60000);
  });
});

// Linux-only self test: fake windows, then save screenshots and quit.
function runTestMode() {
  const fake = [['a', 520, 470, 400, 230], ['b', 100, 230, 520, 320]];
  let t = 0;
  const iv = setInterval(() => {
    t += 1;
    // move window "b" a little to check that its snow follows it
    const b = ['b', 100 + Math.min(t, 40), 230, 520, 320];
    const max = process.env.SNOW_TEST_MAX === '1' && t > 60 ? [['m', 0, 0, 1440, 900]] : (process.env.SNOW_TEST_MAX === '2' && t > 60 ? [['m', 0, 0, 1440, 860]] : []);
    onWindowsUpdate({ windows: [...max, fake[0], b], fullscreen: false });
    if (process.env.SNOW_TEST_DOCK) {
      // a fake Dock bar along the bottom; it "magnifies" (gets wider) for a while
      const sz = screen.getPrimaryDisplay().bounds;
      const grow = t > 80 && t < 150 ? 140 : 0;
      const w = 700 + grow;
      onDockUpdate({ rect: [Math.round((sz.width - w) / 2), sz.height - 70, w, 64] });
    }
  }, 150);
  if (process.env.SNOW_TEST_SETTINGS === '1') openSettings();
  if (process.env.SNOW_TEST_FX === '1') {
    const js = (code) => { for (const w of overlays.values()) w.webContents.executeJavaScript(code).catch((e) => console.error(e)); };
    setTimeout(() => js(`for (const l of __snow.ledges.values()) { for (let i = 0; i < 60; i++) __snow.growSnowman(l, 1); }`), 6000);
    setTimeout(() => broadcast('fireworks'), Number(process.env.SNOW_TEST_MS || 25000) - 4000);
    setTimeout(() => { for (const w of overlays.values()) w.webContents.send('cursor', { x: 700, y: 455 }); }, 9000);
    setTimeout(() => js(`__snow.onClick(700, 462); if (__snow.gnomes[0]) __snow.petGnome(__snow.gnomes[0]); if (__snow.gnomes[1] && __snow.gnomes[2]) __snow.startToss(__snow.gnomes[1], { g: __snow.gnomes[2] }); console.log('hot', !!__snow.hotAt(700,455), !!__snow.hotAt(300,600), __snow.gnomes.map(g=>g.mode).join())`), Number(process.env.SNOW_TEST_MS || 25000) - 1500);
  }
  setTimeout(async () => {
    clearInterval(iv);
    const outDir = process.env.SNOW_TEST_OUT || '/tmp';
    for (const w of overlays.values()) {
      const img = await w.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'overlay.png'), img.toPNG());
    }
    if (settingsWin) {
      const img = await settingsWin.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'settings.png'), img.toPNG());
    }
    app.exit(0);
  }, Number(process.env.SNOW_TEST_MS || 25000));
}
