// Sound-Engine: alle Effekte und die Hintergrundmusik werden live per Web Audio erzeugt (keine Audiodateien).
const STORE = 'stadtbaron-audio';

class Sound {
  constructor() {
    const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { return null; } })();
    this.sfxVol = saved?.sfx ?? 0.7;
    this.musicVol = saved?.music ?? 0.35;
    this.muted = saved?.muted ?? false;
    this.ctx = null;
    this.musicOn = false;
    // Browser erlauben Audio erst nach einer Nutzeraktion
    const unlock = () => { this.init(); if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  init() {
    if (this.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain();
    this.sfx.connect(this.master);
    this.music = this.ctx.createGain();
    this.music.connect(this.master);
    // leichter Hall für die Musik
    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = this.impulse(2.2);
    const wet = this.ctx.createGain(); wet.gain.value = 0.35;
    this.reverb.connect(wet).connect(this.music);
    this.applyVolumes();
    return true;
  }

  save() { localStorage.setItem(STORE, JSON.stringify({ sfx: this.sfxVol, music: this.musicVol, muted: this.muted })); }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 1, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.sfxVol, t, 0.05);
    this.music.gain.setTargetAtTime(this.musicVol * 0.5, t, 0.3);
  }

  setVolumes({ sfx, music, muted }) {
    if (sfx !== undefined) this.sfxVol = sfx;
    if (music !== undefined) this.musicVol = music;
    if (muted !== undefined) this.muted = muted;
    this.applyVolumes();
    this.save();
  }

  ready() { return this.init() && this.ctx.state === 'running' && !this.muted && this.sfxVol > 0; }

  // ---------- Bausteine ----------
  impulse(sec) {
    const len = this.ctx.sampleRate * sec;
    const b = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.5;
    }
    return b;
  }

  noiseBuf() {
    if (!this._noise) {
      const len = this.ctx.sampleRate;
      this._noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this._noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this._noise;
  }

  tone(freq, { at = 0, dur = 0.2, type = 'sine', vol = 0.3, attack = 0.005, to = null, out = null } = {}) {
    const c = this.ctx; const t = c.currentTime + at;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out || this.sfx);
    o.start(t); o.stop(t + dur + 0.05);
  }

  noise({ at = 0, dur = 0.1, vol = 0.3, type = 'bandpass', freq = 2000, q = 1, to = null, out = null } = {}) {
    const c = this.ctx; const t = c.currentTime + at;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf();
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out || this.sfx);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }

  // ---------- Effekte ----------
  dice() {
    if (!this.ready()) return;
    let t = 0;
    for (let i = 0; i < 11; i++) {
      t += 0.04 + Math.random() * 0.09 + i * 0.008;
      const v = 0.35 * (1 - i / 13);
      this.noise({ at: t, dur: 0.03, vol: v, freq: 2500 + Math.random() * 2500, q: 3 });
      this.tone(700 + Math.random() * 500, { at: t, dur: 0.04, vol: v * 0.4, type: 'triangle' });
    }
  }

  // Einzelner Würfel-Aufprall (Lautstärke nach Aufprallgeschwindigkeit)
  diceHit(v = 3) {
    if (!this.ready()) return;
    const s = Math.min(1, v / 9);
    this.noise({ dur: 0.035, vol: 0.12 + 0.3 * s, freq: 2200 + Math.random() * 2500, q: 3 });
    this.tone(600 + Math.random() * 500, { dur: 0.045, vol: 0.05 + 0.12 * s, type: 'triangle' });
  }

  hop() {
    if (!this.ready()) return;
    const f = 260 + Math.random() * 60;
    this.tone(f, { dur: 0.09, vol: 0.18, to: f * 0.6 });
    this.noise({ dur: 0.03, vol: 0.06, freq: 1200 });
  }

  cash(plus) {
    if (!this.ready()) return;
    if (plus) {
      this.noise({ dur: 0.05, vol: 0.2, freq: 5000, q: 2 });
      this.tone(1318, { at: 0.03, dur: 0.5, vol: 0.16, type: 'triangle' });
      this.tone(1760, { at: 0.1, dur: 0.6, vol: 0.14, type: 'triangle' });
      this.tone(2637, { at: 0.1, dur: 0.4, vol: 0.05 });
    } else {
      this.tone(587, { dur: 0.15, vol: 0.12, type: 'triangle' });
      this.tone(440, { at: 0.11, dur: 0.25, vol: 0.12, type: 'triangle' });
    }
  }

  jail() {
    if (!this.ready()) return;
    [180, 287, 431, 652, 977].forEach((f, i) => this.tone(f, { dur: 1.4 - i * 0.15, vol: 0.12 / (i * 0.5 + 1), type: i ? 'sine' : 'triangle' }));
    this.noise({ dur: 0.15, vol: 0.35, type: 'lowpass', freq: 600 });
    this.tone(90, { dur: 0.3, vol: 0.3, to: 50 });
  }

  card() {
    if (!this.ready()) return;
    this.noise({ dur: 0.35, vol: 0.18, freq: 800, to: 4000, q: 0.8 });
    this.tone(880, { at: 0.3, dur: 0.25, vol: 0.06 });
  }

  build() {
    if (!this.ready()) return;
    this.tone(150, { dur: 0.22, vol: 0.35, to: 60 });
    this.noise({ dur: 0.08, vol: 0.18, type: 'lowpass', freq: 1500 });
    this.tone(660, { at: 0.05, dur: 0.15, vol: 0.05, type: 'triangle' });
  }

  gavel(times = 1) {
    if (!this.ready()) return;
    for (let i = 0; i < times; i++) {
      const at = i * 0.28;
      this.noise({ at, dur: 0.06, vol: 0.4, freq: 1800, q: 4 });
      this.tone(520, { at, dur: 0.1, vol: 0.2, type: 'square', to: 380 });
    }
  }

  chime() {
    if (!this.ready()) return;
    this.tone(1046, { dur: 0.4, vol: 0.12 });
    this.tone(1318, { at: 0.12, dur: 0.6, vol: 0.12 });
  }

  bid() {
    if (!this.ready()) return;
    this.tone(990, { dur: 0.08, vol: 0.1, type: 'triangle' });
  }

  beep(ok = true) {
    if (!this.ready()) return;
    if (ok) { this.tone(1046, { dur: 0.11, vol: 0.15 }); this.tone(1568, { at: 0.12, dur: 0.12, vol: 0.15 }); }
    else { this.tone(220, { dur: 0.12, vol: 0.1, type: 'square' }); this.tone(180, { at: 0.15, dur: 0.12, vol: 0.1, type: 'square' }); }
  }

  win() {
    if (!this.ready()) return;
    [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => this.tone(f, { at: i * 0.14, dur: i === 6 ? 1.2 : 0.3, vol: 0.14, type: 'triangle' }));
  }

  bankrupt() {
    if (!this.ready()) return;
    [392, 370, 349, 330].forEach((f, i) => this.tone(f, { at: i * 0.3, dur: i === 3 ? 0.9 : 0.32, vol: 0.13, type: 'sawtooth' }));
  }

  // ---------- Hintergrundmusik: ruhige, sich ständig verändernde Akkordflächen ----------
  startMusic() {
    if (this.musicOn || !this.init()) return;
    this.musicOn = true;
    // C – Am – F – G, gelegentlich Em / Dm als Abwechslung
    const chords = [[48, 55, 60, 64], [45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59], [40, 47, 52, 55], [38, 45, 50, 53]];
    const prog = [0, 1, 2, 3];
    const penta = [60, 62, 64, 67, 69, 72, 74, 76];
    const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
    const BAR = 4.2;
    let bar = 0;
    let next = this.ctx.currentTime + 0.3;
    const schedule = () => {
      if (!this.musicOn) return;
      while (next < this.ctx.currentTime + 1.5) {
        let ci = prog[bar % 4];
        if (bar % 8 === 5 && Math.random() < 0.5) ci = 4 + Math.floor(Math.random() * 2);
        this.pad(chords[ci].map(mtof), next, BAR);
        // ein paar zarte Zupftöne
        const n = 2 + Math.floor(Math.random() * 3);
        for (let k = 0; k < n; k++) {
          const at = next + (Math.floor(Math.random() * 8) / 8) * BAR;
          this.pluck(mtof(penta[Math.floor(Math.random() * penta.length)]), at);
        }
        next += BAR;
        bar++;
      }
    };
    schedule();
    this.musicTimer = setInterval(schedule, 400);
  }

  stopMusic() {
    this.musicOn = false;
    clearInterval(this.musicTimer);
  }

  pad(freqs, t, dur) {
    const c = this.ctx;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; f.Q.value = 0.5;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.06, t + 1.2);
    g.gain.setValueAtTime(0.06, t + dur - 0.6);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.8);
    f.connect(g); g.connect(this.music); g.connect(this.reverb);
    freqs.forEach((fr) => {
      [-5, 5].forEach((det) => {
        const o = c.createOscillator();
        o.type = 'triangle'; o.frequency.value = fr; o.detune.value = det;
        o.connect(f); o.start(t); o.stop(t + dur + 1);
      });
    });
  }

  pluck(freq, t) {
    const c = this.ctx;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    o.connect(g); g.connect(this.music); g.connect(this.reverb);
    o.start(t); o.stop(t + 1.7);
  }
}

export const sound = new Sound();
