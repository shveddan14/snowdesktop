// Starts a small helper process that reports where the other apps' windows are.
// macOS: osascript (JXA + CoreGraphics). Windows: PowerShell (user32/dwmapi).
// No native modules, so the app builds the same way everywhere.
const { spawn, execFile } = require('child_process');
const path = require('path');

function scriptPath(name) {
  return path.join(__dirname, 'trackers', name).replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
}

// onDock (macOS only) gets { rect: [x, y, w, h] } or { error: '...' } from the same helper.
function startTracker(onUpdate, onDock) {
  let child = null;
  let stopped = false;
  let buf = '';
  let last = '';
  let recycle = null;

  function handleLine(line) {
    if (!line) return;
    if (line.startsWith('{"w"')) {
      if (line === last && line.indexOf('"apps"') < 0) return;
      last = line;
    }
    try {
      const data = JSON.parse(line);
      if (data.w) onUpdate({ windows: data.w, fullscreen: !!data.fs, apps: data.apps || null, game: !!data.g });
      else if (onDock && Array.isArray(data.r) && data.r.length === 4) onDock({ rect: data.r });
      else if (onDock && data.e) onDock({ error: String(data.e) });
    } catch (e) { /* ignore partial lines */ }
  }

  function spawnIt() {
    if (stopped) return;
    if (process.platform === 'darwin') {
      child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', scriptPath('mac-windows.js'), String(process.pid)]);
    } else if (process.platform === 'win32') {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-File', scriptPath('win-windows.ps1'), '-ParentPid', String(process.pid)], { windowsHide: true });
    } else {
      return; // Linux: no window tracking, snow still falls on the bottom of the screen.
    }
    buf = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        handleLine(line);
      }
    });
    child.stderr.on('data', (d) => console.error('[tracker]', String(d).trim()));
    child.on('exit', () => {
      child = null;
      if (!stopped) setTimeout(spawnIt, 1500);
    });
  }

  spawnIt();
  // The JXA bridge leaks a little memory per poll, so recycle the helper now and then.
  if (process.platform === 'darwin') {
    recycle = setInterval(() => { if (child) child.kill(); }, 10 * 60 * 1000);
  }

  return {
    stop() {
      stopped = true;
      if (recycle) clearInterval(recycle);
      if (child) child.kill();
    }
  };
}

// What the macOS Dock holds, so snow can sit on it with the right width.
function topSection(xml, key) {
  const i = xml.indexOf('\t<key>' + key + '</key>');
  if (i < 0) return '';
  const rest = xml.slice(i + key.length + 12);
  const j = rest.search(/\n\t<key>/);
  return j < 0 ? rest : rest.slice(0, j);
}

function readMacDockInfo(cb) {
  if (process.platform !== 'darwin') return cb(null);
  execFile('/usr/bin/defaults', ['export', 'com.apple.dock', '-'], { timeout: 4000 }, (err, out) => {
    if (err || !out) return cb(null);
    const ids = (sec) => [...sec.matchAll(/<key>bundle-identifier<\/key>\s*<string>([^<]+)<\/string>/g)].map((m) => m[1]);
    const orientation = (topSection(out, 'orientation').match(/<string>(\w+)<\/string>/) || [])[1] || 'bottom';
    cb({
      pinned: ids(topSection(out, 'persistent-apps')),
      recents: ids(topSection(out, 'recent-apps')),
      others: (topSection(out, 'persistent-others').match(/<key>tile-data<\/key>/g) || []).length,
      showRecents: !/<false\/>/.test(topSection(out, 'show-recents').slice(0, 40)),
      orientation,
      autohide: /<true\/>/.test(topSection(out, 'autohide').slice(0, 40))
    });
  });
}

// Number of icon slots in the Dock (separators count as part of a slot).
function dockSlots(info, running) {
  if (!info) return 0;
  const finder = 'com.apple.finder';
  const set = new Set(info.pinned.filter((id) => id !== finder));
  let extra = 0;
  for (const id of running || []) if (id !== finder && !set.has(id)) { set.add(id); extra++; }
  if (info.showRecents) for (const id of info.recents) if (!set.has(id)) { set.add(id); extra++; }
  const separators = 1 + (extra > 0 ? 1 : 0);
  return 1 + set.size + info.others + 1 + separators * 0.4;
}

module.exports = { startTracker, readMacDockInfo, dockSlots };
