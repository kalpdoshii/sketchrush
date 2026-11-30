let ctx;
let muted = false;

function ac() {
  if (muted || typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  ctx ||= new AudioCtx();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function tone(freq, dur, { type = 'sine', gain = 0.12, delay = 0, endFreq } = {}) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
  g.gain.setValueAtTime(0.001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const isMuted = () => muted;
export const setMuted = v => { muted = Boolean(v); };
export const unlockAudio = () => { ac(); };

export const playTick = () => tone(880, 0.05, { type: 'triangle', gain: 0.07 });
export const playPop = () => tone(520, 0.08, { type: 'sine', gain: 0.08, endFreq: 760 });

export const playStart = () => {
  tone(523.25, 0.12, { type: 'triangle', gain: 0.1, delay: 0 });
  tone(659.25, 0.12, { type: 'triangle', gain: 0.1, delay: 0.08 });
  tone(783.99, 0.18, { type: 'triangle', gain: 0.12, delay: 0.16 });
};

export const playCorrect = () => {
  tone(659.25, 0.12, { type: 'sine', gain: 0.13, delay: 0 });
  tone(987.77, 0.22, { type: 'sine', gain: 0.15, delay: 0.09 });
};

export const playReveal = (anyCorrect = true) => {
  if (anyCorrect) {
    tone(523.25, 0.25, { type: 'triangle', gain: 0.11, delay: 0 });
    tone(659.25, 0.25, { type: 'triangle', gain: 0.11, delay: 0.06 });
    tone(783.99, 0.35, { type: 'triangle', gain: 0.12, delay: 0.12 });
  } else {
    tone(311.13, 0.22, { type: 'sawtooth', gain: 0.06, delay: 0, endFreq: 233.08 });
  }
};

export const playFanfare = () => {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
    tone(f, i === 3 ? 0.45 : 0.16, { type: 'triangle', gain: 0.13, delay: i * 0.11 })
  );
};
