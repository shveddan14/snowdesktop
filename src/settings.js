(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  let s = null;

  if (window.snow.platform === 'darwin') document.body.classList.add('mac');

  function set(patch) {
    Object.assign(s, patch);
    window.snow.setSettings(patch);
    render();
  }

  function render() {
    const t = window.I18N[s.lang];
    document.documentElement.lang = s.lang;
    document.title = t.appName;
    $$('[data-t]').forEach((el) => { el.textContent = t[el.dataset.t]; });
    $$('#langGroup button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === s.lang)));
    $('#langGroup').setAttribute('aria-label', t.lang);
    $('#enabled').setAttribute('aria-checked', String(s.enabled));
    $('#enabledLabel').textContent = s.enabled ? t.on : t.off;
    for (const k of ['amount', 'size', 'speed', 'wind']) {
      const input = $('#' + k);
      if (document.activeElement !== input) input.value = s[k];
      input.setAttribute('aria-label', t[k]);
    }
    $('#amountV').textContent = s.amount;
    $('#sizeV').textContent = s.size;
    $('#speedV').textContent = s.speed;
    $('#windV').textContent = s.wind === 0 ? t.calm : (s.wind < 0 ? t.left + ' ' + (-s.wind) : t.right + ' ' + s.wind);
    $$('#shapes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.shape === s.shape)));
    $$('.toggle[data-key]').forEach((b) => b.setAttribute('aria-checked', String(!!s[b.dataset.key])));
    renderScreens(t);
    renderUpdate();
  }

  // ---------- screens ----------
  let screensShown = '';
  function renderScreens(t) {
    const list = (s.screens || []).map((x) => Object.assign({}, x, { on: !s.screensOff.includes(x.key) }));
    $('#screensCard').hidden = !window.Screens.showScreenChoice(list);
    $('#screensNone').hidden = list.some((x) => x.on);
    const box = $('#screens');
    // Rebuild the rows only when the monitors change, so a click keeps keyboard focus.
    const shown = JSON.stringify([s.lang, list.map((x) => [x.key, x.label, x.width, x.height, x.primary])]);
    if (shown !== screensShown) {
      screensShown = shown;
      box.replaceChildren(...list.map((x) => {
        const b = document.createElement('button');
        b.className = 'toggle'; b.dataset.screen = x.key; b.setAttribute('role', 'switch');
        const text = document.createElement('span'), name = document.createElement('span'), info = document.createElement('span');
        text.className = 'screen-text'; name.className = 'screen-name'; info.className = 'muted';
        name.textContent = window.Screens.screenName(x, t);
        info.textContent = x.width + ' × ' + x.height + (x.primary && list.length > 1 ? ' · ' + t.screenMain : '');
        text.append(name, info);
        const sw = document.createElement('span');
        sw.className = 'sw'; sw.append(document.createElement('span'));
        b.append(text, sw);
        b.addEventListener('click', () => set({ screensOff: window.Screens.toggleScreen(s.screensOff, x.key, s.screensOff.includes(x.key)) }));
        return b;
      }));
    }
    for (const b of box.children) b.setAttribute('aria-checked', String(!s.screensOff.includes(b.dataset.screen)));
  }

  // ---------- updates ----------
  let upd = { status: 'idle' };
  function renderUpdate() {
    if (!s) return;
    const t = window.I18N[s.lang];
    const btn = $('#updBtn');
    $('#verText').textContent = t.version.replace('{v}', s.version || '');
    let text = '', label = t.updCheck, go = false, busy = false;
    if (upd.status === 'checking') { text = t.updChecking; busy = true; }
    else if (upd.status === 'latest') text = t.updLatest;
    else if (upd.status === 'error') text = t.updError;
    else if (upd.status === 'available') { text = t.updAvailable.replace('{v}', upd.update.version); label = t.updInstall.replace('{v}', upd.update.version); go = true; }
    else if (upd.status === 'downloading') { text = t.updDownloading.replace('%', (upd.progress || 0) + '%'); busy = true; label = '…'; }
    else if (upd.status === 'installing') { text = t.updInstalling; busy = true; label = '…'; }
    $('#updText').textContent = text;
    btn.textContent = label;
    btn.disabled = busy;
    btn.classList.toggle('go', go);
  }

  function wire() {
    $$('#langGroup button').forEach((b) => b.addEventListener('click', () => set({ lang: b.dataset.lang })));
    $('#enabled').addEventListener('click', () => set({ enabled: !s.enabled }));
    for (const k of ['amount', 'size', 'speed', 'wind']) {
      $('#' + k).addEventListener('input', (e) => set({ [k]: Number(e.target.value) }));
    }
    $$('#shapes button').forEach((b) => b.addEventListener('click', () => set({ shape: b.dataset.shape })));
    $$('.toggle[data-key]').forEach((b) => b.addEventListener('click', () => set({ [b.dataset.key]: !s[b.dataset.key] })));
    $('#reset').addEventListener('click', () => window.snow.resetSettings());
    $('#fireworks').addEventListener('click', () => window.snow.fireworks());
    $('#updBtn').addEventListener('click', () => {
      if (upd.status === 'available') window.snow.installUpdate(); else window.snow.checkUpdate();
    });
    window.snow.on('update', (u) => { upd = u; renderUpdate(); });
    window.snow.getUpdate().then((u) => { upd = u; renderUpdate(); });
    $('#done').addEventListener('click', () => window.snow.closeSettings());
  }

  // ---------- preview & garland ----------
  const pv = $('#preview'), pg = pv.getContext('2d');
  const gc = $('#garland'), gg = gc.getContext('2d');
  const gnome = window.makeGnomeSprites(2)[0];
  let flakes = [], cap = new Float32Array(56), time = 0, last = performance.now();
  let gx = 20, gdir = 1;

  function fit(c) {
    const r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    c.width = Math.round(r.width * d); c.height = Math.round(r.height * d);
    c.getContext('2d').setTransform(d, 0, 0, d, 0, 0);
    return r;
  }
  let PR = fit(pv), GR = fit(gc);
  window.addEventListener('resize', () => { PR = fit(pv); GR = fit(gc); });

  function drawGarland() {
    gg.clearRect(0, 0, GR.width, GR.height);
    if (!s.garland) return;
    const span = 120, colors = ['#F4C35A', '#E2574C', '#3FA472', '#6FB7FF'];
    gg.strokeStyle = '#2C3E66'; gg.lineWidth = 2; gg.beginPath();
    for (let x = 0; x < GR.width; x += span) { gg.moveTo(x, 2); gg.quadraticCurveTo(x + span / 2, 26, x + span, 2); }
    gg.stroke();
    let i = 0;
    for (let x = 0; x < GR.width; x += span) {
      for (let k = 1; k <= 2; k++) {
        const t = k / 3, bx = x + span * t, by = 2 + 2 * (1 - t) * t * 24;
        const c = colors[i % 4];
        gg.globalAlpha = 0.55 + 0.45 * Math.sin(time * 2.2 + i * 1.7);
        gg.shadowColor = c; gg.shadowBlur = 10; gg.fillStyle = c;
        gg.beginPath(); gg.ellipse(bx, by + 6, 5, 7, 0, 0, Math.PI * 2); gg.fill();
        i++;
      }
    }
    gg.globalAlpha = 1; gg.shadowBlur = 0;
  }

  function drawPreview(dt) {
    const w = PR.width, h = PR.height;
    pg.clearRect(0, 0, w, h);
    // mountains
    pg.fillStyle = '#132245';
    pg.beginPath(); pg.moveTo(0, h); pg.lineTo(0, h * 0.62); pg.lineTo(w * 0.18, h * 0.42); pg.lineTo(w * 0.33, h * 0.58);
    pg.lineTo(w * 0.52, h * 0.34); pg.lineTo(w * 0.72, h * 0.6); pg.lineTo(w * 0.86, h * 0.48); pg.lineTo(w, h * 0.6); pg.lineTo(w, h); pg.fill();
    // mini window
    const wx = 40, wy = h * 0.38, ww = w - 100, wh = 120;
    pg.fillStyle = '#F3F5FA'; pg.fillRect(wx, wy, ww, wh);
    pg.fillStyle = '#E3E7F0'; pg.fillRect(wx, wy, ww, 22);
    pg.fillStyle = '#C9D1E0'; pg.fillRect(wx + 14, wy + 36, ww * 0.6, 8); pg.fillRect(wx + 14, wy + 52, ww * 0.42, 8);
    // taskbar
    pg.fillStyle = '#0A1226'; pg.fillRect(0, h - 24, w, 24);

    const on = s.enabled;
    const speed = 0.5 + s.speed * 0.25, size = 0.6 + s.size * 0.25;
    const n = on ? Math.round(s.amount / 2) : 0;
    while (flakes.length < n) flakes.push({ x: Math.random() * w, y: Math.random() * h, vy: 25 + Math.random() * 35, r: 1 + Math.random() * 2, ph: Math.random() * 6, star: Math.random() < 0.4 });
    flakes.length = n;
    const capStep = ww / cap.length;
    for (const f of flakes) {
      const py = f.y;
      f.y += f.vy * speed * dt;
      f.x += (s.wind * 14 + Math.sin(time + f.ph) * 8) * dt;
      if (f.x < -10) f.x = w + 10; if (f.x > w + 10) f.x = -10;
      const ci = Math.floor((f.x - wx) / capStep);
      if (s.windows && ci >= 0 && ci < cap.length && py < wy - cap[ci] && f.y >= wy - cap[ci]) {
        cap[ci] = Math.min(14, cap[ci] + 2.2); f.y = -5; f.x = Math.random() * w;
      }
      if (f.y > h) { f.y = -5; f.x = Math.random() * w; }
      const star = s.shape === 'star' || (s.shape === 'mix' && f.star);
      pg.fillStyle = '#fff'; pg.strokeStyle = '#fff';
      if (star) {
        const r = f.r * size * 2;
        pg.lineWidth = 1.2; pg.beginPath();
        for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3; pg.moveTo(f.x - Math.cos(a) * r, f.y - Math.sin(a) * r); pg.lineTo(f.x + Math.cos(a) * r, f.y + Math.sin(a) * r); }
        pg.stroke();
      } else {
        pg.beginPath(); pg.arc(f.x, f.y, f.r * size, 0, Math.PI * 2); pg.fill();
      }
    }
    for (let i = 0; i < cap.length - 1; i++) { const d = cap[i] - cap[i + 1]; if (Math.abs(d) > 1) { cap[i] -= d * 0.2; cap[i + 1] += d * 0.2; } }
    if (!s.windows) cap.fill(0);
    if (s.windows && on) {
      pg.fillStyle = '#F7FAFF'; pg.beginPath(); pg.moveTo(wx - 3, wy + 3);
      for (let i = 0; i < cap.length; i++) pg.lineTo(wx + i * capStep + capStep / 2, wy - cap[i]);
      pg.lineTo(wx + ww + 3, wy + 3); pg.closePath(); pg.fill();
    }
    if (s.pile && on) {
      pg.fillStyle = '#F7FAFF'; pg.beginPath(); pg.moveTo(0, h - 22);
      for (let x = 0; x <= w; x += 20) pg.lineTo(x, h - 28 - Math.sin(x * 0.05) * 3);
      pg.lineTo(w, h - 22); pg.closePath(); pg.fill();
    }
    if (s.gnomes) {
      gx += gdir * 18 * dt;
      if (gx < 16 || gx > ww - 16) gdir *= -1;
      const ci = Math.max(0, Math.min(cap.length - 1, Math.floor(gx / capStep)));
      const gy = wy - (s.windows && on ? cap[ci] : 0);
      const img = Math.floor(time / 0.2) % 2 ? gnome.walkB : gnome.walkA;
      pg.save(); pg.imageSmoothingEnabled = false; pg.translate(wx + gx, gy); if (gdir < 0) pg.scale(-1, 1);
      pg.drawImage(img, -16, -30); pg.restore();
    }
  }

  // 30 frames a second is plenty for the preview (power saving on 120 Hz screens).
  function loop(now) {
    requestAnimationFrame(loop);
    if (now - last < 1000 / 31) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now; time += dt;
    if (s) { drawGarland(); drawPreview(dt); }
  }

  window.snow.on('settings', (next) => { s = Object.assign({}, next); render(); });
  window.snow.getSettings().then((cur) => {
    s = Object.assign({}, cur);
    wire();
    render();
    requestAnimationFrame(loop);
  });
})();
