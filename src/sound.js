// Sounds made on the fly with WebAudio: no audio files, so nothing is copyrighted.
// - effects: snow crunch, a throw whoosh, a little chime for petting a gnome, firework pops
// - music box: "Shchedryk" (Mykola Leontovych, 1916, public domain), our own simple arrangement
// The audio engine sleeps (suspended) whenever nothing plays, so it costs no CPU.
(function (root) {
  let ac = null, master = null, noise = null, idleTimer = null;
  let effects = true, volume = 0.6;
  let box = { on: false, timer: null, start: 0, idx: 0 };

  function ctx() {
    if (!ac) {
      ac = new AudioContext({ latencyHint: 'playback' });
      master = ac.createGain();
      master.gain.value = volume;
      master.connect(ac.destination);
      const len = Math.floor(ac.sampleRate * 0.6);
      noise = ac.createBuffer(1, len, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!box.on && ac) ac.suspend(); }, 4000);
    return ac;
  }

  function noiseBurst(t, dur, type, freq, q, gain) {
    const src = ac.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ac.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t, Math.random() * 0.3, dur + 0.05);
    return f;
  }

  function bell(t, midi, gain, decay, dest) {
    const hz = 440 * Math.pow(2, (midi - 69) / 12);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    g.connect(dest || master);
    // a music-box tine: the note, a soft octave and a faint bright overtone
    [[1, 1], [2, 0.22], [4.2, 0.06]].forEach(([m, a]) => {
      const o = ac.createOscillator();
      const og = ac.createGain();
      o.type = 'sine';
      o.frequency.value = hz * m;
      og.gain.value = a;
      o.connect(og); og.connect(g);
      o.start(t); o.stop(t + decay + 0.05);
    });
  }

  const SFX = {
    crunch() {
      const t = ac.currentTime;
      for (let i = 0; i < 4; i++) noiseBurst(t + i * 0.035 + Math.random() * 0.02, 0.07, 'bandpass', 1400 + Math.random() * 1600, 0.9, 0.35 - i * 0.06);
    },
    throw() {
      const t = ac.currentTime;
      const f = noiseBurst(t, 0.28, 'bandpass', 600, 1.2, 0.18);
      f.frequency.exponentialRampToValueAtTime(2600, t + 0.25);
    },
    splat() {
      const t = ac.currentTime;
      noiseBurst(t, 0.16, 'lowpass', 1200, 0.7, 0.4);
      noiseBurst(t + 0.02, 0.1, 'bandpass', 2600, 1, 0.15);
    },
    pet() {
      const t = ac.currentTime;
      bell(t, 84, 0.16, 0.9);
      bell(t + 0.12, 88, 0.14, 1.1);
    },
    snore() {
      const t = ac.currentTime;
      const f = noiseBurst(t, 0.6, 'lowpass', 300, 4, 0.06);
      f.frequency.linearRampToValueAtTime(500, t + 0.5);
    },
    boom() {
      const t = ac.currentTime;
      noiseBurst(t, 0.5, 'lowpass', 500, 0.5, 0.3);
      for (let i = 0; i < 6; i++) noiseBurst(t + 0.15 + Math.random() * 0.5, 0.05, 'highpass', 3000, 0.7, 0.08);
    },
    chime() {
      const t = ac.currentTime;
      [76, 79, 83, 88].forEach((m, i) => bell(t + i * 0.14, m, 0.14, 1.6));
    }
  };

  // ---------- music box ----------
  // Shchedryk: the famous four-note figure (quarter, two eighths, quarter in 3/4).
  const BEAT = 0.42;
  function figure(a, b, c, d) { return [[a, 1], [b, 0.5], [c, 0.5], [d, 1]]; }
  const PARTS = [];
  for (let i = 0; i < 4; i++) PARTS.push(figure(79, 78, 79, 76));
  for (let i = 0; i < 4; i++) PARTS.push(figure(83, 81, 83, 79));
  PARTS.push(figure(86, 84, 83, 81), figure(86, 84, 83, 81));
  PARTS.push(figure(84, 83, 81, 79), figure(83, 81, 79, 78));
  for (let i = 0; i < 3; i++) PARTS.push(figure(79, 78, 79, 76));
  PARTS.push([[76, 3]]);
  const SONG = [];
  let beat = 0;
  PARTS.forEach((bar) => {
    SONG.push({ at: beat, midi: bar[0][0] < 80 ? 52 : 55, bass: true });
    for (const [m, len] of bar) { SONG.push({ at: beat, midi: m }); beat += len; }
  });
  const SONG_LEN = beat * BEAT;
  const GAP = 10; // seconds of quiet between plays

  function scheduleBox() {
    if (!box.on) return;
    ctx();
    const now = ac.currentTime;
    while (box.idx < SONG.length && box.start + SONG[box.idx].at * BEAT < now + 1.2) {
      const n = SONG[box.idx++];
      const t = Math.max(now, box.start + n.at * BEAT);
      bell(t, n.midi, n.bass ? 0.05 : 0.1, n.bass ? 2.4 : 1.4);
    }
    if (box.idx >= SONG.length && now > box.start + SONG_LEN + GAP) {
      box.start = now + 0.3; box.idx = 0;
    }
    box.timer = setTimeout(scheduleBox, box.idx >= SONG.length ? 2000 : 600);
  }

  root.SnowSound = {
    setOptions(o) {
      effects = !!o.effects;
      if (typeof o.volume === 'number') { volume = o.volume; if (master) master.gain.value = volume; }
      if (!!o.musicBox !== box.on) {
        box.on = !!o.musicBox;
        clearTimeout(box.timer);
        if (box.on) { ctx(); box.start = ac.currentTime + 0.5; box.idx = 0; scheduleBox(); }
        else if (ac) idleTimer = setTimeout(() => ac && ac.suspend(), 3000);
      }
    },
    play(name) {
      if (!effects || !SFX[name]) return;
      try { ctx(); SFX[name](); } catch (e) { /* audio not available */ }
    }
  };
})(this);
