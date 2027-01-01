// Self-update from GitHub releases, no signing certificate needed.
// 1. check: ask GitHub for the latest release; if it is newer than this app, offer it.
// 2. install (only when the user clicks): download the .zip for this Mac / Windows,
//    unpack it next to the running app, and let a tiny script swap the app and start it again.
const { app, net, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const REPO = 'shveddan14/snowdesktop';
const UA = 'DesktopSnow-updater';

function parseVer(v) { return String(v || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0); }
function newer(a, b) {
  const x = parseVer(a), y = parseVer(b);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
}

function assetName(platform, arch) {
  if (platform === 'darwin') return arch === 'arm64' ? 'DesktopSnow-mac-AppleSilicon.zip' : 'DesktopSnow-mac-Intel.zip';
  if (platform === 'win32') return 'DesktopSnow-windows.zip';
  return null;
}

// Picks what to offer from a GitHub "latest release" answer.
function pickUpdate(release, current, platform, arch) {
  if (!release || release.draft || release.prerelease) return null;
  const version = String(release.tag_name || '').replace(/^v/i, '');
  if (!version || !newer(version, current)) return null;
  const name = assetName(platform, arch);
  const asset = (release.assets || []).find((a) => a.name === name);
  if (!asset) return null;
  return { version, url: asset.browser_download_url, size: asset.size || 0, name, page: release.html_url };
}

function createUpdater(onState) {
  let state = { status: 'idle', current: app.getVersion() }; // idle | checking | latest | available | downloading | installing | error
  const set = (patch) => { state = Object.assign({}, state, patch); onState(state); };

  async function check() {
    if (['checking', 'downloading', 'installing'].includes(state.status)) return state;
    set({ status: 'checking', error: null });
    try {
      const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' }
      });
      if (!res.ok) throw new Error('GitHub ' + res.status);
      const upd = pickUpdate(await res.json(), app.getVersion(), process.platform, process.arch);
      if (upd) set({ status: 'available', update: upd, checkedAt: Date.now() });
      else set({ status: 'latest', update: null, checkedAt: Date.now() });
    } catch (e) {
      set({ status: 'error', error: String(e.message || e) });
    }
    return state;
  }

  async function download(upd, file) {
    const res = await net.fetch(upd.url, { headers: { 'User-Agent': UA } });
    if (!res.ok || !res.body) throw new Error('download ' + res.status);
    const total = Number(res.headers.get('content-length')) || upd.size || 0;
    let got = 0, lastPct = -1;
    const counter = new (require('stream').Transform)({
      transform(chunk, _enc, cb) {
        got += chunk.length;
        const pct = total ? Math.floor((got / total) * 100) : 0;
        if (pct !== lastPct) { lastPct = pct; set({ progress: pct }); }
        cb(null, chunk);
      }
    });
    await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(file));
  }

  function run(cmd, args) {
    return new Promise((resolve, reject) => execFile(cmd, args, { timeout: 180000, windowsHide: true }, (err) => (err ? reject(err) : resolve())));
  }

  async function install() {
    const upd = state.update;
    if (!upd || state.status === 'downloading' || state.status === 'installing') return;
    if (!app.isPackaged) { shell.openExternal(upd.page || `https://github.com/${REPO}/releases/latest`); return; }
    const dir = path.join(app.getPath('temp'), 'DesktopSnow-update-' + upd.version);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      set({ status: 'downloading', progress: 0 });
      const zip = path.join(dir, upd.name);
      await download(upd, zip);
      set({ status: 'installing' });
      if (process.platform === 'darwin') await installMac(zip, dir);
      else if (process.platform === 'win32') await installWin(zip, dir);
    } catch (e) {
      set({ status: 'error', error: String(e.message || e) });
      // Could not update in place: show the release page so the user can download it by hand.
      shell.openExternal(upd.page || `https://github.com/${REPO}/releases/latest`);
    }
  }

  async function installMac(zip, dir) {
    const out = path.join(dir, 'new');
    await run('/usr/bin/ditto', ['-x', '-k', zip, out]);
    const fresh = path.join(out, 'Desktop Snow.app');
    if (!fs.existsSync(fresh)) throw new Error('no app in zip');
    // .../Desktop Snow.app/Contents/MacOS/Desktop Snow -> .../Desktop Snow.app
    let target = path.resolve(process.execPath, '..', '..', '..');
    if (!target.endsWith('.app') || target.includes('/AppTranslocation/')) target = '/Applications/Desktop Snow.app';
    const script = path.join(dir, 'swap.sh');
    fs.writeFileSync(script, [
      '#!/bin/sh',
      `PID=${process.pid}`,
      `NEW=${JSON.stringify(fresh)}`,
      `TARGET=${JSON.stringify(target)}`,
      'while kill -0 "$PID" 2>/dev/null; do sleep 0.3; done',
      'rm -rf "$TARGET.old"',
      'if [ -e "$TARGET" ]; then mv "$TARGET" "$TARGET.old" || { open -R "$NEW"; exit 1; }; fi',
      'if mv "$NEW" "$TARGET"; then rm -rf "$TARGET.old"; else mv "$TARGET.old" "$TARGET"; open -R "$NEW"; exit 1; fi',
      'xattr -cr "$TARGET" 2>/dev/null',
      'open "$TARGET"',
      ''
    ].join('\n'), { mode: 0o755 });
    spawn('/bin/sh', [script], { detached: true, stdio: 'ignore' }).unref();
    app.quit();
  }

  async function installWin(zip, dir) {
    const out = path.join(dir, 'new');
    const target = path.dirname(process.execPath);
    const exe = path.basename(process.execPath);
    const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
    const script = path.join(dir, 'swap.ps1');
    fs.writeFileSync(script, [
      `$ErrorActionPreference = 'Stop'`,
      `try { Wait-Process -Id ${process.pid} -Timeout 30 } catch { }`,
      `Expand-Archive -LiteralPath ${q(zip)} -DestinationPath ${q(out)} -Force`,
      `$src = Join-Path ${q(out)} 'Desktop Snow'`,
      `if (-not (Test-Path $src)) { $src = ${q(out)} }`,
      `try {`,
      `  Copy-Item -Path (Join-Path $src '*') -Destination ${q(target)} -Recurse -Force`,
      `  Start-Process -FilePath (Join-Path ${q(target)} ${q(exe)})`,
      `} catch {`,
      `  Start-Process -FilePath (Join-Path $src ${q(exe)})`,
      `}`,
      ''
    ].join('\r\n'));
    spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script],
      { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    app.quit();
  }

  return { check, install, state: () => state };
}

module.exports = { createUpdater, pickUpdate, newer };
