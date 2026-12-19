import { useEffect, useRef } from 'react';
import { socket, getStrokes, subscribe, addStroke, extendStroke } from './socket.js';
import { H, THEMES, W, computeInkUsed, drawGuides, drawStroke } from './canvas/renderer.js';

export { THEMES, computeInkUsed };
export { downloadDrawingPng, downloadCollagePng, downloadReplayVideo } from './canvas/export.js';

function ensureBaseCanvas(baseRef) {
  if (!baseRef.current) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    baseRef.current = c;
  }
  return baseRef.current;
}

export default function DrawingCanvas({
  brush,
  brushType = 'pen',
  theme = 'white',
  fillMode = false,
  eyedropper = false,
  onPickColor = null,
  mirror = false,
  grid = false,
  shape = 'free',
  stamp = null,
  localRef = null,
  maxInk = null,
  onInkChange = null,
  oneLine = false,
  fog = false,
  flip = false,
  blind = false,
  replay = false,
  replaySpeed = 1,
  strokes: customStrokes = null,
  className = '',
  fit = false,
}) {
  const ref = useRef();
  const baseRef = useRef(null);
  const cacheRef = useRef({ themeBg: null, ids: [] });
  const active = useRef(null);
  const themeObj = THEMES[theme] || THEMES.white;

  // Release offscreen buffer on unmount
  useEffect(() => () => {
    if (baseRef.current) {
      baseRef.current.width = 0;
      baseRef.current.height = 0;
      baseRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (replay) {
      const list = customStrokes || getStrokes();
      const totalOps = list.reduce((sum, s) => sum + (s.type === 'fill' || s.type === 'stamp' ? 12 : s.points?.length || 0), 0);
      if (!totalOps) return;

      const base = ensureBaseCanvas(baseRef);
      const bc = base.getContext('2d');
      bc.fillStyle = themeObj.bg;
      bc.fillRect(0, 0, W, H);
      let committed = 0;
      let raf = 0;
      const start = performance.now();
      const duration = Math.min(3500, Math.max(700, totalOps * 6)) / (replaySpeed || 1);

      const step = now => {
        const progress = Math.min(1, (now - start) / duration);
        let budget = Math.max(1, Math.floor(progress * totalOps));
        const c = ref.current?.getContext('2d');
        if (!c) return;

        while (committed < list.length) {
          const s = list[committed];
          const cost = s.type === 'fill' || s.type === 'stamp' ? 12 : s.points?.length || 0;
          if (budget >= cost) {
            drawStroke(bc, s, Infinity, themeObj);
            committed++;
            budget -= cost;
          } else {
            break;
          }
        }

        c.drawImage(base, 0, 0);
        if (committed < list.length && budget > 0) {
          drawStroke(c, list[committed], budget, themeObj);
        }
        if (progress < 1) raf = requestAnimationFrame(step);
      };

      raf = requestAnimationFrame(step);
      return () => cancelAnimationFrame(raf);
    }

    if (customStrokes) {
      const c = ref.current?.getContext('2d');
      if (!c) return;
      c.fillStyle = themeObj.bg;
      c.fillRect(0, 0, W, H);
      for (const s of customStrokes) drawStroke(c, s, Infinity, themeObj);
      return;
    }

    let frame = 0;
    const paint = () => {
      frame = 0;
      const c = ref.current?.getContext('2d');
      if (!c) return;

      const list = localRef ? localRef.current : getStrokes();
      const base = ensureBaseCanvas(baseRef);
      const bc = base.getContext('2d');
      const cache = cacheRef.current;

      // Commit everything except a trailing live stroke so fills & old strokes stay cached.
      const last = list.at(-1);
      const keepLastLive = Boolean(last && last.type !== 'fill' && last.type !== 'stamp');
      const commitEnd = keepLastLive ? list.length - 1 : list.length;

      let valid = cache.themeBg === themeObj.bg && cache.ids.length <= commitEnd;
      if (valid) {
        for (let i = 0; i < cache.ids.length; i++) {
          if (list[i]?.id !== cache.ids[i]) {
            valid = false;
            break;
          }
        }
      }

      if (!valid) {
        bc.fillStyle = themeObj.bg;
        bc.fillRect(0, 0, W, H);
        cache.themeBg = themeObj.bg;
        cache.ids = [];
      }

      // Incrementally draw only newly committed strokes/fills into the offscreen base bitmap.
      for (let i = cache.ids.length; i < commitEnd; i++) {
        drawStroke(bc, list[i], Infinity, themeObj);
        cache.ids.push(list[i].id);
      }

      // Fast composite: copy cached bitmap and paint only the active trailing stroke.
      c.drawImage(base, 0, 0);
      if (keepLastLive && last) {
        drawStroke(c, last, Infinity, themeObj);
      }

      if (fog) {
        const pt = last?.points?.at(-1) || (last?.x != null ? [last.x, last.y] : [0.5, 0.5]);
        const lx = pt[0] * W;
        const ly = pt[1] * H;
        const grad = c.createRadialGradient(lx, ly, 85, lx, ly, 220);
        grad.addColorStop(0, 'rgba(12, 6, 16, 0)');
        grad.addColorStop(1, 'rgba(12, 6, 16, 0.94)');
        c.fillStyle = grad;
        c.fillRect(0, 0, W, H);
      }

      if (brush) {
        drawGuides(c, { mirror, grid, theme });
      }

      if (onInkChange && maxInk) onInkChange(Math.max(0, 1 - computeInkUsed(list) / maxInk));
    };

    const queue = () => { frame ||= requestAnimationFrame(paint); };
    paint();
    const off = subscribe(queue);
    return () => { off(); cancelAnimationFrame(frame); };
  }, [replay, replaySpeed, customStrokes, themeObj.bg, themeObj.glow, fog, maxInk, mirror, grid, Boolean(brush), theme]);

  const point = e => {
    const b = ref.current.getBoundingClientRect();
    let x = (e.clientX - b.left) / b.width;
    let y = (e.clientY - b.top) / b.height;
    if (flip) { x = 1 - x; y = 1 - y; }
    return [x, y].map(v => Math.min(1, Math.max(0, v)));
  };

  const paintLocalDirect = () => {
    const c = ref.current?.getContext('2d');
    if (!c || !localRef) return;
    const list = localRef.current;
    const base = ensureBaseCanvas(baseRef);
    const bc = base.getContext('2d');
    const cache = cacheRef.current;
    const last = list.at(-1);
    const keepLastLive = Boolean(last && last.type !== 'fill' && last.type !== 'stamp');
    const commitEnd = keepLastLive ? list.length - 1 : list.length;

    let valid = cache.themeBg === themeObj.bg && cache.ids.length <= commitEnd;
    if (valid) {
      for (let i = 0; i < cache.ids.length; i++) {
        if (list[i]?.id !== cache.ids[i]) { valid = false; break; }
      }
    }
    if (!valid) {
      bc.fillStyle = themeObj.bg;
      bc.fillRect(0, 0, W, H);
      cache.themeBg = themeObj.bg;
      cache.ids = [];
    }
    for (let i = cache.ids.length; i < commitEnd; i++) {
      drawStroke(bc, list[i], Infinity, themeObj);
      cache.ids.push(list[i].id);
    }
    c.drawImage(base, 0, 0);
    if (keepLastLive && last) drawStroke(c, last, Infinity, themeObj);
    if (brush) drawGuides(c, { mirror, grid, theme });
  };

  const down = e => {
    if (!brush || active.current) return;
    const [x, y] = point(e);
    if (eyedropper && onPickColor) {
      const c = ref.current?.getContext('2d');
      if (c) {
        const [r, g, b] = c.getImageData(Math.min(W - 1, Math.round(x * W)), Math.min(H - 1, Math.round(y * H)), 1, 1).data;
        const hex = '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
        onPickColor(hex);
      }
      return;
    }
    if (maxInk && !localRef && computeInkUsed(getStrokes()) >= maxInk) return;
    if (oneLine && !localRef && getStrokes().length >= 1) return;

    const pushLocal = item => {
      if (localRef) {
        localRef.current.push(item);
        paintLocalDirect();
        return true;
      }
      return false;
    };

    if (stamp) {
      const st = { id: `${Date.now()}-${Math.random()}`, type: 'stamp', emoji: stamp, size: brush.size, mirror, x, y };
      if (!pushLocal(st)) { socket.emit('draw:stamp', st); addStroke(st); }
      return;
    }
    if (fillMode) {
      const col = brush.color === 'rainbow' ? '#fb923c' : brush.color;
      const f = { id: `${Date.now()}-${Math.random()}`, type: 'fill', color: col, x, y };
      if (!pushLocal(f)) { socket.emit('draw:fill', f); addStroke(f); }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    // Gentle stylus pressure support for pen input devices
    const pressureScale = e.pointerType === 'pen' && e.pressure > 0 ? (0.65 + e.pressure * 0.7) : 1;
    const effectiveSize = Math.min(0.08, Math.max(0.002, brush.size * pressureScale));
    const pts = shape !== 'free' ? [[x, y], [x, y]] : [[x, y]];
    const s = { id: `${Date.now()}-${Math.random()}`, color: brush.color, size: effectiveSize, mirror, shape, brushType, points: pts };
    active.current = { id: s.id, pointer: e.pointerId, shape };
    if (!pushLocal(s)) {
      socket.emit('draw:start', { id: s.id, color: s.color, size: s.size, mirror, shape, brushType, pts: [...pts] });
      addStroke(s);
    }
  };

  const move = e => {
    if (active.current?.pointer !== e.pointerId) return;
    if (maxInk && !localRef && computeInkUsed(getStrokes()) >= maxInk) { active.current = null; return; }
    const replaceEnd = active.current.shape !== 'free';
    const pt = point(e);
    if (localRef) {
      const s = localRef.current.find(x => x.id === active.current.id);
      if (s) {
        if (replaceEnd && s.points.length > 1) s.points[1] = pt;
        else s.points.push(pt);
        paintLocalDirect();
      }
      return;
    }
    const data = { id: active.current.id, pts: [pt], replaceEnd };
    socket.emit('draw:move', data);
    extendStroke(data);
  };

  const up = e => { if (active.current?.pointer === e.pointerId) active.current = null; };

  return (
    <canvas
      ref={ref}
      width={W}
      height={H}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      className={`block ${fit ? 'max-h-full max-w-full w-auto h-auto aspect-4/3 bg-white rounded-2xl shadow-2xl' : 'aspect-4/3 bg-white rounded-2xl'} ${flip ? 'rotate-180' : ''} ${blind ? 'opacity-10' : ''} ${className}`}
      style={{ touchAction: 'none' }}
    />
  );
}
