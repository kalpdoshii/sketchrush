import { randomUUID, randomInt } from 'crypto';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';
import { getBotProfile } from './botProfiles.js';
import { validateRelayStroke } from './validation.js';

const CACHE_FILE = join(import.meta.dirname, 'bot-cache.json');
const QUICKDRAW_FILE = join(import.meta.dirname, 'quickdraw.json');

let aiCache = {};
let quickDraw = {};

try {
  if (existsSync(CACHE_FILE)) aiCache = JSON.parse(readFileSync(CACHE_FILE, 'utf8')) || {};
} catch {}
try {
  if (existsSync(QUICKDRAW_FILE)) quickDraw = JSON.parse(readFileSync(QUICKDRAW_FILE, 'utf8')) || {};
} catch {}

function saveAiCache() {
  try { writeFileSync(CACHE_FILE, JSON.stringify(aiCache, null, 2)); } catch {}
}

const normWord = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const clamp = v => Math.min(0.95, Math.max(0.05, Number(v) || 0.5));
const validColor = c => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : '#111111');
const validShape = sh => (['free', 'line', 'circle', 'box'].includes(sh) ? sh : 'free');

const oval = (ox, oy, rx, ry, n = 20) => Array.from({ length: n + 1 }, (_, i) => {
  const a = (i / n) * Math.PI * 2;
  return [ox + Math.cos(a) * rx, oy + Math.sin(a) * ry];
});
const starPts = (ox, oy, r1, r2) => Array.from({ length: 11 }, (_, i) => {
  const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
  const d = i % 2 === 0 ? r1 : r2;
  return [ox + Math.cos(a) * d, oy + Math.sin(a) * d];
});

