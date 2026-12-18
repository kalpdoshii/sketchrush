// 12 built-in illustrated characters. Pure inline SVG, so they work offline on a local Wi-Fi.
const FRINGE = 'M32 44Q32 23 50 23Q68 23 68 44Q60 33 50 34Q40 33 32 44Z';
const HAIR = {
  short: { front: <path d={FRINGE} /> },
  long: { back: <path d="M30 46Q27 20 50 20Q73 20 70 46L72 76L28 76Z" />, front: <path d={FRINGE} /> },
  bob: { back: <path d="M29 50Q26 20 50 20Q74 20 71 50L71 58L29 58Z" />, front: <path d={FRINGE} /> },
  bun: { back: <circle cx="50" cy="19" r="9" />, front: <path d={FRINGE} /> },
  pigtails: { back: <><circle cx="26" cy="53" r="8" /><circle cx="74" cy="53" r="8" /></>, front: <path d={FRINGE} /> },
  curly: { back: <><circle cx="34" cy="34" r="9" /><circle cx="46" cy="25" r="9" /><circle cx="58" cy="25" r="9" />
    <circle cx="68" cy="35" r="9" /><circle cx="30" cy="47" r="7" /><circle cx="70" cy="47" r="7" /></>, front: <path d={FRINGE} /> },
  afro: { back: <circle cx="50" cy="38" r="27" />, front: <path d="M34 41Q50 28 66 41Q60 34 50 34Q40 34 34 41Z" /> },
  spiky: { front: <path d="M32 44L33 26L40 34L44 18L50 31L56 18L60 34L67 26L68 44Q50 32 32 44Z" /> },
  mohawk: { front: <path d="M45 32L43 12Q50 2 57 12L55 32Z" /> },
  cap: { front: <><path d="M31 41Q32 19 50 19Q68 19 69 41Z" /><path d="M58 38L81 41L81 46L56 45Z" /></> },
  beanie: { front: <><path d="M31 38Q32 14 50 14Q68 14 69 38Z" /><rect x="30" y="34" width="40" height="8" rx="4" opacity=".75" />
    <circle cx="50" cy="12" r="4.5" /></> },
  bald: { front: null }
};
const DEFS = [
  { bg: '#fb923c', skin: '#f6c9a0', hair: '#3b2314', style: 'short', shirt: '#7c2d12', mouth: 'smile' },
  { bg: '#f43f5e', skin: '#8d5524', hair: '#111827', style: 'afro', shirt: '#fde68a', mouth: 'grin', glasses: true },
  { bg: '#a855f7', skin: '#e0ac69', hair: '#f59e0b', style: 'pigtails', shirt: '#4c1d95', mouth: 'open' },
  { bg: '#3b82f6', skin: '#c68642', hair: '#1f2937', style: 'spiky', shirt: '#f8fafc', mouth: 'smirk' },
  { bg: '#14b8a6', skin: '#f6c9a0', hair: '#b91c1c', style: 'bun', shirt: '#0f766e', mouth: 'smile' },
  { bg: '#eab308', skin: '#6b3f1d', hair: '#0a0a0a', style: 'bald', shirt: '#1d4ed8', mouth: 'grin', beard: true },
  { bg: '#22c55e', skin: '#ffdbac', hair: '#0ea5e9', style: 'mohawk', shirt: '#14532d', mouth: 'smirk' },
  { bg: '#ec4899', skin: '#d99a6c', hair: '#7c2d12', style: 'long', shirt: '#fbcfe8', mouth: 'smile', glasses: true },
  { bg: '#06b6d4', skin: '#f6c9a0', hair: '#facc15', style: 'beanie', shirt: '#164e63', mouth: 'open' },
  { bg: '#f97316', skin: '#a9683b', hair: '#e11d48', style: 'cap', shirt: '#431407', mouth: 'grin' },
  { bg: '#6366f1', skin: '#ffe0bd', hair: '#78350f', style: 'curly', shirt: '#c7d2fe', mouth: 'smile', beard: true },
  { bg: '#84cc16', skin: '#e8b88a', hair: '#4b5563', style: 'bob', shirt: '#365314', mouth: 'smirk', glasses: true }
];
const EXTRA_AVATARS = [
  ['🧑‍🎨', '#7c3aed'], ['👽', '#16a34a'], ['🤖', '#64748b'], ['🐸', '#22c55e'],
  ['🐱', '#f97316'], ['👑', '#eab308'], ['🥷', '#334155'], ['👻', '#a78bfa'],
  ['🦊', '#ea580c'], ['🐼', '#475569'], ['🦄', '#ec4899'], ['🐙', '#06b6d4']
];
export const AVATAR_COUNT = DEFS.length + EXTRA_AVATARS.length;
const INK = '#2b1408';
const MOUTH = {
  smile: <path d="M44 57Q50 63 56 57" stroke={INK} strokeWidth="2.2" fill="none" strokeLinecap="round" />,
  grin: <path d="M43 56Q50 67 57 56Z" fill={INK} />,
  open: <ellipse cx="50" cy="59" rx="4" ry="4.6" fill={INK} />,
  smirk: <path d="M45 58Q51 60 57 55" stroke={INK} strokeWidth="2.2" fill="none" strokeLinecap="round" />
};

