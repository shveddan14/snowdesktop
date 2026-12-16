// New Year countdown (in December) and fireworks at midnight.
(function (root) {
  const COLORS = ['#F4C35A', '#E2574C', '#3FA472', '#6FB7FF', '#FFFFFF', '#FF8AD8'];
  const TXT = {
    uk: { left: 'До Нового року', d: 'дн', happy: 'З Новим роком!' },
    en: { left: 'New Year in', d: 'd', happy: 'Happy New Year!' }
  };
  const pad = (n) => String(n).padStart(2, '0');

  root.makeNewYear = function (ctx, sound) {
    let rockets = [], sparks = [], showUntil = 0, nextRocket = 0, now = 0;
    let pill = null, pillKey = '', lastMidnight = 0, greetUntil = 0;

    function nextNewYear(d) { return new Date(d.getFullYear() + 1, 0, 1, 0, 0, 0); }

    function launch(seconds, greet) {
      showUntil = Math.max(showUntil, now + seconds);
      nextRocket = now;
      if (greet) greetUntil = now + seconds;
    }

    function rocket(W, H) {
      const x = W * (0.15 + Math.random() * 0.7);
      rockets.push({ x, y: H + 10, vx: (Math.random() - 0.5) * 60, vy: -Math.sqrt(2 * 380 * H * (0.45 + Math.random() * 0.35)),
        fuse: 3, color: COLORS[Math.floor(Math.random() * COLORS.length)] });
    }

    function burst(r) {
      const n = 46 + Math.floor(Math.random() * 30);
      const speed = 140 + Math.random() * 120;
      const two = Math.random() < 0.35 ? COLORS[Math.floor(Math.random() * COLORS.length)] : null;
      for (let i = 0; i < n && sparks.length < 1400; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
        const s = speed * (0.6 + Math.random() * 0.4);
        sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1.2 + Math.random() * 0.9, age: 0,
          color: two && i % 2 ? two : r.color });
      }
      if (sound) sound.play('boom');
    }

    // seconds: time step; returns true while something is on screen
    function update(dt, W, H) {
      now += dt;
      const d = new Date();
      // Midnight on New Year's night: a minute and a half of fireworks.
      if (d.getMonth() === 0 && d.getDate() === 1 && d.getHours() === 0 && d.getMinutes() < 2) {
        const key = d.getFullYear();
        if (lastMidnight !== key) { lastMidnight = key; launch(90, true); if (sound) sound.play('chime'); }
      }
      if (now < showUntil && now >= nextRocket) {
        rocket(W, H);
        if (Math.random() < 0.3) rocket(W, H);
        nextRocket = now + 0.35 + Math.random() * 0.6;
      }
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.fuse -= dt;
        r.vy += 380 * dt;
        r.x += r.vx * dt; r.y += r.vy * dt;
        if (r.fuse <= 0 || r.vy > -40) { burst(r); rockets.splice(i, 1); }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.age += dt;
        if (p.age > p.life) { sparks.splice(i, 1); continue; }
        p.vx *= 1 - 1.6 * dt; p.vy = p.vy * (1 - 1.6 * dt) + 120 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
      return rockets.length > 0 || sparks.length > 0 || now < showUntil;
    }

    function drawFireworks(W, H, lang) {
      for (const r of rockets) {
        ctx.fillStyle = r.color;
        ctx.fillRect(r.x - 1.5, r.y - 1.5, 3, 3);
        ctx.globalAlpha = 0.5;
        ctx.fillRect(r.x - 1, r.y + 3, 2, 8);
        ctx.globalAlpha = 1;
      }
      for (const p of sparks) {
        const k = 1 - p.age / p.life;
        ctx.globalAlpha = Math.min(1, k * 1.6);
        ctx.fillStyle = p.color;
        const s = k > 0.5 ? 3 : 2;
        ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
      if (now < greetUntil) {
        const t = TXT[lang] || TXT.uk;
        const a = Math.min(1, (greetUntil - now) / 2, (now - (greetUntil - 90)) / 1.5);
        ctx.globalAlpha = Math.max(0, a);
        ctx.font = '700 64px Comfortaa, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(11,21,48,0.75)';
        ctx.strokeText(t.happy, W / 2, H * 0.32);
        ctx.fillStyle = '#F4C35A';
        ctx.fillText(t.happy, W / 2, H * 0.32);
        ctx.textAlign = 'start';
        ctx.globalAlpha = 1;
      }
    }

    // The little countdown pill, redrawn once a second into its own canvas.
    function countdownPill(lang) {
      const d = new Date();
      if (d.getMonth() !== 11) return null;
      const ms = nextNewYear(d) - d;
      const sec = Math.floor(ms / 1000);
      const t = TXT[lang] || TXT.uk;
      const days = Math.floor(sec / 86400);
      const hms = pad(Math.floor(sec / 3600) % 24) + ':' + pad(Math.floor(sec / 60) % 60) + ':' + pad(sec % 60);
      const text = (days > 0 ? days + ' ' + t.d + ' ' : '') + hms;
      const key = lang + text;
      if (key === pillKey) return pill;
      pillKey = key;
      if (!pill) pill = document.createElement('canvas');
      const g = pill.getContext('2d');
      g.font = '700 12px Nunito, system-ui, sans-serif';
      const lw = g.measureText(t.left).width;
      g.font = '800 15px Nunito, system-ui, sans-serif';
      const tw = g.measureText(text).width;
      const w = Math.ceil(Math.max(lw, tw) + 44), h = 46;
      if (pill.width !== w) { pill.width = w; pill.height = h; }
      g.clearRect(0, 0, w, h);
      g.fillStyle = 'rgba(11,21,48,0.78)';
      g.strokeStyle = 'rgba(244,195,90,0.65)';
      g.lineWidth = 1;
      g.beginPath(); g.roundRect(0.5, 0.5, w - 1, h - 1, 12); g.fill(); g.stroke();
      // a tiny gift-box star
      g.fillStyle = '#F4C35A';
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 2.8 : 7;
        g.lineTo(17 + Math.cos(a) * r, 23 + Math.sin(a) * r);
      }
      g.fill();
      g.fillStyle = '#A9B9D6';
      g.font = '700 12px Nunito, system-ui, sans-serif';
      g.fillText(t.left, 32, 19);
      g.fillStyle = '#FFFFFF';
      g.font = '800 15px Nunito, system-ui, sans-serif';
      g.fillText(text, 32, 37);
      return pill;
    }

    // The last ten seconds: big numbers in the middle of the screen.
    function drawFinal(W, H) {
      const d = new Date();
      if (d.getMonth() !== 11 || d.getDate() !== 31) return;
      const ms = nextNewYear(d) - d;
      if (ms > 10000) return;
      const n = Math.ceil(ms / 1000);
      const frac = (ms % 1000) / 1000;
      ctx.globalAlpha = 0.35 + 0.65 * frac;
      ctx.font = '700 ' + Math.round(120 + (1 - frac) * 40) + 'px Comfortaa, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(11,21,48,0.7)';
      ctx.strokeText(String(n), W / 2, H * 0.45);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(String(n), W / 2, H * 0.45);
      ctx.textAlign = 'start';
      ctx.globalAlpha = 1;
    }

    return { update, drawFireworks, countdownPill, drawFinal, launch, busy: () => rockets.length > 0 || sparks.length > 0 || now < showUntil };
  };
})(this);
