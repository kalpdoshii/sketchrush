import { randomBytes, timingSafeEqual } from 'crypto';
import {
  ALLOWED_BRUSH_TYPES,
  ALLOWED_SHAPES,
  ALLOWED_STAMPS,
  ROOM_LIMITS,
  SYNONYMS,
} from './config.js';

export const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
export const ROOM_CODE_RE = /^[A-Z]{4}$/;

export const norm = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
export const squash = s => norm(s).replace(/[^a-z0-9]/g, '');

export function isSynonymMatch(a, b) {
  return SYNONYMS.some(group => group.includes(a) && group.includes(b));
}

export function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export function generateSessionToken() {
  return randomBytes(24).toString('base64url');
}

export function verifySessionToken(expected, provided) {
  if (typeof expected !== 'string' || typeof provided !== 'string') return false;
  if (!expected.length || expected.length !== provided.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
  } catch {
    return false;
  }
}

export function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function cleanRoomCode(code) {
  if (typeof code !== 'string') return '';
  const up = code.trim().toUpperCase();
  return ROOM_CODE_RE.test(up) ? up : '';
}

export function cleanName(name) {
  if (typeof name !== 'string') return '';
  return name.trim().replace(/\s+/g, ' ').slice(0, 14);
}

export function cleanWord(word) {
  if (typeof word !== 'string') return '';
  return word.trim().replace(/\s+/g, ' ').slice(0, 24);
}

export function cleanId(id) {
  if (typeof id !== 'string' && typeof id !== 'number') return '';
  const s = String(id).trim();
  return s.length > 0 && s.length <= 64 ? s : '';
}

export function cleanPoints(arr, maxPoints = 100) {
  if (!Array.isArray(arr)) return [];
  return arr
    .slice(0, maxPoints)
    .filter(q => Array.isArray(q) && q.length === 2 && q.every(v => typeof v === 'number' && Number.isFinite(v)))
    .map(([x, y]) => [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))]);
}

export function validateColor(color, allowRainbow = false) {
  if (typeof color !== 'string') return null;
  if (allowRainbow && color === 'rainbow') return 'rainbow';
  return HEX_COLOR_RE.test(color) ? color : null;
}

const RELAY_STROKE_KEYS = new Set(['id', 'type', 'color', 'size', 'shape', 'brushType', 'points', 'mirror', 'emoji', 'x', 'y']);

/**
 * Deeply validates a single stroke/fill/stamp item from relay:draw.
 * Rejects malformed, oversized, or unexpected fields.
 */
export function validateRelayStroke(item) {
  if (!isPlainObject(item)) return null;
  for (const key of Object.keys(item)) {
    if (!RELAY_STROKE_KEYS.has(key)) return null;
  }
  const id = item.id !== undefined ? cleanId(item.id) : 'relay';
  if (!id) return null;

  if (item.type === 'stamp') {
    if (!ALLOWED_STAMPS.has(item.emoji)) return null;
    if (typeof item.x !== 'number' || !Number.isFinite(item.x) || item.x < 0 || item.x > 1) return null;
    if (typeof item.y !== 'number' || !Number.isFinite(item.y) || item.y < 0 || item.y > 1) return null;
    const size = typeof item.size === 'number' && Number.isFinite(item.size)
      ? Math.min(0.08, Math.max(0.005, item.size))
      : 0.02;
    return { id, type: 'stamp', emoji: item.emoji, size, mirror: Boolean(item.mirror), x: item.x, y: item.y };
  }

  if (item.type === 'fill') {
    const color = validateColor(item.color, false);
    if (!color) return null;
    if (typeof item.x !== 'number' || !Number.isFinite(item.x) || item.x < 0 || item.x > 1) return null;
    if (typeof item.y !== 'number' || !Number.isFinite(item.y) || item.y < 0 || item.y > 1) return null;
    return { id, type: 'fill', color, x: item.x, y: item.y };
  }

  if (item.type !== undefined) return null;

  const color = validateColor(item.color, true);
  if (!color) return null;
  if (typeof item.size !== 'number' || !Number.isFinite(item.size) || item.size < 0.002 || item.size > 0.08) return null;
  const shape = item.shape === undefined ? 'free' : item.shape;
  const brushType = item.brushType === undefined ? 'pen' : item.brushType;
  if (!ALLOWED_SHAPES.has(shape) || !ALLOWED_BRUSH_TYPES.has(brushType)) return null;
  if (!Array.isArray(item.points) || item.points.length < 1 || item.points.length > ROOM_LIMITS.MAX_POINTS_PER_STROKE) return null;

  const pts = [];
  for (const q of item.points) {
    if (!Array.isArray(q) || q.length !== 2) return null;
    const [x, y] = q;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    pts.push([x, y]);
  }

  return { id, color, size: item.size, mirror: Boolean(item.mirror), shape, brushType, points: pts };
}

/**
 * Validates an entire relay:draw strokes array.
 * Returns { ok: true, strokes } or { ok: false, error }.
 */
export function validateRelayPayload(rawStrokes) {
  if (!Array.isArray(rawStrokes)) return { ok: false, error: 'Drawing payload must be an array.' };
  if (rawStrokes.length > ROOM_LIMITS.MAX_RELAY_STROKES) {
    return { ok: false, error: `Too many strokes (max ${ROOM_LIMITS.MAX_RELAY_STROKES}).` };
  }
  const clean = [];
  for (const item of rawStrokes) {
    const valid = validateRelayStroke(item);
    if (!valid) return { ok: false, error: 'Invalid drawing stroke payload.' };
    clean.push(valid);
  }
  return { ok: true, strokes: clean };
}