// Hand-crafted vector sketches for popular EASY, MEDIUM & Indian Culture words
export const BUILTIN_SKETCHES = {
  sun: [
    ['#facc15', oval(0.5, 0.5, 0.16, 0.21)],
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return ['#f97316', [[0.5 + Math.cos(a) * 0.21, 0.5 + Math.sin(a) * 0.27], [0.5 + Math.cos(a) * 0.3, 0.5 + Math.sin(a) * 0.38]]];
    }),
  ],
  moon: [
    ['#facc15', Array.from({ length: 15 }, (_, i) => {
      const a = -Math.PI * 0.4 + (i / 14) * Math.PI * 1.4;
      return [0.52 + Math.cos(a) * 0.2, 0.5 + Math.sin(a) * 0.26];
    })],
    ['#facc15', Array.from({ length: 13 }, (_, i) => {
      const a = -Math.PI * 0.35 + (i / 12) * Math.PI * 1.3;
      return [0.6 + Math.cos(a) * 0.15, 0.5 + Math.sin(a) * 0.2];
    })],
  ],
  house: [
    ['#ef4444', [[0.26, 0.46], [0.5, 0.2], [0.74, 0.46], [0.26, 0.46]]],
    ['#3b82f6', [[0.3, 0.46], [0.7, 0.46], [0.7, 0.78], [0.3, 0.78], [0.3, 0.46]]],
    ['#92400e', [[0.46, 0.78], [0.46, 0.6], [0.54, 0.6], [0.54, 0.78]]],
    ['#facc15', [[0.36, 0.54], [0.42, 0.54], [0.42, 0.62], [0.36, 0.62], [0.36, 0.54]]],
  ],
  tree: [
    ['#92400e', [[0.46, 0.82], [0.46, 0.54], [0.54, 0.54], [0.54, 0.82]]],
    ['#22c55e', oval(0.5, 0.4, 0.18, 0.22)],
    ['#22c55e', oval(0.38, 0.44, 0.12, 0.15)],
    ['#22c55e', oval(0.62, 0.44, 0.12, 0.15)],
  ],
  flower: [
    ['#22c55e', [[0.5, 0.84], [0.5, 0.52]]],
    ['#22c55e', [[0.5, 0.7], [0.4, 0.62], [0.46, 0.72]]],
    ['#ec4899', oval(0.5, 0.3, 0.08, 0.1)],
    ['#ec4899', oval(0.4, 0.4, 0.08, 0.1)],
    ['#ec4899', oval(0.6, 0.4, 0.08, 0.1)],
    ['#ec4899', oval(0.5, 0.48, 0.08, 0.1)],
    ['#facc15', oval(0.5, 0.39, 0.06, 0.08)],
  ],
  cat: [
    ['#f97316', oval(0.5, 0.56, 0.18, 0.22)],
    ['#f97316', [[0.36, 0.42], [0.34, 0.24], [0.45, 0.36]]],
    ['#f97316', [[0.64, 0.42], [0.66, 0.24], [0.55, 0.36]]],
    ['#111111', [[0.43, 0.52], [0.43, 0.54]]],
    ['#111111', [[0.57, 0.52], [0.57, 0.54]]],
    ['#ec4899', [[0.48, 0.6], [0.52, 0.6], [0.5, 0.63]]],
    ['#111111', [[0.38, 0.6], [0.25, 0.58]]],
    ['#111111', [[0.62, 0.6], [0.75, 0.58]]],
  ],
  fish: [
    ['#3b82f6', oval(0.46, 0.5, 0.2, 0.15)],
    ['#3b82f6', [[0.66, 0.5], [0.8, 0.36], [0.8, 0.64], [0.66, 0.5]]],
    ['#111111', [[0.34, 0.47], [0.34, 0.49]]],
    ['#06b6d4', oval(0.22, 0.38, 0.03, 0.04)],
  ],
  car: [
    ['#ef4444', [[0.22, 0.62], [0.22, 0.48], [0.34, 0.48], [0.42, 0.34], [0.62, 0.34], [0.7, 0.48], [0.78, 0.48], [0.78, 0.62], [0.22, 0.62]]],
    ['#111111', oval(0.34, 0.66, 0.06, 0.08)],
    ['#111111', oval(0.66, 0.66, 0.06, 0.08)],
  ],
  star: [['#facc15', starPts(0.5, 0.5, 0.25, 0.11)]],
  heart: [['#ef4444', [[0.5, 0.76], [0.26, 0.5], [0.28, 0.32], [0.42, 0.28], [0.5, 0.38], [0.58, 0.28], [0.72, 0.32], [0.74, 0.5], [0.5, 0.76]]]],
  diya: [
    ['#92400e', [[0.3, 0.55], [0.7, 0.55], [0.62, 0.74], [0.38, 0.74], [0.3, 0.55]]],
    ['#f97316', [[0.5, 0.55], [0.43, 0.4], [0.5, 0.24], [0.57, 0.4], [0.5, 0.55]]],
    ['#facc15', [[0.5, 0.5], [0.47, 0.4], [0.5, 0.32], [0.53, 0.4], [0.5, 0.5]]],
  ],
  samosa: [
    ['#d97706', [[0.5, 0.24], [0.24, 0.74], [0.76, 0.74], [0.5, 0.24]]],
    ['#92400e', [[0.5, 0.24], [0.46, 0.52], [0.54, 0.74]]],
  ],
  kite: [
    ['#ef4444', [[0.5, 0.2], [0.7, 0.46], [0.5, 0.72], [0.3, 0.46], [0.5, 0.2]]],
    ['#111111', [[0.5, 0.2], [0.5, 0.72]]],
    ['#111111', [[0.3, 0.46], [0.7, 0.46]]],
    ['#f97316', [[0.5, 0.72], [0.45, 0.8], [0.55, 0.88]]],
  ],
  umbrella: [
    ['#3b82f6', Array.from({ length: 15 }, (_, i) => [0.26 + (i / 14) * 0.48, 0.5 - Math.sin((i / 14) * Math.PI) * 0.26])],
    ['#3b82f6', [[0.26, 0.5], [0.74, 0.5]]],
    ['#92400e', [[0.5, 0.5], [0.5, 0.78], [0.44, 0.82], [0.4, 0.78]]],
  ],
  balloon: [
    ['#ef4444', oval(0.5, 0.38, 0.16, 0.22)],
    ['#111111', [[0.5, 0.6], [0.48, 0.72], [0.52, 0.84]]],
  ],
  cake: [
    ['#f472b6', [[0.3, 0.54], [0.7, 0.54], [0.7, 0.78], [0.3, 0.78], [0.3, 0.54]]],
    ['#facc15', [[0.3, 0.54], [0.4, 0.58], [0.5, 0.54], [0.6, 0.58], [0.7, 0.54]]],
    ['#3b82f6', [[0.5, 0.54], [0.5, 0.38]]],
    ['#f97316', oval(0.5, 0.32, 0.03, 0.05)],
  ],
  banana: [
    ['#facc15', Array.from({ length: 12 }, (_, i) => {
      const t = i / 11;
      return [0.3 + t * 0.42, 0.32 + Math.sin(t * Math.PI) * 0.36];
    })],
    ['#eab308', Array.from({ length: 12 }, (_, i) => {
      const t = i / 11;
      return [0.3 + t * 0.42, 0.26 + Math.sin(t * Math.PI) * 0.28];
    })],
  ],
  rainbow: ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7'].map((col, idx) => [
    col,
    Array.from({ length: 15 }, (_, i) => {
      const a = Math.PI + (i / 14) * Math.PI;
      const rx = 0.34 - idx * 0.035;
      const ry = 0.42 - idx * 0.042;
      return [0.5 + Math.cos(a) * rx, 0.74 + Math.sin(a) * ry];
    }),
  ]),
  candle: [
    ['#f8fafc', [[0.44, 0.48], [0.56, 0.48], [0.56, 0.8], [0.44, 0.8], [0.44, 0.48]]],
    ['#111111', [[0.5, 0.48], [0.5, 0.4]]],
    ['#f97316', oval(0.5, 0.32, 0.04, 0.08)],
  ],
  cup: [
    ['#3b82f6', [[0.34, 0.42], [0.64, 0.42], [0.6, 0.74], [0.38, 0.74], [0.34, 0.42]]],
    ['#3b82f6', [[0.64, 0.48], [0.74, 0.5], [0.74, 0.62], [0.62, 0.64]]],
    ['#94a3b8', [[0.44, 0.36], [0.42, 0.26]]],
    ['#94a3b8', [[0.54, 0.36], [0.56, 0.26]]],
  ],
  clock: [
    ['#111111', oval(0.5, 0.5, 0.22, 0.28)],
    ['#111111', [[0.5, 0.5], [0.5, 0.32]]],
    ['#ef4444', [[0.5, 0.5], [0.62, 0.56]]],
  ],
  book: [
    ['#3b82f6', [[0.28, 0.3], [0.5, 0.34], [0.5, 0.76], [0.28, 0.72], [0.28, 0.3]]],
    ['#3b82f6', [[0.72, 0.3], [0.5, 0.34], [0.5, 0.76], [0.72, 0.72], [0.72, 0.3]]],
  ],
  butterfly: [
    ['#a855f7', oval(0.36, 0.42, 0.14, 0.14)],
    ['#a855f7', oval(0.64, 0.42, 0.14, 0.14)],
    ['#ec4899', oval(0.39, 0.6, 0.1, 0.11)],
    ['#ec4899', oval(0.61, 0.6, 0.1, 0.11)],
    ['#111111', [[0.5, 0.28], [0.5, 0.72]]],
  ],
  pizza: [
    ['#facc15', [[0.5, 0.22], [0.28, 0.76], [0.72, 0.76], [0.5, 0.22]]],
    ['#92400e', [[0.26, 0.76], [0.74, 0.76]]],
    ['#ef4444', oval(0.5, 0.48, 0.04, 0.05)],
    ['#ef4444', oval(0.42, 0.64, 0.04, 0.05)],
    ['#ef4444', oval(0.58, 0.64, 0.04, 0.05)],
  ],
  rocket: [
    ['#3b82f6', [[0.5, 0.16], [0.4, 0.4], [0.4, 0.7], [0.6, 0.7], [0.6, 0.4], [0.5, 0.16]]],
    ['#ef4444', [[0.4, 0.58], [0.28, 0.74], [0.4, 0.7]]],
    ['#ef4444', [[0.6, 0.58], [0.72, 0.74], [0.6, 0.7]]],
    ['#f97316', [[0.44, 0.72], [0.5, 0.88], [0.56, 0.72]]],
    ['#facc15', oval(0.5, 0.44, 0.05, 0.07)],
  ],
  crown: [['#facc15', [[0.25, 0.7], [0.22, 0.34], [0.38, 0.5], [0.5, 0.28], [0.62, 0.5], [0.78, 0.34], [0.75, 0.7], [0.25, 0.7]]]],
  boat: [
    ['#92400e', [[0.24, 0.62], [0.76, 0.62], [0.66, 0.78], [0.34, 0.78], [0.24, 0.62]]],
    ['#111111', [[0.5, 0.62], [0.5, 0.24]]],
    ['#ef4444', [[0.5, 0.24], [0.7, 0.52], [0.5, 0.52]]],
  ],
  apple: [
    ['#ef4444', oval(0.5, 0.56, 0.16, 0.2)],
    ['#92400e', [[0.5, 0.36], [0.52, 0.24]]],
    ['#22c55e', [[0.52, 0.3], [0.64, 0.24], [0.58, 0.34]]],
  ],
  cloud: [
    ['#3b82f6', oval(0.38, 0.54, 0.12, 0.13)],
    ['#3b82f6', oval(0.5, 0.46, 0.14, 0.16)],
    ['#3b82f6', oval(0.62, 0.54, 0.12, 0.13)],
  ],
  ice: [
    ['#92400e', [[0.4, 0.52], [0.6, 0.52], [0.5, 0.84], [0.4, 0.52]]],
    ['#ec4899', oval(0.5, 0.42, 0.11, 0.12)],
    ['#facc15', oval(0.5, 0.28, 0.08, 0.09)],
  ],
  sword: [
    ['#94a3b8', [[0.5, 0.16], [0.46, 0.6], [0.54, 0.6], [0.5, 0.16]]],
    ['#92400e', [[0.36, 0.6], [0.64, 0.6]]],
    ['#92400e', [[0.5, 0.6], [0.5, 0.8]]],
  ],
  glasses: [
    ['#111111', oval(0.36, 0.5, 0.1, 0.12)],
    ['#111111', oval(0.64, 0.5, 0.1, 0.12)],
    ['#111111', [[0.46, 0.5], [0.54, 0.5]]],
  ],
  guitar: [
    ['#92400e', oval(0.5, 0.64, 0.15, 0.18)],
    ['#92400e', [[0.5, 0.46], [0.5, 0.18]]],
    ['#111111', oval(0.5, 0.62, 0.04, 0.05)],
  ],
  bicycle: [
    ['#111111', oval(0.3, 0.66, 0.11, 0.14)],
    ['#111111', oval(0.7, 0.66, 0.11, 0.14)],
    ['#ef4444', [[0.3, 0.66], [0.48, 0.46], [0.64, 0.46], [0.7, 0.66], [0.48, 0.66], [0.3, 0.66]]],
  ],
  mountain: [
    ['#64748b', [[0.18, 0.76], [0.44, 0.3], [0.7, 0.76]]],
    ['#64748b', [[0.46, 0.76], [0.68, 0.38], [0.88, 0.76]]],
    ['#f8fafc', [[0.38, 0.4], [0.44, 0.3], [0.5, 0.4]]],
  ],
  'cricket bat': [
    ['#d97706', [[0.42, 0.42], [0.58, 0.42], [0.58, 0.82], [0.42, 0.82], [0.42, 0.42]]],
    ['#111111', [[0.48, 0.42], [0.48, 0.18], [0.52, 0.18], [0.52, 0.42]]],
    ['#ef4444', oval(0.72, 0.72, 0.05, 0.06)],
  ],
  'taj mahal': [
    ['#94a3b8', [[0.24, 0.76], [0.76, 0.76], [0.76, 0.52], [0.24, 0.52], [0.24, 0.76]]],
    ['#64748b', Array.from({ length: 15 }, (_, i) => [0.36 + (i / 14) * 0.28, 0.52 - Math.sin((i / 14) * Math.PI) * 0.26])],
    ['#94a3b8', [[0.18, 0.76], [0.18, 0.34]]],
    ['#94a3b8', [[0.82, 0.76], [0.82, 0.34]]],
    ['#111111', [[0.44, 0.76], [0.44, 0.62], [0.56, 0.62], [0.56, 0.76]]],
  ],
};

