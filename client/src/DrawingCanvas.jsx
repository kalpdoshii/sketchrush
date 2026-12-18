import { useEffect, useRef } from 'react';
import { socket, getStrokes, subscribe, addStroke, extendStroke } from './socket.js';

const W = 1200, H = 900; // 4:3 on phone and TV, so shapes never distort

export const THEMES = {
  white: { bg: '#ffffff', glow: false },
  chalk: { bg: '#163024', glow: false },
  neon: { bg: '#09090b', glow: true },
};

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function floodFill(ctx, sx, sy, hex) {
  if (sx < 0 || sy < 0 || sx >= W || sy >= H) return;
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const [fr, fg, fb] = hexToRgb(hex);
  const idx0 = (sy * W + sx) * 4;
  const tr = d[idx0], tg = d[idx0 + 1], tb = d[idx0 + 2];
  if (Math.abs(tr - fr) <= 4 && Math.abs(tg - fg) <= 4 && Math.abs(tb - fb) <= 4) return;

  const tol = 40;
  const match = i =>
    Math.abs(d[i] - tr) <= tol &&
    Math.abs(d[i + 1] - tg) <= tol &&
    Math.abs(d[i + 2] - tb) <= tol;

  const visited = new Uint8Array(W * H);
  const stack = [sx, sy];
  while (stack.length) {
    const y = stack.pop();
    let x = stack.pop();
    let p = y * W + x;
    if (visited[p] || !match(p * 4)) continue;

    while (x > 0 && !visited[p - 1] && match((p - 1) * 4)) { x--; p--; }
    let spanUp = false, spanDown = false;
    while (x < W && !visited[p] && match(p * 4)) {
      visited[p] = 1;
      const i = p * 4;
      d[i] = fr; d[i + 1] = fg; d[i + 2] = fb; d[i + 3] = 255;

      if (y > 0) {
        const up = p - W;
        const upMatch = !visited[up] && match(up * 4);
        if (!spanUp && upMatch) { stack.push(x, y - 1); spanUp = true; }
        else if (spanUp && !upMatch) spanUp = false;
      }
      if (y < H - 1) {
        const dn = p + W;
        const dnMatch = !visited[dn] && match(dn * 4);
        if (!spanDown && dnMatch) { stack.push(x, y + 1); spanDown = true; }
        else if (spanDown && !dnMatch) spanDown = false;
      }
      x++; p++;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function drawStroke(c, s, maxPoints = Infinity, themeObj = THEMES.white) {
  if (s.type === 'fill') {
    c.shadowBlur = 0;
    floodFill(c, Math.round(s.x * W), Math.round(s.y * H), s.color);
    return;
  }
  if (s.type === 'stamp') {
    c.shadowBlur = 0;
    const sz = Math.round((s.size || 0.025) * W * 3.2);
    c.font = `${sz}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(s.emoji, s.x * W, s.y * H);
    if (s.mirror) c.fillText(s.emoji, (1 - s.x) * W, s.y * H);
    return;
  }
  if (!s.points?.length) return;
  const count = Math.min(s.points.length, maxPoints);
  if (count <= 0) return;
  const rainbow = s.color === 'rainbow';
  const isEraser = !rainbow && s.color.toLowerCase() === themeObj.bg;
  const isMarker = s.brushType === 'marker' && !isEraser;
  const isSpray = s.brushType === 'spray' && !isEraser;
  c.shadowBlur = themeObj.glow && !isEraser ? 16 : 0;
  c.globalAlpha = isMarker ? 0.35 : 1;
  c.lineWidth = isMarker ? s.size * W * 2.2 : s.size * W;

  const trace = mirrorX => {
    const mx = x => (mirrorX ? 1 - x : x) * W;
    const p0 = s.points[0];
    if (isSpray) {
      const rad = Math.max(8, s.size * W * 1.9);
      for (let i = 0; i < count; i++) {
        const px = mx(s.points[i][0]), py = s.points[i][1] * H;
        c.fillStyle = rainbow ? `hsl(${(i * 18) % 360}, 95%, 55%)` : s.color;
        for (let k = 0; k < 10; k++) {
          const a = ((i * 73 + k * 137) % 360) * (Math.PI / 180);
          const d = (((i * 31 + k * 59) % 100) / 100) * rad;
          c.fillRect(px + Math.cos(a) * d, py + Math.sin(a) * d, 2.5, 2.5);
        }
      }
      return;
    }
    if (s.shape && s.shape !== 'free') {
      const p1 = s.points[count - 1] || p0;
      const x0 = mx(p0[0]), y0 = p0[1] * H, x1 = mx(p1[0]), y1 = p1[1] * H;
      c.strokeStyle = rainbow ? '#fb923c' : s.color;
      c.shadowColor = c.strokeStyle;
      c.beginPath();
      if (s.shape === 'line') { c.moveTo(x0, y0); c.lineTo(x1, y1); }
      else if (s.shape === 'box') { c.rect(x0, y0, x1 - x0, y1 - y0); }
      else if (s.shape === 'circle') {
        c.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.max(1, Math.abs(x1 - x0) / 2), Math.max(1, Math.abs(y1 - y0) / 2), 0, 0, Math.PI * 2);
      }
      c.stroke();
      return;
    }
    if (rainbow) {
      if (count === 1) {
        c.strokeStyle = 'hsl(0, 95%, 55%)'; c.shadowColor = c.strokeStyle;
        c.beginPath(); c.moveTo(mx(p0[0]), p0[1] * H); c.lineTo(mx(p0[0]), p0[1] * H); c.stroke();
        return;
      }
      for (let i = 1; i < count; i++) {
        c.strokeStyle = `hsl(${(i * 12) % 360}, 95%, 55%)`;
        c.shadowColor = c.strokeStyle;
        c.beginPath();
        c.moveTo(mx(s.points[i - 1][0]), s.points[i - 1][1] * H);
        c.lineTo(mx(s.points[i][0]), s.points[i][1] * H);
        c.stroke();
      }
      return;
    }
    c.strokeStyle = s.color;
    c.shadowColor = s.color;
    c.beginPath();
    c.moveTo(mx(p0[0]), p0[1] * H);
    if (count === 1) {
      c.lineTo(mx(p0[0]), p0[1] * H);
    } else if (count === 2) {
      c.lineTo(mx(s.points[1][0]), s.points[1][1] * H);
    } else {
      for (let i = 1; i < count - 1; i++) {
        const x0 = mx(s.points[i][0]), y0 = s.points[i][1] * H;
        const x1 = mx(s.points[i + 1][0]), y1 = s.points[i + 1][1] * H;
        c.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      }
      const last = s.points[count - 1];
      c.lineTo(mx(last[0]), last[1] * H);
    }
    c.stroke();
  };
  trace(false);
  if (s.mirror) trace(true);
  c.globalAlpha = 1;
  c.shadowBlur = 0;
}

export function downloadDrawingPng(strokes, word, drawer, theme = 'white') {
  const themeObj = THEMES[theme] || THEMES.white;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H + 72;
  const c = canvas.getContext('2d');
  c.fillStyle = themeObj.bg; c.fillRect(0, 0, W, H);
  c.lineCap = c.lineJoin = 'round';
  for (const s of strokes) drawStroke(c, s, Infinity, themeObj);
  c.fillStyle = '#170b16'; c.fillRect(0, H, W, 72);
  c.fillStyle = '#fdba74'; c.font = 'bold 34px system-ui, sans-serif';
  c.fillText(`"${word}"`, 28, H + 47);
  c.fillStyle = '#fff7ed'; c.font = '24px system-ui, sans-serif'; c.textAlign = 'right';
  c.fillText(`drawn by ${drawer} • SketchRush`, W - 28, H + 45);
  const a = document.createElement('a');
  a.download = `sketchrush-${word.toLowerCase().replace(/\s+/g, '-')}.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
}

export function downloadCollagePng(gallery, ranked = []) {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H + 84;
  const c = canvas.getContext('2d');
  c.fillStyle = '#170b16'; c.fillRect(0, 0, canvas.width, canvas.height);
  const cw = W / 2 - 18, ch = H / 2 - 18;
  gallery.slice(0, 4).forEach((g, idx) => {
    const ox = (idx % 2) * (W / 2) + 12, oy = Math.floor(idx / 2) * (H / 2) + 12;
    const themeObj = THEMES[g.theme] || THEMES.white;
    c.save();
    c.beginPath(); c.rect(ox, oy, cw, ch); c.clip();
    c.fillStyle = themeObj.bg; c.fillRect(ox, oy, cw, ch);
    c.translate(ox, oy); c.scale(cw / W, ch / H);
    c.lineCap = c.lineJoin = 'round';
    for (const s of g.strokes || []) drawStroke(c, s, Infinity, themeObj);
    c.restore();
    c.fillStyle = 'rgba(0,0,0,0.65)'; c.fillRect(ox, oy + ch - 38, cw, 38);
    c.fillStyle = '#fdba74'; c.font = 'bold 20px system-ui, sans-serif';
    c.fillText(`"${g.word}" — ${g.drawer}`, ox + 12, oy + ch - 12);
  });
  const top = ranked.slice(0, 3).map((p, i) => `#${i + 1} ${p.name} (${p.score})`).join('   •   ');
  c.fillStyle = '#fff7ed'; c.font = 'bold 26px system-ui, sans-serif'; c.textAlign = 'center';
  c.fillText(`SketchRush Match Collage   |   ${top}`, W / 2, H + 52);
  const a = document.createElement('a');
  a.download = 'sketchrush-collage.png';
  a.href = canvas.toDataURL('image/png');
  a.click();
}

export function downloadReplayVideo(strokes = [], word = 'sketch', drawer = '', theme = 'white') {
  return new Promise(resolve => {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H + 72;
    if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      downloadDrawingPng(strokes, word, drawer, theme);
      return resolve(false);
    }
    const themeObj = THEMES[theme] || THEMES.white;
    const c = canvas.getContext('2d');
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
    const stream = canvas.captureStream(30);
    const rec = new MediaRecorder(stream, { mimeType: mime });
    const chunks = [];
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.download = `sketchrush-${word.toLowerCase().replace(/\s+/g, '-')}-replay.webm`;
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      resolve(true);
    };
    const totalOps = Math.max(1, strokes.reduce((sum, s) => sum + (s.type === 'fill' || s.type === 'stamp' ? 12 : s.points?.length || 0), 0));
    const duration = Math.min(4000, Math.max(1200, totalOps * 8));
    const start = performance.now();
    rec.start();
    const render = now => {
      const progress = Math.min(1, (now - start) / duration);
      let budget = Math.max(1, Math.floor(progress * totalOps));
      c.fillStyle = themeObj.bg; c.fillRect(0, 0, W, H);
      c.lineCap = c.lineJoin = 'round';
      for (const s of strokes) {
        if (budget <= 0) break;
        if (s.type === 'fill' || s.type === 'stamp') {
          if (budget >= 1) drawStroke(c, s, Infinity, themeObj);
          budget -= 12;
        } else {
          drawStroke(c, s, budget, themeObj);
          budget -= (s.points?.length || 0);
        }
      }
      c.fillStyle = '#170b16'; c.fillRect(0, H, W, 72);
      c.fillStyle = '#fdba74'; c.font = 'bold 34px system-ui, sans-serif'; c.textAlign = 'left';
      c.fillText(`"${word}"`, 28, H + 47);
      c.fillStyle = '#fff7ed'; c.font = '24px system-ui, sans-serif'; c.textAlign = 'right';
      c.fillText(`drawn by ${drawer} • SketchRush`, W - 28, H + 45);
      if (progress < 1) requestAnimationFrame(render);
      else setTimeout(() => rec.stop(), 350);
    };
    requestAnimationFrame(render);
  });
}

export function computeInkUsed(list) {
  let used = 0;
  for (const s of list) {
    if (s.type === 'fill') used += 0.35;
    else if (s.type === 'stamp') used += 0.2;
    else if (s.points?.length > 1) {
      for (let i = 1; i < s.points.length; i++) {
        const dx = s.points[i][0] - s.points[i - 1][0], dy = s.points[i][1] - s.points[i - 1][1];
        used += Math.hypot(dx, dy);
      }
    }
  }
  return used;
}

export default function DrawingCanvas({ brush, brushType = 'pen', theme = 'white', fillMode = false, eyedropper = false, onPickColor = null, mirror = false, shape = 'free', stamp = null, localRef = null, maxInk = null, onInkChange = null, oneLine = false, fog = false, flip = false, blind = false, replay = false, replaySpeed = 1, strokes: customStrokes = null, className = '', fit = false }) {
  const ref = useRef(), active = useRef(null);
  const themeObj = THEMES[theme] || THEMES.white;

  useEffect(() => {
    if (replay) {
      const list = customStrokes || getStrokes();
      const totalOps = list.reduce((sum, s) => sum + (s.type === 'fill' || s.type === 'stamp' ? 12 : s.points?.length || 0), 0);
      if (!totalOps) return;
      let raf = 0;
      const start = performance.now();
      const duration = Math.min(3500, Math.max(700, totalOps * 6)) / (replaySpeed || 1);

      const step = now => {
        const progress = Math.min(1, (now - start) / duration);
        let budget = Math.max(1, Math.floor(progress * totalOps));
        const c = ref.current?.getContext('2d');
        if (!c) return;
        c.fillStyle = themeObj.bg; c.fillRect(0, 0, W, H);
        c.lineCap = c.lineJoin = 'round';
        for (const s of list) {
          if (budget <= 0) break;
          if (s.type === 'fill' || s.type === 'stamp') {
            if (budget >= 1) drawStroke(c, s, Infinity, themeObj);
            budget -= 12;
          } else {
            const len = s.points?.length || 0;
            drawStroke(c, s, budget, themeObj);
            budget -= len;
          }
        }
        if (progress < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      return () => cancelAnimationFrame(raf);
    }
    if (customStrokes) {
      const c = ref.current?.getContext('2d');
      if (!c) return;
      c.fillStyle = themeObj.bg; c.fillRect(0, 0, W, H);
      c.lineCap = c.lineJoin = 'round';
      for (const s of customStrokes) drawStroke(c, s, Infinity, themeObj);
      return;
    }

    let frame = 0;
    const paint = () => {
      frame = 0;
      const c = ref.current?.getContext('2d');
      if (!c) return;
      c.fillStyle = themeObj.bg; c.fillRect(0, 0, W, H);
      c.lineCap = c.lineJoin = 'round';
      const list = localRef ? localRef.current : getStrokes();
      for (const s of list) drawStroke(c, s, Infinity, themeObj);
      if (fog) {
        const last = list.at(-1);
        const pt = last?.points?.at(-1) || (last?.x != null ? [last.x, last.y] : [0.5, 0.5]);
        const lx = pt[0] * W, ly = pt[1] * H;
        const grad = c.createRadialGradient(lx, ly, 85, lx, ly, 220);
        grad.addColorStop(0, 'rgba(12, 6, 16, 0)');
        grad.addColorStop(1, 'rgba(12, 6, 16, 0.94)');
        c.fillStyle = grad;
        c.fillRect(0, 0, W, H);
      }
      if (brush && mirror) {
        c.save();
        c.strokeStyle = theme === 'white' ? 'rgba(249, 115, 22, 0.35)' : 'rgba(251, 146, 60, 0.45)';
        c.lineWidth = 2;
        c.setLineDash([10, 10]);
        c.beginPath();
        c.moveTo(W / 2, 0);
        c.lineTo(W / 2, H);
        c.stroke();
        c.restore();
      }
      if (onInkChange && maxInk) onInkChange(Math.max(0, 1 - computeInkUsed(list) / maxInk));
    };
    const queue = () => { frame ||= requestAnimationFrame(paint); };
    paint();
    const off = subscribe(queue);
    return () => { off(); cancelAnimationFrame(frame); };
  }, [replay, replaySpeed, customStrokes, themeObj.bg, themeObj.glow, fog, maxInk, mirror, Boolean(brush), theme]);

  const point = e => {
    const b = ref.current.getBoundingClientRect();
    let x = (e.clientX - b.left) / b.width;
    let y = (e.clientY - b.top) / b.height;
    if (flip) { x = 1 - x; y = 1 - y; }
    return [x, y].map(v => Math.min(1, Math.max(0, v)));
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
        const c = ref.current?.getContext('2d');
        if (c) drawStroke(c, item, Infinity, themeObj);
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
    const pts = shape !== 'free' ? [[x, y], [x, y]] : [[x, y]];
    const s = { id: `${Date.now()}-${Math.random()}`, ...brush, mirror, shape, brushType, points: pts };
    active.current = { id: s.id, pointer: e.pointerId, shape };
    if (!pushLocal(s)) {
      socket.emit('draw:start', { ...brush, id: s.id, mirror, shape, brushType, pts: [...pts] });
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
        const c = ref.current?.getContext('2d');
        if (c) {
          c.fillStyle = themeObj.bg; c.fillRect(0, 0, W, H);
          c.lineCap = c.lineJoin = 'round';
          for (const st of localRef.current) drawStroke(c, st, Infinity, themeObj);
        }
      }
      return;
    }
    const data = { id: active.current.id, pts: [pt], replaceEnd };
    socket.emit('draw:move', data); extendStroke(data);
  };

  const up = e => { if (active.current?.pointer === e.pointerId) active.current = null; };

  return <canvas ref={ref} width={W} height={H} onPointerDown={down} onPointerMove={move}
    onPointerUp={up} onPointerCancel={up}
    className={`block ${fit ? 'max-h-full max-w-full w-auto h-auto aspect-4/3 bg-white rounded-2xl shadow-2xl' : 'aspect-4/3 bg-white rounded-2xl'} ${flip ? 'rotate-180' : ''} ${blind ? 'opacity-10' : ''} ${className}`} style={{ touchAction: 'none' }} />;
}
