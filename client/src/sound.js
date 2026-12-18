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

let musicTimer = null;
let musicMuted = false;
let musicFast = false;
let stepIdx = 0;
const BASS = [130.81, 130.81, 164.81, 196.0, 146.83, 146.83, 174.61, 196.0];
const LEAD = [523.25, 0, 659.25, 783.99, 587.33, 0, 698.46, 783.99];

function tickMusic() {
  if (muted || musicMuted || !ctx || ctx.state !== 'running') return;
  const i = stepIdx++ % BASS.length;
  tone(BASS[i], 0.14, { type: 'triangle', gain: 0.035 });
  if (LEAD[i]) tone(LEAD[i], 0.09, { type: 'sine', gain: 0.025, delay: 0.02 });
}

export const isMusicMuted = () => musicMuted;
export const setMusicMuted = v => {
  musicMuted = Boolean(v);
  if (musicMuted) stopMusic();
};
export function startMusic(fast = false) {
  if (muted || musicMuted) return;
  if (musicTimer && musicFast === fast) return;
  stopMusic();
  musicFast = fast;
  musicTimer = setInterval(tickMusic, fast ? 200 : 280);
}
export function stopMusic() {
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
}

export const playDrumroll = () => {
  for (let i = 0; i < 8; i++) tone(180 + i * 18, 0.05, { type: 'triangle', gain: 0.08, delay: i * 0.055 });
};
export const playRimshot = () => {
  tone(320, 0.06, { type: 'triangle', gain: 0.12, delay: 0 });
  tone(320, 0.06, { type: 'triangle', gain: 0.12, delay: 0.09 });
  tone(640, 0.18, { type: 'sine', gain: 0.14, delay: 0.18 });
};
export const playBuzzer = () => {
  tone(150, 0.28, { type: 'sawtooth', gain: 0.09, delay: 0, endFreq: 110 });
};
export const playThemeSwitch = () => {
  tone(440, 0.06, { type: 'sine', gain: 0.08, delay: 0 });
  tone(660, 0.08, { type: 'sine', gain: 0.08, delay: 0.05 });
};
export const playStreak = () => {
  tone(587.33, 0.1, { type: 'triangle', gain: 0.12, delay: 0 });
  tone(783.99, 0.1, { type: 'triangle', gain: 0.13, delay: 0.07 });
  tone(1046.5, 0.22, { type: 'sine', gain: 0.14, delay: 0.14 });
};
export const playSabotage = () => {
  tone(420, 0.12, { type: 'sawtooth', gain: 0.07, delay: 0, endFreq: 210 });
  tone(260, 0.18, { type: 'sawtooth', gain: 0.07, delay: 0.1, endFreq: 130 });
};
export const playRoundSplash = () => {
  tone(392.0, 0.14, { type: 'triangle', gain: 0.11, delay: 0 });
  tone(523.25, 0.14, { type: 'triangle', gain: 0.12, delay: 0.09 });
  tone(659.25, 0.28, { type: 'triangle', gain: 0.13, delay: 0.18 });
};
export function speak(text) {
  if (muted || typeof window === 'undefined' || !window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
  } catch {}
}
