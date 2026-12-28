import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { dirname, isAbsolute, join, resolve } from 'path';
import { getAsyncDb } from './db.js';

const DEFAULT_BASE_DIR = import.meta.dirname;
const FASTEST_GUESS_KEY = 'fastest_guess';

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

// Legacy local JSON store preserved for compatibility when async DB is not initialized.
const defaultStore = createHallOfFameStore(resolveHallOfFamePath());

// Async DB-backed cache (populated explicitly by loadHallOfFameFromDb during Stage 3 startup).
let dbCache = { topScores: [], fastestGuess: null };
let dbLoaded = false;
let pendingScores = [];
let pendingFastest = null;

function formatFromRows(scoreRows, fastestRow) {
  return {
    topScores: scoreRows.map(r => ({
      name: r.player_name,
      score: Number(r.score),
      date: Number(r.played_at),
    })),
    fastestGuess: fastestRow
      ? {
          name: fastestRow.player_name,
          ms: Number(fastestRow.value_ms),
          secs: fastestRow.secs_label,
        }
      : null,
  };
}

export async function loadHallOfFameFromDb() {
  const db = getAsyncDb();
  if (!db) return getHallOfFame();

  const scoreRows = await db.all(
    `
      SELECT player_name, score, played_at
      FROM hall_of_fame_scores
      ORDER BY score DESC, played_at ASC
      LIMIT 5
    `
  );
  const fastestRow = await db.get(
    'SELECT player_name, value_ms, secs_label FROM hall_of_fame_records WHERE key = ?',
    [FASTEST_GUESS_KEY]
  );

  dbCache = formatFromRows(scoreRows, fastestRow);
  dbLoaded = true;
  return dbCache;
}

export function getHallOfFame() {
  return dbLoaded ? dbCache : defaultStore.getHallOfFame();
}

export function recordWinnerScore(name, score) {
  if (!name || score <= 0) return;
  const entry = { name: String(name), score: Number(score), date: Date.now() };
  pendingScores.push(entry);
  if (!dbLoaded) {
    defaultStore.recordWinnerScore(entry.name, entry.score);
  }
}

export function recordFastestGuess(fastest) {
  if (!fastest || !Number.isFinite(fastest.ms)) return;
  const candidate = {
    name: String(fastest.name || ''),
    ms: Number(fastest.ms),
    secs: (Number(fastest.ms) / 1000).toFixed(1),
  };
  if (!pendingFastest || candidate.ms < pendingFastest.ms) {
    pendingFastest = candidate;
  }
  if (!dbLoaded) {
    defaultStore.recordFastestGuess(fastest);
  }
}

export async function saveHallOfFame() {
  const db = getAsyncDb();
  if (!db) {
    pendingScores = [];
    pendingFastest = null;
    return defaultStore.saveHallOfFame();
  }

  const scoresToSave = pendingScores;
  const fastestToSave = pendingFastest;
  pendingScores = [];
  pendingFastest = null;

  // Persist atomically and update cache ONLY after DB transaction commits.
  const refreshed = await db.transaction(async tx => {
    for (const entry of scoresToSave) {
      await tx.run(
        'INSERT OR IGNORE INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)',
        [entry.name, entry.score, entry.date]
      );
    }

    if (fastestToSave) {
      // Conditional upsert guarantees a slower record can never overwrite a faster one.
      await tx.run(
        `
          INSERT INTO hall_of_fame_records (key, player_name, value_ms, secs_label, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET
            player_name = excluded.player_name,
            value_ms = excluded.value_ms,
            secs_label = excluded.secs_label,
            updated_at = excluded.updated_at
          WHERE excluded.value_ms < hall_of_fame_records.value_ms
        `,
        [FASTEST_GUESS_KEY, fastestToSave.name, fastestToSave.ms, fastestToSave.secs, Date.now()]
      );
    }

    const scoreRows = await tx.all(
      `
        SELECT player_name, score, played_at
        FROM hall_of_fame_scores
        ORDER BY score DESC, played_at ASC
        LIMIT 5
      `
    );
    const fastestRow = await tx.get(
      'SELECT player_name, value_ms, secs_label FROM hall_of_fame_records WHERE key = ?',
      [FASTEST_GUESS_KEY]
    );
    return formatFromRows(scoreRows, fastestRow);
  });

  dbCache = refreshed;
  dbLoaded = true;
  return true;
}
