import { H, THEMES, W, drawStroke } from './renderer.js';

export function downloadDrawingPng(strokes, word, drawer, theme = 'white') {
  const themeObj = THEMES[theme] || THEMES.white;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H + 72;
  const c = canvas.getContext('2d');
  c.fillStyle = themeObj.bg;
  c.fillRect(0, 0, W, H);
  for (const s of strokes) drawStroke(c, s, Infinity, themeObj);
  c.fillStyle = '#170b16';
  c.fillRect(0, H, W, 72);
  c.fillStyle = '#fdba74';
  c.font = 'bold 34px system-ui, sans-serif';
  c.fillText(`"${word}"`, 28, H + 47);
  c.fillStyle = '#fff7ed';
  c.font = '24px system-ui, sans-serif';
  c.textAlign = 'right';
  c.fillText(`drawn by ${drawer} • SketchRush`, W - 28, H + 45);
  const a = document.createElement('a');
  a.download = `sketchrush-${word.toLowerCase().replace(/\s+/g, '-')}.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
  canvas.width = 0;
  canvas.height = 0;
}

export function downloadCollagePng(gallery, ranked = []) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H + 84;
  const c = canvas.getContext('2d');
  c.fillStyle = '#170b16';
  c.fillRect(0, 0, canvas.width, canvas.height);
  const cw = W / 2 - 18;
  const ch = H / 2 - 18;
  gallery.slice(0, 4).forEach((g, idx) => {
    const ox = (idx % 2) * (W / 2) + 12;
    const oy = Math.floor(idx / 2) * (H / 2) + 12;
    const themeObj = THEMES[g.theme] || THEMES.white;
    c.save();
    c.beginPath();
    c.rect(ox, oy, cw, ch);
    c.clip();
    c.fillStyle = themeObj.bg;
    c.fillRect(ox, oy, cw, ch);
    c.translate(ox, oy);
    c.scale(cw / W, ch / H);
    for (const s of g.strokes || []) drawStroke(c, s, Infinity, themeObj);
    c.restore();
    c.fillStyle = 'rgba(0,0,0,0.65)';
    c.fillRect(ox, oy + ch - 38, cw, 38);
    c.fillStyle = '#fdba74';
    c.font = 'bold 20px system-ui, sans-serif';
    c.fillText(`"${g.word}" — ${g.drawer}`, ox + 12, oy + ch - 12);
  });
  const top = ranked.slice(0, 3).map((p, i) => `#${i + 1} ${p.name} (${p.score})`).join('   •   ');
  c.fillStyle = '#fff7ed';
  c.font = 'bold 26px system-ui, sans-serif';
  c.textAlign = 'center';
  c.fillText(`SketchRush Match Collage   |   ${top}`, W / 2, H + 52);
  const a = document.createElement('a');
  a.download = 'sketchrush-collage.png';
  a.href = canvas.toDataURL('image/png');
  a.click();
  canvas.width = 0;
  canvas.height = 0;
}

export function downloadReplayVideo(strokes = [], word = 'sketch', drawer = '', theme = 'white') {
  return new Promise(resolve => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H + 72;
    if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      downloadDrawingPng(strokes, word, drawer, theme);
      return resolve(false);
    }
    const base = document.createElement('canvas');
    base.width = W;
    base.height = H;
    const bc = base.getContext('2d');
    const themeObj = THEMES[theme] || THEMES.white;
    bc.fillStyle = themeObj.bg;
    bc.fillRect(0, 0, W, H);
    let committed = 0;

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
      base.width = 0; base.height = 0;
      canvas.width = 0; canvas.height = 0;
      resolve(true);
    };
    const totalOps = Math.max(1, strokes.reduce((sum, s) => sum + (s.type === 'fill' || s.type === 'stamp' ? 12 : s.points?.length || 0), 0));
    const duration = Math.min(4000, Math.max(1200, totalOps * 8));
    const start = performance.now();
    rec.start();
    const render = now => {
      const progress = Math.min(1, (now - start) / duration);
      let budget = Math.max(1, Math.floor(progress * totalOps));
      // Commit completed strokes/fills into the offscreen base canvas ONCE.
      while (committed < strokes.length) {
        const s = strokes[committed];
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
      if (committed < strokes.length && budget > 0) {
        drawStroke(c, strokes[committed], budget, themeObj);
      }
      c.fillStyle = '#170b16';
      c.fillRect(0, H, W, 72);
      c.fillStyle = '#fdba74';
      c.font = 'bold 34px system-ui, sans-serif';
      c.textAlign = 'left';
      c.fillText(`"${word}"`, 28, H + 47);
      c.fillStyle = '#fff7ed';
      c.font = '24px system-ui, sans-serif';
      c.textAlign = 'right';
      c.fillText(`drawn by ${drawer} • SketchRush`, W - 28, H + 45);
      if (progress < 1) requestAnimationFrame(render);
      else setTimeout(() => rec.stop(), 350);
    };
    requestAnimationFrame(render);
  });
}