function sanitizeStrokes(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(s => {
      if (Array.isArray(s) && s.length === 2 && Array.isArray(s[1])) {
        return { color: validColor(s[0]), size: 0.018, shape: 'free', points: s[1].slice(0, 60).map(([x, y]) => [clamp(x), clamp(y)]) };
      }
      if (s && Array.isArray(s.points) && s.points.length >= 2) {
        return {
          color: validColor(s.color),
          size: Math.min(0.05, Math.max(0.008, Number(s.size) || 0.018)),
          shape: validShape(s.shape),
          points: s.points.slice(0, 60).map(pt => [clamp(pt[0]), clamp(pt[1])]),
        };
      }
      return null;
    })
    .filter(s => s && s.points.length >= 2)
    .slice(0, 28);
}

// Convert Quick, Draw! normalized stroke arrays [[[x,y],...], ...] into stroke objects
function fromQuickDraw(entry) {
  const palette = ['#111111', '#3b82f6', '#ef4444', '#f97316', '#22c55e'];
  const col = palette[randomInt(palette.length)];
  return entry.map(pts => ({
    color: col,
    size: 0.016,
    shape: 'free',
    points: pts.slice(0, 50).map(([x, y]) => [clamp(x), clamp(y)]),
  })).filter(s => s.points.length >= 2);
}

