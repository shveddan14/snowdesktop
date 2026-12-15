/* Snow overlay: one transparent, click-through window per display.
 * - flakes fall and pile up on window title bars ("ledges") and on the taskbar / Dock
 * - ledge snow moves with its window; dragging a window fast shakes the snow off
 * - pixel gnomes with shovels walk along the ledges and dig
 * - a twinkling garland hangs across the top of the screen
 */
(function () {
  const COL = 4;                 // width of one snow column, px
  const WIN_MAX = 20;            // max snow height on windows
  const GROUND_MAX = 22;         // max snow height on the Windows taskbar
  const DOCK_MAX = 14;           // max snow height on the Mac Dock
  const GRAVITY = 900;
  // Power saving: snow falls slowly, so 30 frames a second look as smooth as 60/120,
  // and drawing at 1x (scaled up by the compositor) needs 4x fewer pixels on Retina screens.
  const FPS = 30;
  const FPS_GARLAND = 8;         // only the garland is visible (over full-screen apps)
  const RENDER_SCALE = 1;

  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');

  let W = 0, H = 0, dpr = 1;
  let display = null, settings = null, dock = null, platform = '';
  let ledges = new Map();
  let flakes = [], chunks = [], gnomes = [], drifts = [];
  let pendingWindows = null;
  let dockTarget = null;      // where the Dock pile is heading (real Dock bar)
  let running = false, lastT = 0, time = 0, loopTimer = null;
  let covered = false; // the front window fills this screen (maximized or full screen)
  let gnomeSprites = null, flakeSprites = null, bulbSprites = null;

  const rand = (a, b) => a + Math.random() * (b - a);
  function hash(str, k) {
    let h = 2166136261 ^ k;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ((h >>> 0) % 10000) / 10000;
  }

  // ---------- sprites ----------
  function makeFlakeSprites() {
    const dot = document.createElement('canvas');
    dot.width = dot.height = 16;
    let g = dot.getContext('2d');
    const grad = g.createRadialGradient(8, 8, 0, 8, 8, 8);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.95)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 16, 16);

    const star = document.createElement('canvas');
    star.width = star.height = 32;
    g = star.getContext('2d');
    g.translate(16, 16);
    g.strokeStyle = '#FFFFFF';
    g.lineCap = 'round';
    g.lineWidth = 2.6;
    for (let i = 0; i < 6; i++) {
      g.rotate(Math.PI / 3);
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -13); g.stroke();
      g.beginPath(); g.moveTo(0, -8); g.lineTo(-4, -11); g.moveTo(0, -8); g.lineTo(4, -11); g.stroke();
    }
    return { dot, star };
  }

  function makeBulbSprites() {
    return ['#F4C35A', '#E2574C', '#3FA472', '#6FB7FF'].map((color) => {
      const c = document.createElement('canvas');
      c.width = 40; c.height = 48;
      const g = c.getContext('2d');
      const glow = g.createRadialGradient(20, 28, 2, 20, 28, 20);
      glow.addColorStop(0, color + 'AA');
      glow.addColorStop(1, color + '00');
      g.fillStyle = glow;
      g.fillRect(0, 0, 40, 48);
      g.fillStyle = '#3A4256';
      g.fillRect(16, 10, 8, 6);
      g.fillStyle = color;
      g.beginPath();
      g.ellipse(20, 26, 6.5, 10, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.beginPath();
      g.ellipse(17.5, 22, 1.8, 4, 0, 0, Math.PI * 2);
      g.fill();
      return c;
    });
  }

  // ---------- geometry ----------
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, RENDER_SCALE);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
  }

  function newLedge(id, kind, x, y, w, max) {
    const n = Math.max(1, Math.ceil(w / COL));
    const l = { id, kind, x, y, w, max, cols: new Float32Array(n), vis: new Uint8Array(n).fill(1), icicles: [] };
    if (kind === 'win') makeIcicles(l);
    return l;
  }

  function makeIcicles(l) {
    l.icicles = [];
    const n = l.cols.length;
    for (let c = 3; c < n - 3; c++) {
      if (hash(l.id, c) < 0.07) l.icicles.push({ c, len: 4 + hash(l.id, c + 999) * 9 });
    }
  }

  function resampleLedge(l, w) {
    const n = Math.max(1, Math.ceil(w / COL));
    if (n === l.cols.length) { l.w = w; return; }
    const old = l.cols;
    const cols = new Float32Array(n);
    for (let c = 0; c < n; c++) cols[c] = old[Math.min(old.length - 1, Math.floor(c * old.length / n))];
    l.cols = cols;
    l.vis = new Uint8Array(n).fill(1);
    l.w = w;
    makeIcicles(l);
  }

  function buildGround() {
    const old = new Map();
    for (const [id, l] of [...ledges]) if (id.startsWith('ground')) { old.set(id, l); ledges.delete(id); }
    // keep the snow that already lies on the taskbar / Dock
    const restore = () => {
      for (const [id, l] of ledges) {
        const o = old.get(id);
        if (!o || l.kind !== 'ground') continue;
        for (let c = 0; c < l.cols.length; c++) l.cols[c] = Math.min(l.max, o.cols[Math.min(o.cols.length - 1, Math.floor(c * o.cols.length / l.cols.length))]);
      }
    };
    if (!display) return;
    const wa = display.workArea;
    const workBottom = Math.min(H, wa.y + wa.height - window.screenY);
    const max = settings && settings.pile ? GROUND_MAX : 0;
    const dockAtBottom = platform === 'darwin' && dock && dock.orientation === 'bottom' && !dock.autohide && H - workBottom > 20;
    const real = dockRectHere();
    dockTarget = real;
    if (real) {
      // The real Dock bar: the snow lies exactly on its top edge, as wide as the bar.
      ledges.set('ground-dock', newLedge('ground-dock', 'ground', real.x, real.y, real.w, max ? DOCK_MAX : 0));
    } else if (dockAtBottom) {
      // The Dock floats a few points below the work area; icons sit about 0.79 Dock-heights apart.
      const dockH = H - workBottom;
      const dw = Math.min(W - 10, Math.max(160, dock.slots * dockH * 0.79 + 16));
      const x0 = Math.round((W - dw) / 2);
      const top = workBottom + 4;
      ledges.set('ground-dock', newLedge('ground-dock', 'ground', x0, top, Math.round(dw), max ? DOCK_MAX : 0));
    } else {
      ledges.set('ground', newLedge('ground', 'ground', 0, workBottom, W, max));
    }
    restore();
  }

  // Where the real Dock bar is on this screen (overlay coordinates), or null.
  function dockRectHere() {
    if (!dock || !dock.rect) return null;
    const [x, y, w, h] = dock.rect;
    const lx = x - window.screenX, ly = y - window.screenY;
    if (w < 60 || w < h) return null;                    // only a Dock along the bottom
    if (lx + w <= 0 || lx >= W) return null;             // on another display
    if (ly + h < H - 300 || ly > H + 300) return null;
    return { x: lx, y: ly, w };
  }

  // The Dock grows when icons are magnified and slides when it hides: the snow follows,
  // stretching with the bar and carrying the gnomes along.
  function followDock(dt) {
    const l = ledges.get('ground-dock');
    if (!l || !dockTarget) return;
    const k = Math.min(1, dt * 22);
    const step = (a, b) => (Math.abs(b - a) < 0.5 ? b : a + (b - a) * k);
    const nx = step(l.x, dockTarget.x), ny = step(l.y, dockTarget.y), nw = step(l.w, dockTarget.w);
    if (nw !== l.w) {
      const f = nw / l.w;
      for (const g of gnomesOn(l.id)) g.relX *= f;
      for (const d of drifts) if (d.l === l.id) d.rel *= f;
      resampleLedge(l, nw);
    }
    l.x = nx; l.y = ny;
  }

  function dropLedgeSnow(l, keep) {
    for (let c = 0; c < l.cols.length; c += 2) {
      const h = l.cols[c];
      if (h > 1.5 && l.vis[c] && chunks.length < 600) {
        chunks.push({ x: l.x + c * COL, y: l.y - h / 2, vx: rand(-20, 20), vy: rand(-40, 20), r: Math.min(4, 1 + h / 6), ball: false });
      }
      l.cols[c] *= keep;
      if (c + 1 < l.cols.length) l.cols[c + 1] *= keep;
    }
  }

  function gnomesOn(id) { return gnomes.filter((g) => g.ledge === id); }

  function knockGnomes(id) {
    for (const g of gnomesOn(id)) { g.ledge = null; g.mode = 'fall'; g.vy = -120; }
  }

  function applyWindows(list) {
    if (!display) { pendingWindows = list; return; }
    // Use where the window really is: macOS may nudge it below the menu bar.
    const bx = window.screenX, by = window.screenY;
    const seen = new Set();
    const rects = list.map(([id, x, y, w, h]) => ({ id: 'w' + id, x: x - bx, y: y - by, w, h }));
    const wa = display.workArea;
    const topLimit = Math.max(0, wa.y - by);
    const front = rects.find((r) => r.x < W && r.x + r.w > 0 && r.y < H && r.y + r.h > 0);
    const fills = (r) => r && r.x <= wa.x - bx + 8 && r.y <= wa.y - by + 8 &&
      r.x + r.w >= wa.x - bx + wa.width - 8 && r.y + r.h >= wa.y - by + wa.height - 8;
    // Only a true full-screen app (covering the whole display, menu bar and Dock too) hides the snow.
    // A maximized window still gets falling snow and snow on the Dock / taskbar, just no pile on itself.
    const nowCovered = !!front && front.x <= 4 && front.y <= 4 && front.x + front.w >= W - 4 && front.y + front.h >= H - 4;
    if (nowCovered !== covered) { covered = nowCovered; updateRunning(); }
    rects.forEach((r, i) => {
      // No snow on windows that fill the screen or touch the menu bar / top edge.
      if (r.x + r.w < 0 || r.x > W || r.y < topLimit + 4 || r.y > H || fills(r)) return;
      seen.add(r.id);
      let l = ledges.get(r.id);
      if (!l) {
        l = newLedge(r.id, 'win', r.x, r.y, r.w, WIN_MAX);
        ledges.set(r.id, l);
      } else {
        const moved = Math.abs(r.x - l.x) + Math.abs(r.y - l.y);
        if (moved > 45) { dropLedgeSnow(l, 0.35); knockGnomes(l.id); }
        l.x = r.x; l.y = r.y;
        if (r.w !== l.w) resampleLedge(l, r.w);
      }
      // Hide the columns that windows in front of this one cover.
      l.vis.fill(1);
      for (let j = 0; j < i; j++) {
        const f = rects[j];
        if (!(f.y <= l.y - 1 && l.y - 1 < f.y + f.h)) continue;
        const c0 = Math.max(0, Math.floor((f.x - l.x) / COL));
        const c1 = Math.min(l.cols.length - 1, Math.ceil((f.x + f.w - l.x) / COL));
        for (let c = c0; c <= c1; c++) l.vis[c] = 0;
      }
    });
    for (const [id, l] of ledges) {
      if (l.kind !== 'win' || seen.has(id)) continue;
      dropLedgeSnow(l, 0);
      knockGnomes(id);
      ledges.delete(id);
    }
  }

  function shake() {
    for (const l of ledges.values()) if (l.kind === 'win') { dropLedgeSnow(l, 0); knockGnomes(l.id); }
  }

  // ---------- flakes ----------
  function targetFlakes() {
    return Math.round(settings.amount * 2.2 * (W * H) / (1920 * 1080));
  }

  function newFlake(anywhere) {
    const star = settings.shape === 'star' || (settings.shape === 'mix' && Math.random() < 0.4);
    return {
      x: rand(-40, W + 40), y: anywhere ? rand(-20, H) : rand(-60, -10),
      vy: rand(30, 70), r: rand(1.2, 3.2), star, ph: rand(0, 6.28), sway: rand(0.6, 1.6), a: rand(0.6, 1)
    };
  }

  function syncFlakeCount() {
    const n = targetFlakes();
    while (flakes.length < n) flakes.push(newFlake(true));
    if (flakes.length > n) flakes.length = n;
  }

  function ledgeActive(l) {
    if (l.kind === 'win') return settings.windows;
    return true;
  }

  function surfaceAt(x, yFrom, yTo, forGnome) {
    let best = null, bestY = Infinity;
    for (const l of ledges.values()) {
      if (!forGnome && !ledgeActive(l)) continue;
      if (x < l.x || x >= l.x + l.w) continue;
      const c = Math.floor((x - l.x) / COL);
      if (!l.vis[c]) continue;
      const s = l.y - l.cols[c];
      if (s >= yFrom - 1 && s <= yTo && s < bestY) { best = l; bestY = s; }
    }
    return best ? { l: best, y: bestY } : null;
  }

  function deposit(l, x, amount) {
    if (l.max <= 0) return;
    const c = Math.floor((x - l.x) / COL);
    const add = (i, a) => {
      if (i < 0 || i >= l.cols.length || !l.vis[i]) return;
      l.cols[i] = Math.min(l.max, l.cols[i] + a);
    };
    add(c, amount); add(c - 1, amount * 0.5); add(c + 1, amount * 0.5); add(c - 2, amount * 0.25); add(c + 2, amount * 0.25);
  }

  function settle(l) {
    const cols = l.cols, n = cols.length;
    for (let c = 0; c < n - 1; c++) {
      const d = cols[c] - cols[c + 1];
      if (d > 1.5) { const m = (d - 1.5) * 0.25; cols[c] -= m; cols[c + 1] += m; }
      else if (d < -1.5) { const m = (-d - 1.5) * 0.25; cols[c] += m; cols[c + 1] -= m; }
    }
    if (n > 2 && l.kind === 'win') {
      cols[0] = Math.min(cols[0], cols[1] * 0.6);
      cols[n - 1] = Math.min(cols[n - 1], cols[n - 2] * 0.6);
    }
    if (l.id === 'ground-dock' && n > 12) {
      // round the cap off where the Dock's corners curve down
      for (let i = 0; i < 5; i++) {
        const cap = l.max * (i + 1) / 6;
        if (cols[i] > cap) cols[i] = cap;
        if (cols[n - 1 - i] > cap) cols[n - 1 - i] = cap;
      }
    }
  }

  function updateFlakes(dt) {
    const speed = 0.5 + settings.speed * 0.25;
    const size = 0.6 + settings.size * 0.25;
    const wind = settings.wind * 18;
    for (const f of flakes) {
      const py = f.y;
      f.x += (wind + Math.sin(time * f.sway + f.ph) * 12) * dt;
      f.y += f.vy * speed * dt;
      if (f.x < -50) f.x = W + 40; else if (f.x > W + 50) f.x = -40;
      const hit = surfaceAt(f.x, py, f.y, false);
      if (hit) {
        deposit(hit.l, f.x, f.r * size * 5);
        Object.assign(f, newFlake(false));
      } else if (f.y > H + 10) {
        Object.assign(f, newFlake(false));
      }
    }
  }

  function updateChunks(dt) {
    for (let i = chunks.length - 1; i >= 0; i--) {
      const p = chunks[i];
      const py = p.y;
      p.vy += GRAVITY * 0.7 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const hit = p.vy > 0 ? surfaceAt(p.x, py, p.y, false) : null;
      if (hit) { deposit(hit.l, p.x, p.r * 1.6); chunks.splice(i, 1); }
      else if (p.y > H + 20 || p.x < -40 || p.x > W + 40) chunks.splice(i, 1);
    }
  }

  // ---------- gnomes ----------
  function gnomeCount() {
    if (!settings.gnomes) return 0;
    return display && display.primary ? 3 : 1;
  }

  function newGnome(i) {
    return { v: i % 4, x: rand(120, Math.max(130, W - 120)), y: rand(-160, -60), vy: 0, dir: Math.random() < 0.5 ? -1 : 1,
      mode: 'fall', ledge: null, relX: 0, timer: rand(3, 8), anim: 0, digT: 0 };
  }

  function syncGnomes() {
    const n = gnomeCount();
    while (gnomes.length < n) gnomes.push(newGnome(gnomes.length));
    if (gnomes.length > n) gnomes.length = n;
  }

  function updateGnomes(dt) {
    for (const g of gnomes) {
      g.anim += dt;
      if (g.mode === 'fall') {
        g.vy += GRAVITY * dt;
        const ny = g.y + g.vy * dt;
        const hit = g.vy > 0 ? surfaceAt(g.x, g.y, ny, true) : null;
        if (hit && hit.l.w >= 60) {
          g.ledge = hit.l.id; g.relX = g.x - hit.l.x; g.y = hit.y; g.vy = 0; g.mode = 'walk'; g.timer = rand(3, 8);
        } else {
          g.y = ny;
          if (g.y > H + 80) Object.assign(g, newGnome(g.v), { v: g.v });
        }
        continue;
      }
      const l = ledges.get(g.ledge);
      if (!l) { g.mode = 'fall'; g.ledge = null; g.vy = 0; continue; }
      const n = l.cols.length;
      g.timer -= dt;
      if (g.mode === 'walk') {
        g.relX += g.dir * 26 * dt;
        const ahead = Math.floor((g.relX + g.dir * 12) / COL);
        if (g.relX < 12 || g.relX > l.w - 12 || ahead < 0 || ahead >= n || !l.vis[ahead]) {
          g.dir *= -1;
          g.relX = Math.max(12, Math.min(l.w - 12, g.relX));
        }
        if (g.timer <= 0) {
          const c = Math.floor(g.relX / COL);
          const front = Math.max(0, Math.min(n - 1, c + g.dir * 3));
          if (l.cols[front] > 3) { g.mode = 'dig'; g.timer = rand(2, 3.5); g.digT = 0; }
          else { g.mode = 'idle'; g.timer = rand(1, 2.5); }
        }
      } else {
        if (g.mode === 'dig') {
          g.digT += dt;
          if (g.digT > 0.6) {
            g.digT = 0;
            const c = Math.floor(g.relX / COL);
            let took = 0;
            for (let k = 2; k <= 5; k++) {
              const i = c + g.dir * k;
              if (i >= 0 && i < n) { const t = Math.min(l.cols[i], 3); l.cols[i] -= t; took += t; }
            }
            if (took > 0.5) {
              chunks.push({ x: l.x + g.relX + g.dir * 14, y: l.y - 22, vx: g.dir * rand(70, 140), vy: rand(-260, -180), r: 3.5, ball: true });
            }
          }
        }
        if (g.timer <= 0) { g.mode = 'walk'; g.timer = rand(4, 9); if (Math.random() < 0.4) g.dir *= -1; }
      }
      g.x = l.x + g.relX;
      const c = Math.max(0, Math.min(n - 1, Math.floor(g.relX / COL)));
      g.y = l.y - l.cols[c];
    }
  }

  // ---------- drawing ----------
  function drawGarland() {
    const top = display ? Math.max(0, display.workArea.y - window.screenY) : 0;
    const span = 180, sag = 20;
    ctx.strokeStyle = 'rgba(20,28,45,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x0 = -span / 2; x0 < W + span; x0 += span) {
      ctx.moveTo(x0, top + 2);
      ctx.quadraticCurveTo(x0 + span / 2, top + 2 + sag * 2, x0 + span, top + 2);
    }
    ctx.stroke();
    let i = 0;
    for (let x0 = -span / 2; x0 < W + span; x0 += span) {
      for (let k = 1; k <= 3; k++) {
        const t = k / 4;
        const x = x0 + span * t;
        const y = top + 2 + 2 * (1 - t) * t * sag * 2;
        const a = 0.55 + 0.45 * Math.sin(time * 2.2 + i * 1.7);
        ctx.globalAlpha = a;
        ctx.drawImage(bulbSprites[i % 4], x - 20, y - 12);
        i++;
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawLedge(l) {
    if (!ledgeActive(l) || l.max <= 0) return;
    const cols = l.cols, vis = l.vis, n = cols.length;
    let c = 0;
    while (c < n) {
      while (c < n && (!vis[c] || cols[c] < 0.4)) c++;
      if (c >= n) break;
      const start = c;
      while (c < n && vis[c] && cols[c] >= 0.4) c++;
      const end = c; // exclusive
      const base = l.y + (l.kind === 'win' ? 2 : 1);
      const x0 = l.x + start * COL, x1 = l.x + end * COL;
      ctx.beginPath();
      ctx.moveTo(x0 - 1, base);
      ctx.lineTo(x0 - 1, l.y - cols[start] * 0.7);
      for (let k = start; k < end; k++) {
        const xm = l.x + k * COL + COL / 2;
        const hk = cols[k] + ripple(l, k), hn = k + 1 < end ? cols[k + 1] + ripple(l, k + 1) : cols[k] * 0.7;
        ctx.quadraticCurveTo(xm, l.y - hk, xm + COL / 2, l.y - (hk + hn) / 2);
      }
      ctx.lineTo(x1 + 1, base);
      ctx.closePath();
      ctx.fillStyle = '#F7FAFF';
      ctx.fill();
      ctx.fillStyle = 'rgba(190,208,235,0.75)';
      for (let k = start; k < end; k++) {
        const h = Math.min(cols[k], 4);
        if (h > 1) ctx.fillRect(l.x + k * COL, base - h, COL, h);
      }
    }
    if (l.kind === 'win') {
      ctx.fillStyle = 'rgba(232,241,252,0.95)';
      for (const ic of l.icicles) {
        if (ic.c >= n || !vis[ic.c] || cols[ic.c] < 6) continue;
        const len = ic.len * Math.min(1, (cols[ic.c] - 6) / 10);
        if (len < 1) continue;
        const x = l.x + ic.c * COL + COL / 2;
        ctx.beginPath();
        ctx.moveTo(x - 2.5, l.y + 1);
        ctx.lineTo(x + 2.5, l.y + 1);
        ctx.lineTo(x, l.y + 1 + len);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // ---------- wind-blown snow moving along the piles ----------
  function windDir() {
    if (settings.wind) return settings.wind;
    return Math.sin(time * 0.15) >= 0 ? 0.8 : -0.8; // a gentle breeze that turns now and then
  }

  // Small dunes that travel along the pile with the wind.
  function ripple(l, k) {
    const h = l.cols[k];
    if (h < 3) return 0;
    const w = windDir();
    const x = l.x + k * COL - time * (6 + Math.abs(w) * 3) * Math.sign(w);
    return (Math.sin(x / 17) * 0.6 + Math.sin(x / 7.3) * 0.4) * Math.min(1.8, h * 0.12);
  }

  function updateDrifts(dt) {
    const w = windDir(), dir = Math.sign(w), strength = 0.5 + Math.abs(w) / 5;
    for (const l of ledges.values()) {
      if (!ledgeActive(l) || l.max <= 0 || drifts.length > 300) continue;
      const rate = (l.w / 220) * strength * (l.kind === 'ground' ? 1.6 : 0.6);
      if (Math.random() < rate * dt) {
        const c = Math.floor(Math.random() * l.cols.length);
        if (l.vis[c] && l.cols[c] > 2.5) {
          drifts.push({ l: l.id, rel: c * COL, vx: dir * rand(25, 45) * strength, life: rand(1.2, 3), age: 0, r: rand(0.8, 1.8), hop: rand(0, 6.28) });
        }
      }
      // a little snow really moves downwind; at the downwind end it blows off
      const f = Math.min(0.4, 0.12 * Math.abs(w) * dt);
      if (f > 0 && l.cols.length > 2) {
        const n = l.cols.length;
        if (dir > 0) { for (let c = n - 1; c > 0; c--) { const m = l.cols[c - 1] * f * 0.15; l.cols[c - 1] -= m; l.cols[c] = Math.min(l.max, l.cols[c] + m); } }
        else { for (let c = 0; c < n - 1; c++) { const m = l.cols[c + 1] * f * 0.15; l.cols[c + 1] -= m; l.cols[c] = Math.min(l.max, l.cols[c] + m); } }
      }
    }
    for (let i = drifts.length - 1; i >= 0; i--) {
      const d = drifts[i];
      const l = ledges.get(d.l);
      d.age += dt;
      d.rel += d.vx * dt;
      if (!l || d.age > d.life) { drifts.splice(i, 1); continue; }
      if (d.rel < 0 || d.rel >= l.w) {
        if (chunks.length < 600) chunks.push({ x: l.x + d.rel, y: l.y - 4, vx: d.vx, vy: rand(-30, 10), r: d.r, ball: false });
        drifts.splice(i, 1);
      }
    }
  }

  function drawDrifts() {
    ctx.fillStyle = '#FFFFFF';
    for (const d of drifts) {
      const l = ledges.get(d.l);
      if (!l) continue;
      const c = Math.max(0, Math.min(l.cols.length - 1, Math.floor(d.rel / COL)));
      if (!l.vis[c]) continue;
      const fade = Math.min(1, d.age * 3, (d.life - d.age) * 2);
      const y = l.y - l.cols[c] - 2 - Math.abs(Math.sin(d.hop + d.age * 7)) * 5;
      ctx.globalAlpha = 0.75 * fade;
      ctx.beginPath();
      ctx.arc(l.x + d.rel, y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawFlakes() {
    const size = 0.6 + settings.size * 0.25;
    for (const f of flakes) {
      ctx.globalAlpha = f.a;
      if (f.star) {
        const s = f.r * size * 4.2;
        ctx.drawImage(flakeSprites.star, f.x - s / 2, f.y - s / 2, s, s);
      } else {
        const s = f.r * size * 2.6;
        ctx.drawImage(flakeSprites.dot, f.x - s / 2, f.y - s / 2, s, s);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawChunks() {
    ctx.fillStyle = '#FFFFFF';
    for (const p of chunks) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawGnomes() {
    for (const g of gnomes) {
      const set = gnomeSprites[g.v];
      let img = set.walkA;
      if (g.mode === 'walk') img = Math.floor(g.anim / 0.2) % 2 ? set.walkB : set.walkA;
      else if (g.mode === 'dig') img = g.digT < 0.3 ? set.dig : set.walkA;
      else if (g.mode === 'fall') img = set.walkB;
      const x = Math.round(g.x), y = Math.round(g.y);
      ctx.save();
      ctx.translate(x, y);
      if (g.dir < 0) ctx.scale(-1, 1);
      ctx.drawImage(img, -24, -45);
      ctx.restore();
    }
  }

  function frame() {
    loopTimer = null;
    if (!running) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - lastT) / 1000 || 1 / FPS);
    lastT = now;
    time += dt;
    const snowHidden = covered && settings.hideFullscreen;
    ctx.clearRect(0, 0, W, H);
    if (!snowHidden) {
      followDock(dt);
      updateFlakes(dt);
      updateChunks(dt);
      for (const l of ledges.values()) settle(l);
      updateDrifts(dt);
      updateGnomes(dt);
      for (const l of ledges.values()) drawLedge(l);
      drawChunks();
      drawDrifts();
      drawGnomes();
      drawFlakes();
    }
    // The garland stays even over full-screen apps.
    if (settings.garland) drawGarland();
    // A timer instead of requestAnimationFrame: the renderer and GPU wake up only
    // when a frame is drawn, not on every refresh of a 60-120 Hz screen.
    const interval = 1000 / (snowHidden ? FPS_GARLAND : FPS);
    const spent = performance.now() - now;
    loopTimer = setTimeout(frame, Math.max(4, interval - spent));
  }

  function start() {
    if (running) return;
    running = true;
    lastT = performance.now();
    loopTimer = setTimeout(frame, 0);
  }

  function stop() {
    running = false;
    if (loopTimer) { clearTimeout(loopTimer); loopTimer = null; }
    ctx.clearRect(0, 0, W, H);
  }

  function applySettings(s) {
    const prev = settings;
    settings = s;
    if (!prev || prev.pile !== s.pile) {
      for (const l of ledges.values()) if (l.kind === 'ground') { l.max = s.pile ? (l.id === 'ground-dock' ? DOCK_MAX : GROUND_MAX) : 0; if (!s.pile) l.cols.fill(0); }
    }
    if (prev && prev.shape !== s.shape) flakes = [];
    syncFlakeCount();
    syncGnomes();
    updateRunning();
  }

  function updateRunning() {
    if (!settings) return;
    const run = settings.active && (settings.garland || !(covered && settings.hideFullscreen));
    if (run) start(); else stop();
  }

  // ---------- wiring ----------
  window.addEventListener('resize', () => { resize(); buildGround(); });

  window.snow.on('init', (data) => {
    display = data.display;
    dock = data.dock;
    platform = data.platform;
    resize();
    gnomeSprites = window.makeGnomeSprites(3);
    flakeSprites = makeFlakeSprites();
    bulbSprites = makeBulbSprites();
    settings = data.settings;
    buildGround();
    applySettings(data.settings);
    if (pendingWindows) { applyWindows(pendingWindows); pendingWindows = null; }
  });
  window.snow.on('display', (d) => { display = d; resize(); buildGround(); syncGnomes(); });
  window.snow.on('settings', (s) => { if (display) applySettings(s); });
  window.snow.on('windows', (list) => applyWindows(list));
  window.snow.on('shake', () => shake());
  window.snow.on('dock', (d) => {
    dock = d;
    if (!display) return;
    // Only the Dock bar moved or stretched: let the pile follow it smoothly instead of rebuilding.
    const real = dockRectHere();
    if (real && dockTarget && ledges.has('ground-dock')) { dockTarget = real; return; }
    buildGround();
  });
})();
