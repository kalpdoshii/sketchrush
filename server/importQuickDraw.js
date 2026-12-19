// Usage: node importQuickDraw.js cat dog house sun tree
// Downloads 1 simplified drawing per category from Google Quick, Draw!
// and saves normalized [0..1] strokes into server/quickdraw.json.
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';

const OUT = join(import.meta.dirname, 'quickdraw.json');
const DEFAULT_CATS = ['cat', 'dog', 'house', 'sun', 'tree', 'car', 'fish', 'star', 'apple', 'pizza', 'bicycle', 'umbrella', 'flower', 'clock', 'guitar', 'boat', 'butterfly', 'rainbow', 'cake', 'crown'];
const cats = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_CATS;

let db = {};
if (existsSync(OUT)) {
  try { db = JSON.parse(readFileSync(OUT, 'utf8')) || {}; } catch {}
}

function normalizeQuickDraw(rawStrokes) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [xs, ys] of rawStrokes) {
    for (const x of xs) { if (x < minX) minX = x; if (x > maxX) maxX = x; }
    for (const y of ys) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const scale = 0.72 / Math.max(w, h);
  const ox = 0.5 - (w * scale) / 2;
  const oy = 0.5 - (h * scale) / 2;
  return rawStrokes.map(([xs, ys]) =>
    xs.map((x, i) => [
      Number((ox + (x - minX) * scale).toFixed(4)),
      Number((oy + (ys[i] - minY) * scale).toFixed(4)),
    ])
  );
}

for (const cat of cats) {
  const url = `https://storage.googleapis.com/quickdraw_dataset/full/simplified/${encodeURIComponent(cat)}.ndjson`;
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-16384' } });
    if (!res.ok) { console.log(`Skip ${cat}: HTTP ${res.status}`); continue; }
    const text = await res.text();
    const lines = text.split('\n').filter(Boolean);
    const parsed = lines.map(l => { try { return JSON.parse(l); } catch { return null; } }).find(d => d?.recognized && d.drawing?.length);
    if (!parsed) { console.log(`Skip ${cat}: no complete drawing in chunk`); continue; }
    db[cat.toLowerCase()] = normalizeQuickDraw(parsed.drawing);
    console.log(`Imported ${cat} (${db[cat.toLowerCase()].length} strokes)`);
  } catch (e) {
    console.log(`Failed ${cat}: ${e.message}`);
  }
}

writeFileSync(OUT, JSON.stringify(db, null, 2));
console.log(`Saved ${Object.keys(db).length} categories to ${OUT}`);
