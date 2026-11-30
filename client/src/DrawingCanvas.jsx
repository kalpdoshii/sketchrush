import { useEffect, useRef } from 'react';
import { socket, getStrokes, subscribe, addStroke, extendStroke } from './socket.js';
const W = 1200, H = 900; // 4:3 on phone and TV, so shapes never distort

export default function DrawingCanvas({ brush, className = '', fit = false }) {
  const ref = useRef(), active = useRef(null);
  useEffect(() => {
    let frame = 0;
    const paint = () => {
      frame = 0;
      const c = ref.current.getContext('2d');
      c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
      c.lineCap = c.lineJoin = 'round';
      for (const s of getStrokes()) {
        if (!s.points.length) continue;
        c.strokeStyle = s.color; c.lineWidth = s.size * W; c.beginPath();
        c.moveTo(s.points[0][0] * W, s.points[0][1] * H);
        for (const [x, y] of s.points) c.lineTo(x * W, y * H);
        c.stroke();
      }
    };
    const queue = () => { frame ||= requestAnimationFrame(paint); };
    paint();
    const off = subscribe(queue);
    return () => { off(); cancelAnimationFrame(frame); };
  }, []);
  const point = e => {
    const b = ref.current.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height].map(v => Math.min(1, Math.max(0, v)));
  };
  const down = e => {
    if (!brush || active.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = { id: `${Date.now()}-${Math.random()}`, ...brush, points: [point(e)] };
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
