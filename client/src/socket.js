import { io } from 'socket.io-client';
import { useEffect, useState } from 'react';

// Stroke store lives outside React so no stroke is missed before a canvas mounts.
let strokes = [];
const subs = new Set();
const changed = () => subs.forEach(f => f());
export function resolveSocketConfig(rawUrl) {
  const cleaned = typeof rawUrl === 'string' ? rawUrl.trim().replace(/\/+$/, '') : '';
  return {
    url: cleaned || undefined, // undefined => same-origin (works with Vite proxy in dev & reverse proxy in prod)
    options: { withCredentials: true },
  };
}

const { url: SERVER_URL, options: SOCKET_OPTIONS } = resolveSocketConfig(import.meta.env.VITE_SERVER_URL);
export const socket = io(SERVER_URL, SOCKET_OPTIONS);

export const getStrokes = () => strokes;
export const subscribe = f => { subs.add(f); return () => subs.delete(f); };
export const addStroke = s => { strokes.push(s); changed(); };
export const extendStroke = ({ id, pts, replaceEnd }) => {
  const s = strokes.find(x => x.id === id);
  if (!s || !pts?.length) return;
  if (replaceEnd && s.points.length > 1) s.points[1] = pts[0];
  else s.points.push(...pts);
  changed();
};
socket.on('draw:sync', s => { strokes = s; changed(); });
socket.on('draw:start', addStroke);
socket.on('draw:move', extendStroke);
socket.on('draw:fill', addStroke);
socket.on('draw:stamp', addStroke);

export function useGame() {
  const [state, set] = useState(null);
  useEffect(() => {
    const f = s => set({ ...s, deadline: Date.now() + s.timeLeft });
    socket.on('state:sync', f);
    return () => socket.off('state:sync', f);
  }, []);
  return [state, set];
}
export function useSeconds(deadline = 0) {
  const [now, set] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => set(Date.now()), 250); return () => clearInterval(t); }, []);
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
// Runs now (if connected) and again after every reconnect.
export function useOnConnect(fn, deps) {
  useEffect(() => {
    socket.on('connect', fn); if (socket.connected) fn();
    return () => socket.off('connect', fn);
  }, deps);
}
// Milliseconds left until `deadline`, refreshed every `step` ms (drives smooth progress bars).
export function useMsLeft(deadline = 0, step = 100) {
  const [now, set] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => set(Date.now()), step); return () => clearInterval(t); }, [step]);
  return Math.max(0, deadline - now);
}
