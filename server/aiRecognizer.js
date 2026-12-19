import { BUILTIN_SKETCHES, getQuickDrawTemplates } from './botDraw.js';

/**
 * Local, zero-dependency drawing recognition engine.
 *
 * IMPORTANT: By default this uses a deterministic HEURISTIC TEMPLATE MATCHER
 * over geometric stroke descriptors (NOT a neural network / deep ML model).
 * A real ML model adapter (e.g. TF.js / Quick, Draw! CNN) can be plugged in
 * via registerMlAdapter() without modifying any callers.
 */
const DEFAULT_MIN_CONFIDENCE = 0.42;
const FEATURE_WEIGHTS = [1.4, 1.3, 1.2, 1.1, 1.0, 0.7, 0.7, 0.9, 0.9, 0.8];

let templates = null;
let mlAdapter = null;

export function registerMlAdapter(fn) {
  mlAdapter = typeof fn === 'function' ? fn : null;
}

function normalizePoints(strokes) {
  const pts = [];
  for (const s of strokes) {
    if (!s) continue;
    const raw = Array.isArray(s) && Array.isArray(s[1]) ? s[1] : s.points;
    if (!Array.isArray(raw)) continue;
    for (const q of raw) {
      if (Array.isArray(q) && q.length === 2 && Number.isFinite(q[0]) && Number.isFinite(q[1])) {
        pts.push(q);
      }
    }
  }
  return pts;
}

export function extractFeatures(strokes = []) {
  const valid = strokes.filter(s => {
    if (!s) return false;
    if (s.type === 'fill' || s.type === 'stamp') return false;
    const raw = Array.isArray(s) && Array.isArray(s[1]) ? s[1] : s.points;
    return Array.isArray(raw) && raw.length >= 2;
  });
  const pts = normalizePoints(valid);
  if (pts.length < 2) return null;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  let sumX = 0, sumY = 0, closed = 0;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    sumX += x;
    sumY += y;
  }

  const w = Math.max(0.01, maxX - minX);
  const h = Math.max(0.01, maxY - minY);
  const cx = sumX / pts.length;
  const cy = sumY / pts.length;

  let leftCount = 0, topCount = 0;
  for (const [x, y] of pts) {
    if (x <= cx) leftCount++;
    if (y <= cy) topCount++;
  }
  for (const s of valid) {
    const raw = Array.isArray(s) && Array.isArray(s[1]) ? s[1] : s.points;
    const a = raw[0], b = raw[raw.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= 0.14) closed++;
  }

  const aspect = Math.min(2, w / h) / 2; // 0..1
  const strokeNorm = Math.min(1, valid.length / 10);
  const closedRatio = closed / valid.length;
  const hSymmetry = 1 - Math.abs(leftCount / pts.length - 0.5) * 2;
  const vSymmetry = 1 - Math.abs(topCount / pts.length - 0.5) * 2;
  const centerX = cx;
  const centerY = cy;
  const spreadX = Math.min(1, w);
  const spreadY = Math.min(1, h);
  const pointDensity = Math.min(1, pts.length / 80);

  return [aspect, strokeNorm, closedRatio, hSymmetry, vSymmetry, centerX, centerY, spreadX, spreadY, pointDensity];
}

function buildTemplates() {
  if (templates) return templates;
  const list = [];
  for (const [label, raw] of Object.entries(BUILTIN_SKETCHES)) {
    const features = extractFeatures(raw);
    if (features) list.push({ label, features });
  }
  const qd = getQuickDrawTemplates();
  for (const [label, raw] of Object.entries(qd)) {
    if (list.some(t => t.label === label)) continue;
    const wrapped = raw.map(points => ({ points }));
    const features = extractFeatures(wrapped);
    if (features) list.push({ label, features });
  }
  templates = list;
  return templates;
}

function similarity(a, b) {
  let sum = 0;
  let wSum = 0;
  for (let i = 0; i < FEATURE_WEIGHTS.length; i++) {
    const w = FEATURE_WEIGHTS[i];
    const diff = a[i] - b[i];
    sum += w * diff * diff;
    wSum += w;
  }
  const dist = Math.sqrt(sum / wSum);
  return Math.max(0, Math.min(1, 1 - dist * 1.35));
}

export async function recognizeDrawing(strokes, { topK = 3, minConfidence = DEFAULT_MIN_CONFIDENCE } = {}) {
  const started = performance.now();
  if (!Array.isArray(strokes) || !strokes.length) {
    return {
      engine: mlAdapter ? 'custom-ml-adapter' : 'heuristic-template-matcher',
      isML: Boolean(mlAdapter),
      predictions: [],
      elapsedMs: Number((performance.now() - started).toFixed(2)),
    };
  }

  if (mlAdapter) {
    try {
      const mlResult = await mlAdapter(strokes, { topK, minConfidence });
      if (Array.isArray(mlResult)) {
        return {
          engine: 'custom-ml-adapter',
          isML: true,
          predictions: mlResult
            .filter(p => p && typeof p.label === 'string' && Number.isFinite(p.confidence) && p.confidence >= minConfidence)
            .slice(0, topK),
          elapsedMs: Number((performance.now() - started).toFixed(2)),
        };
      }
    } catch {
      // Graceful fallback to local heuristic template matcher
    }
  }

  const features = extractFeatures(strokes);
  if (!features) {
    return {
      engine: 'heuristic-template-matcher',
      isML: false,
      predictions: [],
      elapsedMs: Number((performance.now() - started).toFixed(2)),
    };
  }

  const ranked = buildTemplates()
    .map(t => ({ label: t.label, confidence: Number(similarity(features, t.features).toFixed(3)) }))
    .filter(p => p.confidence >= minConfidence)
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, topK);

  return {
    engine: 'heuristic-template-matcher',
    isML: false,
    predictions: ranked,
    elapsedMs: Number((performance.now() - started).toFixed(2)),
  };
}