function proceduralSketch(w) {
  let seed = 0;
  for (let i = 0; i < w.length; i++) seed = (seed * 31 + w.charCodeAt(i)) >>> 0;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const cols = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7'];
  const count = 4 + (seed % 3);
  const out = [];
  for (let i = 0; i < count; i++) {
    const col = cols[Math.floor(rng() * cols.length)];
    const px = 0.25 + rng() * 0.5, py = 0.25 + rng() * 0.5;
    const pts = [[px, py]];
    for (let k = 0; k < 5; k++) {
      pts.push([clamp(px + (rng() - 0.5) * 0.34), clamp(py + (rng() - 0.5) * 0.34)]);
    }
    out.push({ color: col, size: 0.018, shape: 'free', points: pts });
  }
  return out;
}

async function generateWithGemini(word) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const prompt = `You are a Pictionary drawing bot. Draw "${word}" on a 0..1 normalized canvas (origin top-left). Return ONLY a valid JSON array of 5 to 18 strokes, where each stroke is {"color":"#rrggbb","size":0.015,"shape":"free","points":[[x,y],[x,y],...]}. Use recognizable shapes and accurate colors. No markdown, no explanation.`;
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.4, responseMimeType: 'application/json' },
        }),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    const parsed = JSON.parse(text.replace(/```json|```/g, '').trim());
    const clean = sanitizeStrokes(parsed);
    if (clean.length >= 2) {
      aiCache[normWord(word)] = clean;
      saveAiCache();
      return clean;
    }
  } catch {} finally {
    clearTimeout(timeout);
  }
  return null;
}

