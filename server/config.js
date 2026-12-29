function positiveInt(envValue, fallback) {
  const n = Number.parseInt(envValue, 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export const NODE_ENV = process.env.NODE_ENV || 'development';
export const IS_PROD = NODE_ENV === 'production';

export function resolvePort(raw = process.env.PORT) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 3001;
  const n = Number.parseInt(String(raw).trim(), 10);
  if (Number.isInteger(n) && n >= 1 && n <= 65535) return n;
  console.warn('[config] WARNING: Invalid PORT value; falling back to default 3001.');
  return 3001;
}

export const PORT = resolvePort();

export const ROOM_LIMITS = {
  MAX_ROOMS: positiveInt(process.env.MAX_ROOMS, 200),
  MAX_PLAYERS_PRIVATE: positiveInt(process.env.MAX_PLAYERS_PRIVATE, 10),
  MAX_PLAYERS_PUBLIC: positiveInt(process.env.MAX_PLAYERS_PUBLIC, 8),
  MAX_CUSTOM_WORDS: 30,
  MAX_STROKES_PER_ROOM: 1000,
  MAX_POINTS_PER_STROKE: 3000,
  MAX_RELAY_STROKES: 500,
  IDLE_MINUTES: positiveInt(process.env.ROOM_IDLE_MINUTES, 10),
};

export const TIME = {
  WORD_SELECTION: 12000,
  DRAWING: 60000,
  TURN_REVEAL: 5000,
  ART_VOTE: 12000,
  SPY_VOTE: 10000,
  RELAY_DRAW: 35000,
  RELAY_GUESS: 20000,
  RELAY_REVEAL: 20000,
  COPYCAT_MEMORIZE: 5000,
  COPYCAT_DRAW: 25000,
  COPYCAT_REVEAL: 8000,
};

export const RANK = [500, 400, 320, 250, 200];
export const AVATAR_COUNT = 24;
export const BOT_NAMES = ['SketchBot', 'DoodleBot', 'PixelBot'];
export const BOT_QUIPS = ['Is it a potato?', 'Looks like a UFO!', 'Hmm... pizza?', 'Definitely a cat!', 'Wait... a rocket?', 'Abstract art!!'];
export const BOT_REACTS = ['🔥', '😂', '👏', '🎨'];

export const ALLOWED_SHAPES = new Set(['free', 'line', 'circle', 'box', 'triangle', 'star', 'arrow']);
export const ALLOWED_BRUSH_TYPES = new Set(['pen', 'spray', 'marker']);
export const ALLOWED_THEMES = new Set(['white', 'chalk', 'neon']);
export const ALLOWED_STAMPS = new Set(['👀', '⭐', '💥', '❤️', '👑', '🔥', '🎉', '💡']);
export const ALLOWED_MOODS = new Set(['', '😎', '🤯', '😴', '🔥']);
export const ALLOWED_FRAMES = new Set(['none', 'gold', 'neon', 'fire', 'frost']);
export const ALLOWED_REACTIONS = new Set(['😂', '🔥', '👏', '🤯', '❤️', '🎨']);
export const ALLOWED_TAUNTS = new Set(['drum', 'rimshot', 'buzzer']);
export const ALLOWED_SABOTAGES = new Set(['flip', 'blind', 'tiny', 'gray']);
export const ALLOWED_WORD_PACKS = new Set(['all', 'family', 'hard']);
export const ALLOWED_QUICK_CHATS = new Set(['Picasso! 🎨', 'What is that?! 😂', 'No way! 😱', 'Big brain 🧠']);

export const SYNONYMS = [
  ['bike', 'bicycle'], ['tv', 'television'], ['cellphone', 'mobilephone', 'smartphone', 'phone'],
  ['plane', 'airplane', 'aeroplane'], ['auto', 'autorickshaw', 'rickshaw'], ['couch', 'sofa'],
  ['mug', 'cup'], ['spectacles', 'glasses', 'eyeglasses'], ['fridge', 'refrigerator'],
  ['football', 'soccerball'], ['motorbike', 'motorcycle'], ['cap', 'hat'], ['brolly', 'umbrella'],
];

// Rate limits: max events allowed within windowMs per socket.
export const RATE_LIMITS = {
  'tv:open':      { max: positiveInt(process.env.RL_TV_OPEN, 10), windowMs: 60000 },
  'room:info':    { max: 30, windowMs: 10000 },
  'player:join':  { max: positiveInt(process.env.RL_JOIN, 12), windowMs: 30000 },
  'quick:join':   { max: positiveInt(process.env.RL_QUICK_JOIN, 10), windowMs: 30000 },
  'player:rejoin':{ max: 15, windowMs: 30000 },
  'player:ready': { max: 12, windowMs: 10000 },
  'word:submit':  { max: positiveInt(process.env.RL_WORD_SUBMIT, 15), windowMs: 30000 },
  'word:remove':  { max: 20, windowMs: 30000 },
  'draw:start':   { max: 40, windowMs: 2000 },
  'draw:move':    { max: 180, windowMs: 2000 },
  'draw:stamp':   { max: 20, windowMs: 2000 },
  'draw:fill':    { max: 10, windowMs: 2000 },
  'draw:undo':    { max: 25, windowMs: 5000 },
  'draw:redo':    { max: 25, windowMs: 5000 },
  'draw:clear':   { max: 10, windowMs: 5000 },
  'draw:theme':   { max: 15, windowMs: 5000 },
  'relay:draw':   { max: 5, windowMs: 10000 },
  'relay:guess':  { max: 5, windowMs: 10000 },
  'copycat:submit': { max: 4, windowMs: 10000 },
  'guess':        { max: positiveInt(process.env.RL_GUESS, 8), windowMs: 2000 },
  'guess:typing': { max: 5, windowMs: 5000 },
  'react':        { max: 8, windowMs: 2000 },
  'taunt':        { max: 2, windowMs: 4000 },
  'chat:quick':   { max: 2, windowMs: 4000 },
  'sabotage':     { max: 5, windowMs: 5000 },
  'bot:add':      { max: 12, windowMs: 10000 },
  'recognize:request': { max: 8, windowMs: 4000 },
  'player:kick':  { max: 12, windowMs: 10000 },
  'room:lock':    { max: 12, windowMs: 10000 },
  'game:start':   { max: 6, windowMs: 10000 },
  'game:again':   { max: 6, windowMs: 10000 },
  // CHASE INDIA namespaced rate limits
  'chase:room:create':   { max: 8, windowMs: 30000 },
  'chase:room:join':     { max: 12, windowMs: 30000 },
  'chase:room:rejoin':   { max: 15, windowMs: 30000 },
  'chase:room:leave':    { max: 10, windowMs: 10000 },
  'chase:player:ready':  { max: 12, windowMs: 10000 },
  'chase:config:update': { max: 12, windowMs: 10000 },
  'chase:game:start':    { max: 6, windowMs: 10000 },
  'chase:move:request':  { max: 20, windowMs: 5000 },
  'chase:ability:use':   { max: 10, windowMs: 5000 },
  'chase:chat:send':     { max: 8, windowMs: 5000 },
  'chase:game:rematch':  { max: 6, windowMs: 10000 },
  // CHASE INDIA Phase 6.2 read-only TV display events
  'chase:display:pair:request': { max: 8, windowMs: 30000 },
  'chase:display:pair:approve': { max: 10, windowMs: 30000 },
  'chase:display:pair:cancel':  { max: 10, windowMs: 10000 },
  'chase:display:join':         { max: 10, windowMs: 30000 },
  'chase:display:rejoin':       { max: 15, windowMs: 30000 },
  'chase:display:revoke':       { max: 10, windowMs: 10000 },
  'chase:display:revoke-all':   { max: 6, windowMs: 10000 },
  // Unified Party Foundation (Phase 10)
  'party:create':               { max: 8, windowMs: 30000 },
  'party:join':                 { max: 12, windowMs: 30000 },
  'party:rejoin':               { max: 15, windowMs: 30000 },
  'party:leave':                { max: 10, windowMs: 10000 },
  'party:close':                { max: 6, windowMs: 10000 },
  'party:games:list':           { max: 20, windowMs: 10000 },
  'party:snapshot':             { max: 20, windowMs: 10000 },
  'party:game:select':          { max: 12, windowMs: 10000 },
  'party:game:start':           { max: 6, windowMs: 10000 },
  'party:game:return':          { max: 6, windowMs: 10000 },
  'party:controller:handoff':   { max: 12, windowMs: 10000 },
  'party:display:pair:request': { max: 8, windowMs: 30000 },
  'party:display:pair:approve': { max: 10, windowMs: 30000 },
  'party:display:pair:cancel':  { max: 10, windowMs: 10000 },
  'party:display:rejoin':       { max: 15, windowMs: 30000 },
  'party:display:revoke':       { max: 10, windowMs: 10000 },
};

// In production, do NOT fall back silently to '*'.
export function resolveCorsOrigin() {
  const configured = process.env.CLIENT_URL
    ? process.env.CLIENT_URL.split(',').map(s => s.trim()).filter(Boolean)
    : [];
  if (configured.length > 0) return configured;
  if (IS_PROD) {
    console.warn('[config] WARNING: CLIENT_URL is not set in production. Denying cross-origin browser requests.');
    return false;
  }
  return ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:3001'];
}

// Explicit proxy trust configuration — defaults to false so spoofed X-Forwarded-For headers are ignored.
// Invalid values warn and safely fall back to false (never enabling unsafe proxy trust or crashing proxy-addr).
const IP_OR_CIDR_RE = /^(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?$|^[0-9a-f:]+(?:\/\d{1,3})?$/i;

export function resolveTrustProxy(raw = process.env.TRUST_PROXY) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return false;
  const val = String(raw).trim().toLowerCase();
  if (val === 'false' || val === '0') return false;
  if (val === 'true') return true;
  if (/^\d+$/.test(val)) {
    const hops = Number.parseInt(val, 10);
    if (hops >= 1 && hops <= 10) return hops;
    console.warn('[config] WARNING: TRUST_PROXY hop count out of safe range (1-10); falling back to false.');
    return false;
  }
  if (['loopback', 'linklocal', 'uniquelocal'].includes(val)) return val;
  const parts = String(raw).split(',').map(s => s.trim()).filter(Boolean);
  if (parts.length > 0 && parts.every(p => IP_OR_CIDR_RE.test(p))) return parts;
  console.warn('[config] WARNING: Invalid TRUST_PROXY value; falling back to false.');
  return false;
}
