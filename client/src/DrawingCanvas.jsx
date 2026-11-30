import { useEffect, useRef } from 'react';
import { socket, getStrokes, subscribe, addStroke, extendStroke } from './socket.js';

const W = 1200, H = 900; // 4:3 on phone and TV, so shapes never distort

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

function drawStroke(c, s, maxPoints = Infinity) {
  if (s.type === 'fill') {
    floodFill(c, Math.round(s.x * W), Math.round(s.y * H), s.color);
    return;
  }
  if (!s.points?.length) return;
  const count = Math.min(s.points.length, maxPoints);
  if (count <= 0) return;
  c.strokeStyle = s.color;
  c.lineWidth = s.size * W;
  c.beginPath();
  c.moveTo(s.points[0][0] * W, s.points[0][1] * H);
  for (let i = 0; i < count; i++) c.lineTo(s.points[i][0] * W, s.points[i][1] * H);
  c.stroke();
}

export default function DrawingCanvas({ brush, fillMode = false, replay = false, className = '', fit = false }) {
  const ref = useRef(), active = useRef(null);

  useEffect(() => {
    if (replay) {
      const list = getStrokes();
      const totalOps = list.reduce((sum, s) => sum + (s.type === 'fill' ? 12 : s.points?.length || 0), 0);
      if (!totalOps) return;
      let raf = 0;
      const start = performance.now();
      const duration = Math.min(2800, Math.max(900, totalOps * 6));

      const step = now => {
        const progress = Math.min(1, (now - start) / duration);
        let budget = Math.max(1, Math.floor(progress * totalOps));
        const c = ref.current?.getContext('2d');
        if (!c) return;
        c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
        c.lineCap = c.lineJoin = 'round';
        for (const s of list) {
          if (budget <= 0) break;
          if (s.type === 'fill') {
            if (budget >= 1) drawStroke(c, s);
            budget -= 12;
          } else {
            const len = s.points?.length || 0;
            drawStroke(c, s, budget);
            budget -= len;
          }
        }
        if (progress < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      return () => cancelAnimationFrame(raf);
    }

    let frame = 0;
    const paint = () => {
      frame = 0;
      const c = ref.current?.getContext('2d');
      if (!c) return;
      c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
      c.lineCap = c.lineJoin = 'round';
      for (const s of getStrokes()) drawStroke(c, s);
    };
    const queue = () => { frame ||= requestAnimationFrame(paint); };
    paint();
    const off = subscribe(queue);
    return () => { off(); cancelAnimationFrame(frame); };
  }, [replay]);

  const point = e => {
    const b = ref.current.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height].map(v => Math.min(1, Math.max(0, v)));
  };

  const down = e => {
    if (!brush || active.current) return;
    const [x, y] = point(e);
    if (fillMode) {
      const f = { id: `${Date.now()}-${Math.random()}`, type: 'fill', color: brush.color, x, y };
      socket.emit('draw:fill', f);
      addStroke(f);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = { id: `${Date.now()}-${Math.random()}`, ...brush, points: [[x, y]] };
    active.current = { id: s.id, pointer: e.pointerId };
    socket.emit('draw:start', { ...brush, id: s.id, pts: [...s.points] });
    addStroke(s);
  };

  const move = e => {
    if (active.current?.pointer !== e.pointerId) return;
    const data = { id: active.current.id, pts: [point(e)] };
    socket.emit('draw:move', data); extendStroke(data);
  };

  const up = e => { if (active.current?.pointer === e.pointerId) active.current = null; };

  return <canvas ref={ref} width={W} height={H} onPointerDown={down} onPointerMove={move}
    onPointerUp={up} onPointerCancel={up}
    className={`block ${fit ? 'max-h-full max-w-full w-auto h-auto aspect-[4/3] bg-white rounded-2xl shadow-2xl' : 'aspect-[4/3] bg-white rounded-2xl'} ${className}`} style={{ touchAction: 'none' }} />;
}
