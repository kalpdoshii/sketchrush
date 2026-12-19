export const W = 1200;
export const H = 900; // 4:3 on phone and TV so shapes never distort

export const THEMES = {
  white: { bg: '#ffffff', glow: false },
  chalk: { bg: '#163024', glow: false },
  neon: { bg: '#09090b', glow: true },
};

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hashSeed(str = '') {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function floodFill(ctx, sx, sy, hex) {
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

function traceShape(c, shape, x0, y0, x1, y1) {
  c.beginPath();
  if (shape === 'line') {
    c.moveTo(x0, y0);
    c.lineTo(x1, y1);
  } else if (shape === 'box') {
    c.rect(x0, y0, x1 - x0, y1 - y0);
  } else if (shape === 'circle') {
    c.ellipse(
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      Math.max(1, Math.abs(x1 - x0) / 2),
      Math.max(1, Math.abs(y1 - y0) / 2),
      0, 0, Math.PI * 2
    );
  } else if (shape === 'triangle') {
    const midX = (x0 + x1) / 2;
    c.moveTo(midX, y0);
    c.lineTo(x1, y1);
    c.lineTo(x0, y1);
    c.closePath();
  } else if (shape === 'star') {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const rx = Math.max(4, Math.abs(x1 - x0) / 2);
    const ry = Math.max(4, Math.abs(y1 - y0) / 2);
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const scale = i % 2 === 0 ? 1 : 0.44;
      const px = cx + Math.cos(a) * rx * scale;
      const py = cy + Math.sin(a) * ry * scale;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
  } else if (shape === 'arrow') {
    const angle = Math.atan2(y1 - y0, x1 - x0);
    const headLen = Math.max(14, Math.min(48, Math.hypot(x1 - x0, y1 - y0) * 0.28));
    c.moveTo(x0, y0);
    c.lineTo(x1, y1);
    c.moveTo(x1, y1);
    c.lineTo(x1 - headLen * Math.cos(angle - Math.PI / 6), y1 - headLen * Math.sin(angle - Math.PI / 6));
    c.moveTo(x1, y1);
    c.lineTo(x1 - headLen * Math.cos(angle + Math.PI / 6), y1 - headLen * Math.sin(angle + Math.PI / 6));
  }
  c.stroke();
}

export function drawStroke(c, s, maxPoints = Infinity, themeObj = THEMES.white, { onFill } = {}) {
  if (s.type === 'fill') {
    c.shadowBlur = 0;
    if (onFill) onFill();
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
  const strokeSeed = hashSeed(s.id || '');

  c.lineCap = c.lineJoin = 'round';
  c.shadowBlur = themeObj.glow && !isEraser ? 16 : 0;
  c.globalAlpha = isMarker ? 0.35 : 1;
  c.lineWidth = isMarker ? s.size * W * 2.2 : s.size * W;

  const trace = mirrorX => {
    const mx = x => (mirrorX ? 1 - x : x) * W;
    const p0 = s.points[0];

    if (isSpray) {
      const rad = Math.max(8, s.size * W * 2.0);
      const dotSize = Math.max(2, s.size * W * 0.14);
      for (let i = 0; i < count; i++) {
        const px = mx(s.points[i][0]);
        const py = s.points[i][1] * H;
        c.fillStyle = rainbow ? `hsl(${(i * 18) % 360}, 95%, 55%)` : s.color;
        for (let k = 0; k < 12; k++) {
          const r1 = ((strokeSeed + i * 73 + k * 137) % 360) * (Math.PI / 180);
          const r2 = Math.sqrt((((strokeSeed + i * 31 + k * 59) % 100) / 100)) * rad;
          c.fillRect(px + Math.cos(r1) * r2, py + Math.sin(r1) * r2, dotSize, dotSize);
        }
      }
      return;
    }

    if (s.shape && s.shape !== 'free') {
      const p1 = s.points[count - 1] || p0;
      c.strokeStyle = rainbow ? '#fb923c' : s.color;
      c.shadowColor = c.strokeStyle;
      traceShape(c, s.shape, mx(p0[0]), p0[1] * H, mx(p1[0]), p1[1] * H);
      return;
    }

    if (rainbow) {
      if (count === 1) {
        c.strokeStyle = 'hsl(0, 95%, 55%)';
        c.shadowColor = c.strokeStyle;
        c.beginPath();
        c.moveTo(mx(p0[0]), p0[1] * H);
        c.lineTo(mx(p0[0]), p0[1] * H);
        c.stroke();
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

export function drawGuides(c, { mirror = false, grid = false, theme = 'white' } = {}) {
  if (!mirror && !grid) return;
  c.save();
  if (grid) {
    c.strokeStyle = theme === 'white' ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.08)';
    c.lineWidth = 1.5;
    for (let x = 1; x < 8; x++) {
      const px = (x / 8) * W;
      c.beginPath(); c.moveTo(px, 0); c.lineTo(px, H); c.stroke();
    }
    for (let y = 1; y < 6; y++) {
      const py = (y / 6) * H;
      c.beginPath(); c.moveTo(0, py); c.lineTo(W, py); c.stroke();
    }
  }
  if (mirror) {
    c.strokeStyle = theme === 'white' ? 'rgba(249, 115, 22, 0.35)' : 'rgba(251, 146, 60, 0.45)';
    c.lineWidth = 2;
    c.setLineDash([10, 10]);
    c.beginPath(); c.moveTo(W / 2, 0); c.lineTo(W / 2, H); c.stroke();
  }
  c.restore();
}

export function computeInkUsed(list) {
  let used = 0;
  for (const s of list) {
    if (s.type === 'fill') used += 0.35;
    else if (s.type === 'stamp') used += 0.2;
    else if (s.points?.length > 1) {
      for (let i = 1; i < s.points.length; i++) {
        const dx = s.points[i][0] - s.points[i - 1][0];
        const dy = s.points[i][1] - s.points[i - 1][1];
        used += Math.hypot(dx, dy);
      }
    }
  }
  return used;
}
