import { EASY, MEDIUM } from './words.js';
import { BUILTIN_SKETCHES } from './botDraw.js';
import { extractFeatures } from './aiRecognizer.js';

export const MODE_REGISTRY = {
  classic: {
    id: 'classic',
    label: 'Classic',
    minPlayers: 2,
    estDuration: '3–6 min',
    description: 'Draw and guess. Simple, speedy party fun.',
    isNew: false,
  },
  speed: {
    id: 'speed',
    label: 'Speed Draw',
    minPlayers: 2,
    estDuration: '2–3 min',
    description: 'Short 25s drawing turns with fast early-guess bonuses.',
    isNew: false,
  },
  blind: {
    id: 'blind',
    label: 'Blind Artist',
    minPlayers: 2,
    estDuration: '3–5 min',
    description: 'Draw without seeing your own canvas while everyone watches on TV!',
    isNew: true,
  },
  copycat: {
    id: 'copycat',
    label: 'Copycat',
    minPlayers: 2,
    estDuration: '1 min',
    description: 'Memorize a reference drawing for 5s, then recreate it from memory.',
    isNew: true,
  },
  royale: {
    id: 'royale',
    label: 'Battle Royale',
    minPlayers: 3,
    estDuration: '3–5 min',
    description: 'Lowest scorer is eliminated each round until one champion remains!',
    isNew: true,
  },
  chaos: {
    id: 'chaos',
    label: 'Party Chaos',
    minPlayers: 2,
    estDuration: '4–6 min',
    description: 'Prank sabotages + Guess the Fake (Undercover Spy) twists.',
    isNew: false,
  },
  team: {
    id: 'team',
    label: 'Team Co-Op',
    minPlayers: 2,
    estDuration: '4–6 min',
    description: 'Blaze vs Frost with shared co-drawer turns.',
    isNew: false,
  },
  relay: {
    id: 'relay',
    label: 'Relay',
    minPlayers: 2,
    estDuration: '2–3 min',
    description: 'Draw, rotate, guess, and laugh at the reveal chains.',
    isNew: false,
  },
};

function dateKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic daily challenge using UTC YYYY-MM-DD seed.
 * Zero accounts or cloud infrastructure required.
 */
export function getDailyChallenge(date = new Date()) {
  const key = dateKey(date);
  const pool = [...EASY, ...MEDIUM];
  const idx = hashStr(`sketchrush-daily-${key}`) % pool.length;
  return {
    date: key,
    word: pool[idx],
    seed: idx,
  };
}

export function pickCopycatReference() {
  const keys = Object.keys(BUILTIN_SKETCHES);
  const label = keys[Math.floor(Math.random() * keys.length)];
  const strokes = BUILTIN_SKETCHES[label].map(([color, points], i) => ({
    id: `ref-${i}`,
    color,
    size: 0.018,
    shape: 'free',
    brushType: 'pen',
    points,
  }));
  return { label, strokes };
}

/**
 * Heuristic geometric similarity score (0..500 pts) between reference and player strokes.
 * Clearly NOT ML image understanding — compares normalized stroke descriptors
 * (aspect ratio, stroke count, closure, symmetry, center of mass, spread, density).
 */
export function scoreCopycatSimilarity(refStrokes, playerStrokes) {
  if (!Array.isArray(playerStrokes) || !playerStrokes.length) {
    return { similarity: 0, points: 0, method: 'heuristic-geometry' };
  }
  const fRef = extractFeatures(refStrokes);
  const fPl = extractFeatures(playerStrokes);
  if (!fRef || !fPl) {
    return { similarity: 0, points: 0, method: 'heuristic-geometry' };
  }
  const weights = [1.4, 1.3, 1.2, 1.1, 1.0, 0.7, 0.7, 0.9, 0.9, 0.8];
  let sum = 0;
  let wSum = 0;
  for (let i = 0; i < weights.length; i++) {
    const diff = fRef[i] - fPl[i];
    sum += weights[i] * diff * diff;
    wSum += weights[i];
  }
  const dist = Math.sqrt(sum / wSum);
  const similarity = Math.max(0, Math.min(1, 1 - dist * 1.35));
  const points = Math.round(similarity * 500);
  return {
    similarity: Number((similarity * 100).toFixed(1)),
    points,
    method: 'heuristic-geometry',
  };
}
