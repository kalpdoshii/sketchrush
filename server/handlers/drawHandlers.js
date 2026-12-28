import { randomInt } from 'crypto';
import {
  ALLOWED_BRUSH_TYPES,
  ALLOWED_SHAPES,
  ALLOWED_STAMPS,
  ALLOWED_THEMES,
  ROOM_LIMITS,
} from '../config.js';
import { cleanId, cleanPoints, validateColor } from '../validation.js';

export function registerDrawHandlers({ socket, on, ctx, engine }) {
  const drawer = () => {
    const [r, p] = ctx();
    if (!p) return null;
    if (r.phase === 'WAITING') return r;
    return r.phase === 'DRAWING' && (p.id === r.drawerId || p.id === r.coDrawerId) ? r : null;
  };

  on('draw:start', ({ id, color, size, pts, mirror, shape, brushType }) => {
    const r = drawer();
    const [, p] = ctx();
    const strokeId = cleanId(id);
    const col = validateColor(color, true);
    if (!r || !strokeId || !col || r.strokes.length >= ROOM_LIMITS.MAX_STROKES_PER_ROOM) return;
    const sh = ALLOWED_SHAPES.has(shape) ? shape : 'free';
    const bt = ALLOWED_BRUSH_TYPES.has(brushType) ? brushType : 'pen';
    const s = {
      id: strokeId,
      color: col,
      size: Math.min(0.08, Math.max(0.002, +size || 0.01)),
      mirror: Boolean(mirror),
      shape: sh,
      brushType: bt,
      points: cleanPoints(pts),
      ...(r.phase === 'WAITING' ? { by: p?.name } : {}),
    };
    r.strokes.push(s);
    r.redoStrokes = [];
    socket.to(r.code).emit('draw:start', s);
    if (r.phase === 'WAITING') engine.sync(r);
  });

  on('draw:move', ({ id, pts, replaceEnd }) => {
    const r = drawer();
    const strokeId = cleanId(id);
    const s = strokeId ? r?.strokes.find(st => st.id === strokeId) : null;
    if (!s || s.points.length > ROOM_LIMITS.MAX_POINTS_PER_STROKE) return;
    const clean = cleanPoints(pts);
    if (!clean.length) return;
    if (replaceEnd && s.shape && s.shape !== 'free') {
      if (s.points.length > 1) s.points[1] = clean[0];
      else s.points.push(clean[0]);
    } else {
      s.points.push(...clean);
    }
    socket.to(r.code).emit('draw:move', { id: strokeId, pts: clean, replaceEnd: Boolean(replaceEnd) });
  });

  on('draw:stamp', ({ id, emoji, size, x, y, mirror }) => {
    const r = drawer();
    const [, p] = ctx();
    const strokeId = cleanId(id);
    if (!r || !strokeId || r.strokes.length >= ROOM_LIMITS.MAX_STROKES_PER_ROOM || !ALLOWED_STAMPS.has(emoji)) return;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const st = {
      id: strokeId,
      type: 'stamp',
      emoji,
      size: Math.min(0.08, Math.max(0.005, +size || 0.02)),
      mirror: Boolean(mirror),
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y)),
      ...(r.phase === 'WAITING' ? { by: p?.name } : {}),
    };
    r.strokes.push(st);
    r.redoStrokes = [];
    socket.to(r.code).emit('draw:stamp', st);
    if (r.phase === 'WAITING') engine.sync(r);
  });

  on('draw:fill', ({ id, color, x, y }) => {
    const r = drawer();
    const [, p] = ctx();
    const strokeId = cleanId(id);
    const col = validateColor(color, false);
    if (!r || !strokeId || !col || r.strokes.length >= ROOM_LIMITS.MAX_STROKES_PER_ROOM) return;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const f = {
      id: strokeId,
      type: 'fill',
      color: col,
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y)),
      ...(r.phase === 'WAITING' ? { by: p?.name } : {}),
    };
    r.strokes.push(f);
    r.redoStrokes = [];
    socket.to(r.code).emit('draw:fill', f);
    if (r.phase === 'WAITING') engine.sync(r);
  });

  on('draw:theme', ({ theme }) => {
    const r = drawer();
    if (r && r.phase === 'DRAWING' && ALLOWED_THEMES.has(theme)) {
      r.theme = theme;
      engine.sync(r);
    }
  });

  on('hint:reveal', () => {
    const r = drawer();
    if (!r || r.phase !== 'DRAWING' || r.drawerHintUsed) return;
    const unrevealed = [...r.word].map((c, i) => (c !== ' ' && !r.hints.has(i) ? i : -1)).filter(i => i >= 0);
    if (!unrevealed.length) return;
    r.hints.add(unrevealed[randomInt(unrevealed.length)]);
    r.drawerHintUsed = true;
    engine.sync(r);
  });

  on('draw:undo', () => {
    const r = drawer();
    if (r?.strokes.length) {
      r.redoStrokes ||= [];
      r.redoStrokes.push(r.strokes.pop());
      engine.strokesOut(r);
      if (r.phase === 'WAITING') engine.sync(r);
    }
  });

  on('draw:redo', () => {
    const r = drawer();
    if (r?.redoStrokes?.length) {
      r.strokes.push(r.redoStrokes.pop());
      engine.strokesOut(r);
      if (r.phase === 'WAITING') engine.sync(r);
    }
  });

  on('draw:clear', () => {
    const r = drawer();
    if (r) {
      r.strokes = [];
      r.redoStrokes = [];
      engine.strokesOut(r);
      if (r.phase === 'WAITING') engine.sync(r);
    }
  });
}
