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

export const sound = {
  get muted() {
    return muted;
  },
  setMuted(m: boolean) {
    muted = m;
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
};
