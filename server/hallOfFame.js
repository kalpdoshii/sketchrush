import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { dirname, isAbsolute, join, resolve } from 'path';

const DEFAULT_BASE_DIR = import.meta.dirname;

/**
 * Resolves the Hall of Fame JSON path without importing database internals.
 * Precedence:
 *   1. Non-empty HALL_OF_FAME_PATH (absolute preserved; relative resolved against server/)
 *   2. Directory of non-empty DB_PATH + 'halloffame.json'
 *   3. Default server/halloffame.json
 */
export function resolveHallOfFamePath(env = process.env, baseDir = DEFAULT_BASE_DIR) {
  const explicit = typeof env?.HALL_OF_FAME_PATH === 'string' ? env.HALL_OF_FAME_PATH.trim() : '';
  if (explicit) return isAbsolute(explicit) ? explicit : resolve(baseDir, explicit);

  const dbPath = typeof env?.DB_PATH === 'string' ? env.DB_PATH.trim() : '';
  if (dbPath) {
    const resolvedDb = isAbsolute(dbPath) ? dbPath : resolve(baseDir, dbPath);
    return join(dirname(resolvedDb), 'halloffame.json');
  }

  return join(baseDir, 'halloffame.json');
}

export function createHallOfFameStore(filePath) {
  let hallOfFame = { topScores: [], fastestGuess: null };
  let loadFailed = false;

  try {
    const text = readFileSync(filePath, 'utf8');
    const raw = JSON.parse(text);
    if (raw && typeof raw === 'object' && Array.isArray(raw.topScores)) {
      hallOfFame = raw;
    } else {
      loadFailed = true;
      console.warn('[hallOfFame] Existing file has unexpected structure; preserving file without overwriting.');
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      loadFailed = true;
      console.warn('[hallOfFame] Failed to parse existing file; preserving file without overwriting.');
    }
  }

  function getHallOfFame() {
    return hallOfFame;
  }

  function saveHallOfFame() {
    if (loadFailed) return false;
    try {
      mkdirSync(dirname(filePath), { recursive: true });
      const tmpPath = `${filePath}.${process.pid}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(hallOfFame, null, 2), { mode: 0o600 });
      renameSync(tmpPath, filePath);
      return true;
    } catch {
      return false;
    }
  }

  function recordWinnerScore(name, score) {
    if (!name || score <= 0) return;
    hallOfFame.topScores = [...hallOfFame.topScores, { name, score, date: Date.now() }]
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  }

  function recordFastestGuess(fastest) {
    if (!fastest || !Number.isFinite(fastest.ms)) return;
    if (!hallOfFame.fastestGuess || fastest.ms < hallOfFame.fastestGuess.ms) {
      hallOfFame.fastestGuess = {
        name: fastest.name,
        ms: fastest.ms,
        secs: (fastest.ms / 1000).toFixed(1),
      };
    }
  }

  return {
    filePath,
    getHallOfFame,
    saveHallOfFame,
    recordWinnerScore,
    recordFastestGuess,
  };
}

const defaultStore = createHallOfFameStore(resolveHallOfFamePath());

export function getHallOfFame() {
  return defaultStore.getHallOfFame();
}

export function saveHallOfFame() {
  return defaultStore.saveHallOfFame();
}

export function recordWinnerScore(name, score) {
  return defaultStore.recordWinnerScore(name, score);
}

export function recordFastestGuess(fastest) {
  return defaultStore.recordFastestGuess(fastest);
}
