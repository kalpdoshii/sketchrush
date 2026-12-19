import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

const HOF_FILE = join(import.meta.dirname, 'halloffame.json');

let hallOfFame = { topScores: [], fastestGuess: null };

try {
  const raw = JSON.parse(readFileSync(HOF_FILE, 'utf8'));
  if (raw && Array.isArray(raw.topScores)) hallOfFame = raw;
} catch {}

export function getHallOfFame() {
  return hallOfFame;
}

export function saveHallOfFame() {
  try {
    writeFileSync(HOF_FILE, JSON.stringify(hallOfFame, null, 2));
  } catch {}
}

export function recordWinnerScore(name, score) {
  if (!name || score <= 0) return;
  hallOfFame.topScores = [...hallOfFame.topScores, { name, score, date: Date.now() }]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

export function recordFastestGuess(fastest) {
  if (!fastest || !Number.isFinite(fastest.ms)) return;
  if (!hallOfFame.fastestGuess || fastest.ms < hallOfFame.fastestGuess.ms) {
    hallOfFame.fastestGuess = {
      name: fastest.name,
      ms: fastest.ms,
      secs: (fastest.ms / 1000).toFixed(1),
    };
  }
}
