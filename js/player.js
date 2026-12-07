/* Player core: queue, shuffle/repeat, levels and sound effects.
   Reads window.__LIB (library.json). Plays the real files; if a file can't
   load (e.g. in an offline preview) it falls back to a silent clock. */
const MC = (() => {
  const L = window.__LIB;
  const tracks = L.tracks;
  const live = /github\.io$/.test(location.hostname) || location.protocol === 'file:';
  let base = L.base || ''; if (base && !base.endsWith('/')) base += '/';
  if (!/github\.io$/.test(location.hostname) && !/^https?:/.test(base)) base = 'https://layjcorn.github.io/my-music-corner/' + base;
  const url = t => base + t.f.split('/').map(encodeURIComponent).join('/');
  const playlists = L.playlists.map(p => ({ name: p.name, tracks: p.tracks }));
  const plNames = new Set(playlists.map(p => p.name));
  const albums = (() => {
    const m = new Map();
    tracks.forEach((t, i) => { const k = (t.al || 'Unknown') + '\u0000' + (t.a || ''); if (!m.has(k)) m.set(k, []); m.get(k).push(i); });
    return [...m.entries()].map(([k, ids]) => { const [al, a] = k.split('\u0000'); return { name: al, artist: a, tracks: ids }; }).filter(a => !plNames.has(a.name) && a.name !== 'Playlist 1')
      .sort((x, y) => y.tracks.length - x.tracks.length || x.name.localeCompare(y.name));
  })();

  const ev = {}; const on = (n, f) => (ev[n] = ev[n] || []).push(f); const emit = (n, d) => (ev[n] || []).forEach(f => f(d));
  const A = new Audio(); A.preload = 'auto'; A.crossOrigin = 'anonymous';
  let sim = !live, simT = 0, simDur = 0, simPlaying = false, last = 0;
  let queue = [], order = [], pos = -1, shuffle = false, repeat = 0, vol = 0.8;
  const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const shuffled = (arr, first) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } if (first != null) { const k = a.indexOf(first); if (k > 0) [a[0], a[k]] = [a[k], a[0]]; } return a; };
  function start(ids, startId, forceShuffle) {
    ensureCtx();
    queue = ids.slice(); if (forceShuffle) shuffle = true;
    order = shuffle ? shuffled(queue, startId) : queue.slice();
    pos = startId != null ? Math.max(0, order.indexOf(startId)) : 0;
    load(true); emit('mode');
  }
  function load(play) {
    const id = order[pos]; if (id == null) return; const t = tracks[id];
    if (sim) { simT = 0; simDur = 150 + hash(t.f) % 110; simPlaying = !!play; }
    else { A.src = url(t); if (play) A.play().catch(() => {}); }
    emit('track', { id, t }); emit('state');
  }
  function step(d) {
    if (!order.length) return; let p = pos + d;
    if (p >= order.length) { if (repeat === 1 || d > 0) p = 0; }
    if (p < 0) p = order.length - 1; pos = p; load(true);
  }
  function toggle() {
    if (pos < 0) { start(tracks.map((_, i) => i), null, true); return; }
    ensureCtx();
    if (sim) simPlaying = !simPlaying; else (A.paused ? A.play() : A.pause());
    emit('state');
  }
  A.onplay = A.onpause = () => emit('state');
  A.onended = () => { repeat === 2 ? (A.currentTime = 0, A.play()) : step(1); };
  A.onerror = () => { if (!A.src) return; sim = true; const id = order[pos]; simT = 0; simDur = 150 + hash(tracks[id].f) % 110; simPlaying = true; emit('sim'); emit('state'); };
  function tick(now) {
    const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
    if (sim && simPlaying) { simT += dt; if (simT >= simDur) { repeat === 2 ? simT = 0 : step(1); } }
    emit('frame', now); requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  /* levels: real analyser when possible, otherwise a believable fake */
  let ctx, an, data, noiseGain, master;
  function ensureCtx() {
    if (ctx) return ctx;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = 0.35; master.connect(ctx.destination);
      if (!sim) { const src = ctx.createMediaElementSource(A); an = ctx.createAnalyser(); an.fftSize = 128; data = new Uint8Array(an.frequencyBinCount); src.connect(an); an.connect(ctx.destination); }
    } catch (e) { ctx = null; }
    return ctx;
  }
  const fake = new Float32Array(32);
  function levels(n) {
    const out = new Array(n).fill(0);
    if (!playing()) { for (let i = 0; i < n; i++) out[i] = 0; return out; }
    if (an && !sim) { an.getByteFrequencyData(data); for (let i = 0; i < n; i++) out[i] = data[Math.floor(i / n * data.length * 0.8)] / 255; return out; }
    const t = performance.now() / 1000, beat = Math.pow(Math.max(0, Math.sin(t * Math.PI * 2 * 1.95)), 8);
    for (let i = 0; i < n; i++) {
      const target = Math.max(0, (0.75 - i / n * 0.5) * (0.45 + 0.55 * Math.random()) + beat * (i < n / 3 ? 0.35 : 0.1));
      fake[i % 32] += (target - fake[i % 32]) * 0.35; out[i] = Math.min(1, fake[i % 32]);
    }
    return out;
  }
  function blip(freq = 880, len = 0.05, type = 'square', g = 0.08) {
    const c = ensureCtx(); if (!c) return; const o = c.createOscillator(), v = c.createGain();
    o.type = type; o.frequency.value = freq; v.gain.setValueAtTime(g, c.currentTime); v.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + len);
    o.connect(v); v.connect(master); o.start(); o.stop(c.currentTime + len + 0.02);
  }
  function staticNoise(level) {
    const c = ensureCtx(); if (!c) return;
    if (!noiseGain) {
      const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.6;
      noiseGain = c.createGain(); noiseGain.gain.value = 0; s.connect(f); f.connect(noiseGain); noiseGain.connect(master); s.start();
    }
    noiseGain.gain.setTargetAtTime(level * 0.5, c.currentTime, 0.03);
  }
  const playing = () => sim ? simPlaying && pos >= 0 : !A.paused;
  const time = () => sim ? simT : A.currentTime || 0;
  const dur = () => sim ? simDur : (isFinite(A.duration) ? A.duration : 0);
  const fmt = s => isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return {
    tracks, albums, playlists, start, toggle, on, levels, blip, staticNoise, fmt, esc, ensureCtx,
    next: () => step(1), prev: () => (time() > 3 ? seek(0) : step(-1)),
    seek: f => { if (sim) simT = f * simDur; else if (A.duration) A.currentTime = f * A.duration; emit('state'); },
    setVol: v => { vol = Math.max(0, Math.min(1, v)); A.volume = vol; emit('vol', vol); }, vol: () => vol,
    toggleShuffle: () => { shuffle = !shuffle; if (order.length) { const c = order[pos]; order = shuffle ? shuffled(queue, c) : queue.slice(); pos = order.indexOf(c); } emit('mode'); },
    cycleRepeat: () => { repeat = (repeat + 1) % 3; emit('mode'); },
    pause: () => { if (sim) simPlaying = false; else A.pause(); emit('state'); },
    get cur() { return pos >= 0 ? order[pos] : null; }, get shuffle() { return shuffle; }, get repeat() { return repeat; },
    get sim() { return sim; }, playing, time, dur, queue: () => order.slice(pos + 1, pos + 6)
  };
})();
window.MC = MC;