export async function resolveBotStrokes(word) {
  const w = normWord(word);
  if (aiCache[w]?.length) return sanitizeStrokes(aiCache[w]);
  if (quickDraw[w]?.length) return fromQuickDraw(quickDraw[w]);
  const builtinKey = Object.keys(BUILTIN_SKETCHES).find(k => w === k || w.includes(k));
  if (builtinKey) return sanitizeStrokes(BUILTIN_SKETCHES[builtinKey]);
  const ai = await generateWithGemini(word);
  if (ai) return ai;
  return proceduralSketch(w);
}

export function getQuickDrawTemplates() {
  return quickDraw;
}

const CHAOS_COLORS = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#a855f7', '#ec4899'];

export function applyPersonalityToStrokes(strokes, profileId = 'artist') {
  const profile = getBotProfile(profileId);
  const keepCount = Math.max(1, Math.round(strokes.length * profile.completeness));
  const selected = strokes.slice(0, keepCount);

  return selected.map((s, idx) => {
    const color = profile.randomColors
      ? CHAOS_COLORS[(idx + randomInt(CHAOS_COLORS.length)) % CHAOS_COLORS.length]
      : s.color;
    const points = s.points.map(([x, y]) => {
      if (!profile.jitter) return [clamp(x), clamp(y)];
      const dx = (Math.random() - 0.5) * 2 * profile.jitter;
      const dy = (Math.random() - 0.5) * 2 * profile.jitter;
      return [clamp(x + dx), clamp(y + dy)];
    });
    return validateRelayStroke({
      id: randomUUID(),
      color,
      size: s.size || 0.018,
      shape: s.shape || 'free',
      brushType: 'pen',
      points,
    });
  }).filter(Boolean);
}

// Streams each stroke point-by-point via draw:start + draw:move so it animates live!
export async function scheduleBotDrawing(r, io, personalityId = 'artist') {
  const targetWord = r.word;
  const profile = getBotProfile(personalityId);
  const rawStrokes = await resolveBotStrokes(targetWord);
  if (r.phase !== 'DRAWING' || r.word !== targetWord) return;

  const strokes = applyPersonalityToStrokes(rawStrokes, profile.id);
  let cursor = 550;
  for (const s of strokes) {
    if (!s.points?.length) continue;
    const id = s.id;
    const first = s.points[0];
    const startTimer = setTimeout(() => {
      if (r.phase !== 'DRAWING' || r.word !== targetWord) return;
      const liveStroke = { id, color: s.color, size: s.size || 0.018, shape: s.shape || 'free', brushType: 'pen', points: [first] };
      r.strokes.push(liveStroke);
      io.to(r.code).emit('draw:start', liveStroke);
    }, cursor);
    (r.botTimers ||= []).push(startTimer);

    const rest = s.points.slice(1);
    const stepMs = rest.length > 15 ? Math.max(18, Math.round(profile.stepMs * 0.72)) : profile.stepMs;
    rest.forEach((pt, idx) => {
      const moveTimer = setTimeout(() => {
        if (r.phase !== 'DRAWING' || r.word !== targetWord) return;
        const live = r.strokes.find(st => st.id === id);
        if (!live) return;
        live.points.push(pt);
        io.to(r.code).emit('draw:move', { id, pts: [pt], replaceEnd: false });
      }, cursor + (idx + 1) * stepMs);
      (r.botTimers ||= []).push(moveTimer);
    });

    cursor += rest.length * stepMs + profile.gapMs;
    if (cursor > 26000) break; // keep drawings snappy within turn timer
  }
}