export const AVATAR_FRAMES = {
  none: '',
  gold: 'ring-amber-300 shadow-[0_0_16px_rgba(251,191,36,.75)]',
  neon: 'ring-fuchsia-400 shadow-[0_0_16px_rgba(232,121,249,.75)]',
  fire: 'ring-orange-400 shadow-[0_0_16px_rgba(251,146,60,.8)]',
  frost: 'ring-cyan-300 shadow-[0_0_16px_rgba(103,232,249,.75)]',
};

export default function Avatar({ id = 0, frame = 'none', className = '' }) {
  const avatarId = ((Number(id) || 0) % AVATAR_COUNT + AVATAR_COUNT) % AVATAR_COUNT;
  const frameCls = AVATAR_FRAMES[frame] || '';
  if (avatarId >= DEFS.length) {
    const [emoji, bg] = EXTRA_AVATARS[avatarId - DEFS.length];
    return <span role="img" aria-label={`Avatar ${avatarId + 1}`} title={`Avatar ${avatarId + 1}`}
      className={`grid shrink-0 place-items-center rounded-full ring-2 ring-white/30 text-[1.7em] ${frameCls} ${className}`} style={{ backgroundColor: bg }}>
      {emoji}
    </span>;
  }
  const d = DEFS[avatarId];
  const h = HAIR[d.style];
  return (
    <svg viewBox="0 0 100 100" role="img" aria-label={`Avatar ${Number(id) + 1}`}
      className={`block shrink-0 rounded-full ring-2 ring-white/30 ${frameCls} ${className}`}>
      <circle cx="50" cy="50" r="50" fill={d.bg} />
      <circle cx="50" cy="50" r="49" fill="none" stroke="#000" strokeOpacity=".12" strokeWidth="2" />
      <g fill={d.hair}>{h.back}</g>
      <rect x="44" y="60" width="12" height="18" fill={d.skin} />
      <path d="M16 100Q18 76 50 74Q82 76 84 100Z" fill={d.shirt} />
      <path d="M43 74Q50 82 57 74" fill={d.skin} />
      <circle cx="33" cy="49" r="3.6" fill={d.skin} /><circle cx="67" cy="49" r="3.6" fill={d.skin} />
      <ellipse cx="50" cy="47" rx="17" ry="19" fill={d.skin} />
      {d.style === 'bald' && <ellipse cx="44" cy="34" rx="5" ry="2" fill="#fff" opacity=".25" />}
      <g fill={d.hair}>{h.front}</g>
      {d.beard && <path d="M33 52Q34 71 50 71Q66 71 67 52Q60 63 50 63Q40 63 33 52Z" fill={d.hair} />}
      <circle cx="38" cy="56" r="3.2" fill="#f43f5e" opacity=".2" /><circle cx="62" cy="56" r="3.2" fill="#f43f5e" opacity=".2" />
      <circle cx="43" cy="48" r="2.7" fill="#1b1209" /><circle cx="57" cy="48" r="2.7" fill="#1b1209" />
      <circle cx="43.9" cy="47.1" r=".9" fill="#fff" /><circle cx="57.9" cy="47.1" r=".9" fill="#fff" />
      {MOUTH[d.mouth]}
      {d.glasses && <g fill="none" stroke="#111827" strokeWidth="1.8"><circle cx="43" cy="48" r="6.2" /><circle cx="57" cy="48" r="6.2" /><path d="M49.2 48h1.6" /></g>}
    </svg>
  );
}

export const CrownIcon = ({ className = '' }) => (
  <svg viewBox="0 0 24 24" role="img" aria-label="Host" className={className}>
    <path d="M3 18h18l1-10-5 4-5-8-5 8-5-4z" fill="#facc15" stroke="#a16207" strokeWidth="1.2" strokeLinejoin="round" /></svg>
);
export const PencilIcon = ({ className = '' }) => (
  <svg viewBox="0 0 24 24" role="img" aria-label="Drawing" className={className}>
    <path d="M3 21l1.5-5.5L16 4l4 4L8.5 19.5z" fill="#fff" /><path d="M14 6l4 4" stroke="#f97316" strokeWidth="1.6" /></svg>
);
export const CheckIcon = ({ className = '' }) => (
  <svg viewBox="0 0 24 24" role="img" aria-label="Guessed" className={className}>
    <path d="M5 12.5l4.5 4.5L19 7" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
