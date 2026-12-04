/**
 * Small synthesised sounds for the walkthrough (no audio files): footsteps on wood, tiles
 * or outside, a light switch click and a soft meow. Starts on the first user gesture.
 */
let ctx: AudioContext | null = null;
let muted = false;
try {
  muted = localStorage.getItem('hsx.sound') === 'off';
} catch {
  /* ignore */
}

function ac(): AudioContext | null {
  if (muted) return null;
  try {
    if (!ctx) {
      const C = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new C();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(a: AudioContext, freq: number, at: number, dur: number, vol: number, type: OscillatorType = 'sine') {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(a.destination);
  o.start(at);
  o.stop(at + dur + 0.02);
}

// ----- weather ambience: filtered noise loop -----
let weatherKind: 'clear' | 'rain' | 'snow' = 'clear';
let weatherNodes: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

function stopWeather() {
  if (!weatherNodes || !ctx) return;
  const { src, gain } = weatherNodes;
  weatherNodes = null;
  gain.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
  setTimeout(() => src.stop(), 2000);
}

function startWeather(kind: 'rain' | 'snow') {
  const a = ac();
  if (!a || weatherNodes) return;
  const len = a.sampleRate * 3;
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = kind === 'rain' ? 2400 : 500;
  const hp = a.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = kind === 'rain' ? 500 : 120;
  const gain = a.createGain();
  gain.gain.value = 0;
  gain.gain.setTargetAtTime(kind === 'rain' ? 0.09 : 0.035, a.currentTime, 0.8);
  src.connect(lp).connect(hp).connect(gain).connect(a.destination);
  src.start();
  weatherNodes = { src, gain };
}

export const sound = {
  get muted() {
    return muted;
  },
  setMuted(m: boolean) {
    muted = m;
    if (m) stopWeather();
    else if (weatherKind !== 'clear') startWeather(weatherKind);
    try {
      localStorage.setItem('hsx.sound', m ? 'off' : 'on');
    } catch {
      /* ignore */
    }
  },
  /** Wake the audio context inside a user gesture (iPad needs this). */
  unlock() {
    ac();
  },
  step(surface: 'wood' | 'tiles' | 'outside' = 'wood') {
    const a = ac();
    if (!a) return;
    const len = 0.09;
    const buf = a.createBuffer(1, Math.floor(a.sampleRate * len), a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    const src = a.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;
    const f = a.createBiquadFilter();
    f.type = surface === 'outside' ? 'bandpass' : 'lowpass';
    f.frequency.value = surface === 'tiles' ? 2600 : surface === 'outside' ? 1800 : 700;
    f.Q.value = surface === 'outside' ? 0.7 : 0.9;
    const g = a.createGain();
    g.gain.value = surface === 'wood' ? 0.55 : 0.32;
    src.connect(f).connect(g).connect(a.destination);
    src.start();
  },
  click() {
    const a = ac();
    if (!a) return;
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(1800, a.currentTime);
    o.frequency.exponentialRampToValueAtTime(400, a.currentTime + 0.03);
    g.gain.setValueAtTime(0.12, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.05);
    o.connect(g).connect(a.destination);
    o.start();
    o.stop(a.currentTime + 0.06);
  },
  meow() {
    const a = ac();
    if (!a) return;
    const t = a.currentTime;
    const o = a.createOscillator();
    const f = a.createBiquadFilter();
    const g = a.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(520, t);
    o.frequency.linearRampToValueAtTime(820, t + 0.18);
    o.frequency.linearRampToValueAtTime(430, t + 0.55);
    f.type = 'bandpass';
    f.frequency.setValueAtTime(900, t);
    f.frequency.linearRampToValueAtTime(1500, t + 0.2);
    f.frequency.linearRampToValueAtTime(700, t + 0.55);
    f.Q.value = 3;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(f).connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + 0.62);
  },
  /** Pick-up chime; rises a little with every star found. */
  chime(n = 0) {
    const a = ac();
    if (!a) return;
    const t = a.currentTime;
    const base = 660 * Math.pow(2, Math.min(n, 12) / 12);
    tone(a, base, t, 0.25, 0.16, 'triangle');
    tone(a, base * 1.5, t + 0.07, 0.3, 0.12, 'triangle');
    tone(a, base * 2, t + 0.14, 0.45, 0.09, 'sine');
  },
  fanfare() {
    const a = ac();
    if (!a) return;
    const t = a.currentTime;
    const notes = [523, 659, 784, 1047, 784, 1047];
    const at = [0, 0.12, 0.24, 0.36, 0.56, 0.68];
    notes.forEach((f, i) => tone(a, f, t + at[i], i === notes.length - 1 ? 0.9 : 0.22, 0.14, 'square'));
    notes.forEach((f, i) => tone(a, f / 2, t + at[i], 0.3, 0.08, 'triangle'));
  },
  /** Rain or snow ambience (soft noise); 'clear' fades it out. */
  weather(kind: 'clear' | 'rain' | 'snow') {
    if (kind === weatherKind && (kind === 'clear') === !weatherNodes) return;
    weatherKind = kind;
    stopWeather();
    if (kind !== 'clear') startWeather(kind);
  },
};
