import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'fs';
import { dirname, join } from 'path';

export const ACHIEVEMENT_CATALOG = [
  { id: 'first_match', title: 'First Match', description: 'Complete your first SketchRush match.', xp_reward: 25, icon: '🎮' },
  { id: 'first_win', title: 'First Win', description: 'Win your first match.', xp_reward: 50, icon: '🏆' },
  { id: 'perfect_guess', title: 'Sharpshooter', description: 'Guess 3+ words right in a single match.', xp_reward: 40, icon: '🎯' },
  { id: 'speed_demon', title: 'Speed Demon', description: 'Nail a lightning-fast guess in under 8s.', xp_reward: 50, icon: '⚡' },
  { id: 'artist', title: 'Artist', description: 'Earn drawing points in a match.', xp_reward: 35, icon: '🎨' },
  { id: 'social_butterfly', title: 'Social Butterfly', description: 'Add your first friend.', xp_reward: 40, icon: '🦋' },
  { id: 'game_explorer', title: 'Game Explorer', description: 'Play in a special game mode.', xp_reward: 35, icon: '🧭' },
  { id: 'comeback_champ', title: 'Comeback Champion', description: 'Win a match with 1000+ points.', xp_reward: 75, icon: '🚀' },
  { id: 'royale_champ', title: 'Royale Champion', description: 'Win a Battle Royale match.', xp_reward: 100, icon: '⚔️' },
  { id: 'copycat_master', title: 'Copycat Master', description: 'Score 400+ in a Copycat Challenge.', xp_reward: 60, icon: '🪞' },
  { id: 'daily_challenger', title: 'Daily Challenger', description: 'Complete a Daily Drawing Challenge.', xp_reward: 50, icon: '📅' },
];

const MIGRATIONS = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        password_hash TEXT,
        is_guest INTEGER NOT NULL DEFAULT 1,
        avatar INTEGER NOT NULL DEFAULT 0,
        frame TEXT NOT NULL DEFAULT 'none',
        bio TEXT NOT NULL DEFAULT '',
        privacy TEXT NOT NULL DEFAULT 'public',
        xp INTEGER NOT NULL DEFAULT 0,
        level INTEGER NOT NULL DEFAULT 1,
        matches_played INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        correct_guesses INTEGER NOT NULL DEFAULT 0,
        avg_guess_ms INTEGER NOT NULL DEFAULT 0,
        favourite_mode TEXT NOT NULL DEFAULT 'classic',
        daily_streak INTEGER NOT NULL DEFAULT 0,
        last_daily_date TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_users_xp ON users(xp DESC, wins DESC);
      CREATE INDEX IF NOT EXISTS idx_users_wins ON users(wins DESC, xp DESC);

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        mode TEXT NOT NULL,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        winner_user_id TEXT,
        player_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_matches_created ON matches(created_at DESC);

      CREATE TABLE IF NOT EXISTS match_players (
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        display_name TEXT NOT NULL,
        score INTEGER NOT NULL DEFAULT 0,
        placement INTEGER NOT NULL DEFAULT 1,
        correct_guesses INTEGER NOT NULL DEFAULT 0,
        xp_earned INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (match_id, user_id),
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_match_players_user ON match_players(user_id);

      CREATE TABLE IF NOT EXISTS achievements (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        xp_reward INTEGER NOT NULL DEFAULT 25,
        icon TEXT NOT NULL DEFAULT '🏅'
      );

      CREATE TABLE IF NOT EXISTS user_achievements (
        user_id TEXT NOT NULL,
        achievement_id TEXT NOT NULL,
        unlocked_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, achievement_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (achievement_id) REFERENCES achievements(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS friendships (
        requester_id TEXT NOT NULL,
        addressee_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (requester_id, addressee_id),
        FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (addressee_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON friendships(addressee_id, status);

      CREATE TABLE IF NOT EXISTS blocks (
        blocker_id TEXT NOT NULL,
        blocked_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (blocker_id, blocked_id),
        FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL,
        reported_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (reported_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS daily_claims (
        user_id TEXT NOT NULL,
        challenge_date TEXT NOT NULL,
        word TEXT NOT NULL,
        xp_earned INTEGER NOT NULL DEFAULT 75,
        claimed_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, challenge_date),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS tournaments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        creator_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        winner_id TEXT,
        bracket_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS tournament_entries (
        tournament_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        seed INTEGER NOT NULL DEFAULT 0,
        eliminated INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (tournament_id, user_id),
        FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `,
  },
  {
    version: 2,
    sql: `
      CREATE TABLE IF NOT EXISTS chase_matches (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        map_version TEXT NOT NULL,
        player_count INTEGER NOT NULL,
        winner_role TEXT NOT NULL,
        end_reason TEXT NOT NULL,
        rounds_played INTEGER NOT NULL DEFAULT 1,
        max_rounds INTEGER NOT NULL DEFAULT 12,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        config_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chase_matches_created ON chase_matches(created_at DESC);

      CREATE TABLE IF NOT EXISTS chase_match_players (
        match_id TEXT NOT NULL,
        user_id TEXT,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL,
        captured_fugitive INTEGER NOT NULL DEFAULT 0,
        moves_made INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (match_id, display_name),
        FOREIGN KEY (match_id) REFERENCES chase_matches(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chase_match_players_user ON chase_match_players(user_id);
    `,
  },
  {
    version: 3,
    sql: `
      CREATE TABLE IF NOT EXISTS hall_of_fame_scores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        player_name TEXT NOT NULL,
        score INTEGER NOT NULL,
        played_at INTEGER NOT NULL,
        UNIQUE(player_name, score, played_at)
      );
      CREATE INDEX IF NOT EXISTS idx_hof_scores_desc
        ON hall_of_fame_scores(score DESC, played_at ASC);

      CREATE TABLE IF NOT EXISTS hall_of_fame_records (
        key TEXT PRIMARY KEY,
        player_name TEXT NOT NULL,
        value_ms INTEGER NOT NULL,
        secs_label TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
];

let instance = null;

export function initDatabase(customPath) {
  const dbPath = customPath || process.env.DB_PATH || join(import.meta.dirname, 'sketchrush.db');
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);

  const applied = new Set(db.prepare('SELECT version FROM schema_migrations').all().map(r => r.version));
  for (const m of MIGRATIONS) {
    if (!applied.has(m.version)) {
      db.exec('BEGIN;');
      try {
        db.exec(m.sql);
        db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(m.version, Date.now());
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    }
  }

  const upsertAch = db.prepare(`
    INSERT INTO achievements (id, title, description, xp_reward, icon)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      description = excluded.description,
      xp_reward = excluded.xp_reward,
      icon = excluded.icon
  `);
  for (const a of ACHIEVEMENT_CATALOG) {
    upsertAch.run(a.id, a.title, a.description, a.xp_reward, a.icon);
  }

  instance = db;
  return db;
}

export function getDb() {
  if (!instance) {
    try {
      initDatabase();
    } catch (err) {
      console.warn('[db] SQLite unavailable — continuing without persistence:', err?.message || err);
      return null;
    }
  }
  return instance;
}

export function closeDatabase() {
  if (instance) {
    try { instance.close(); } catch {}
    instance = null;
  }
}

// ---------------------------------------------------------------------------
// Stage 1 Async Database Adapter (transitional coexistence with sync API above)
// ---------------------------------------------------------------------------

const REMOTE_LIBSQL_RE = /^(?:libsql|https?|wss?):\/\//i;

export function resolveDatabaseConfig(env = process.env, { customPath } = {}) {
  if (customPath) {
    return { driver: 'sqlite', path: customPath };
  }

  const tursoUrl = typeof env?.TURSO_DATABASE_URL === 'string' ? env.TURSO_DATABASE_URL.trim() : '';
  if (tursoUrl) {
    const authToken = typeof env?.TURSO_AUTH_TOKEN === 'string' ? env.TURSO_AUTH_TOKEN.trim() : '';
    if (REMOTE_LIBSQL_RE.test(tursoUrl) && !authToken) {
      throw new Error('TURSO_AUTH_TOKEN is required when using a remote TURSO_DATABASE_URL.');
    }
    return { driver: 'libsql', url: tursoUrl, authToken: authToken || undefined };
  }

  const dbPath = typeof env?.DB_PATH === 'string' ? env.DB_PATH.trim() : '';
  if (env?.NODE_ENV === 'production' && !dbPath) {
    throw new Error('DB_PATH must be explicitly configured in production when TURSO_DATABASE_URL is not set.');
  }

  return { driver: 'sqlite', path: dbPath || join(import.meta.dirname, 'sketchrush.db') };
}

function normalizeStatement(stmt) {
  if (typeof stmt === 'string') return { sql: stmt, args: [] };
  return { sql: stmt.sql, args: Array.isArray(stmt.args) ? stmt.args : [] };
}

function splitSqlStatements(sql) {
  return String(sql)
    .split(';')
    .map(s => s.trim())
    .filter(Boolean);
}

export function createSqliteAsyncAdapter(db) {
  let closed = false;
  let opChain = Promise.resolve();

  const assertOpen = () => {
    if (closed) throw new Error('Database adapter is closed.');
  };

  // Single FIFO queue for ALL top-level operations (reads, writes, batches, transactions)
  // so no standalone call can interleave with an active async transaction on this single connection.
  // tx.* methods inside transaction(callback) execute directly against db and never re-enter opChain.
  const enqueue = fn => {
    const next = opChain.then(fn);
    opChain = next.catch(() => {});
    return next;
  };

  function get(sql, args = []) {
    return enqueue(() => {
      assertOpen();
      return db.prepare(sql).get(...args);
    });
  }

  function all(sql, args = []) {
    return enqueue(() => {
      assertOpen();
      return db.prepare(sql).all(...args);
    });
  }

  function run(sql, args = []) {
    return enqueue(() => {
      assertOpen();
      const res = db.prepare(sql).run(...args);
      return {
        changes: Number(res?.changes ?? 0),
        lastInsertRowid: res?.lastInsertRowid,
      };
    });
  }

  function batch(statements = [], mode = 'write') {
    const list = statements.map(normalizeStatement);
    return enqueue(() => {
      assertOpen();
      if (list.length === 0) return [];
      const useTx = mode === 'write' || mode === 'deferred';
      if (!useTx) {
        return list.map(s => {
          const res = db.prepare(s.sql).run(...s.args);
          return { changes: Number(res?.changes ?? 0), lastInsertRowid: res?.lastInsertRowid };
        });
      }
      db.exec('BEGIN;');
      try {
        const results = list.map(s => {
          const res = db.prepare(s.sql).run(...s.args);
          return { changes: Number(res?.changes ?? 0), lastInsertRowid: res?.lastInsertRowid };
        });
        db.exec('COMMIT;');
        return results;
      } catch (err) {
        try { db.exec('ROLLBACK;'); } catch {}
        throw err;
      }
    });
  }

  function transaction(callback) {
    return enqueue(async () => {
      assertOpen();
      db.exec('BEGIN;');
      let txActive = true;
      const assertTx = () => {
        if (!txActive) throw new Error('Transaction is no longer active.');
      };
      const tx = {
        get: async (sql, args = []) => { assertTx(); return db.prepare(sql).get(...args); },
        all: async (sql, args = []) => { assertTx(); return db.prepare(sql).all(...args); },
        run: async (sql, args = []) => {
          assertTx();
          const res = db.prepare(sql).run(...args);
          return { changes: Number(res?.changes ?? 0), lastInsertRowid: res?.lastInsertRowid };
        },
        batch: async (statements = []) => {
          assertTx();
          return statements.map(normalizeStatement).map(s => {
            const res = db.prepare(s.sql).run(...s.args);
            return { changes: Number(res?.changes ?? 0), lastInsertRowid: res?.lastInsertRowid };
          });
        },
      };
      try {
        const result = await callback(tx);
        txActive = false;
        db.exec('COMMIT;');
        return result;
      } catch (err) {
        txActive = false;
        try { db.exec('ROLLBACK;'); } catch {}
        throw err;
      }
    });
  }

  async function healthCheck() {
    if (closed) return false;
    return enqueue(() => {
      if (closed) return false;
      try {
        const row = db.prepare('SELECT 1 AS ok').get();
        return row?.ok === 1;
      } catch {
        return false;
      }
    });
  }

  async function close() {
    if (closed) return;
    closed = true;
    try { await opChain; } catch {}
    try { db.close(); } catch {}
  }

  return { driver: 'sqlite', get, all, run, batch, transaction, healthCheck, close };
}

export function createLibsqlAsyncAdapter(client) {
  let closed = false;
  let txChain = Promise.resolve();

  const assertOpen = () => {
    if (closed) throw new Error('Database adapter is closed.');
  };

  async function get(sql, args = []) {
    assertOpen();
    const res = await client.execute({ sql, args });
    return res.rows?.[0];
  }

  async function all(sql, args = []) {
    assertOpen();
    const res = await client.execute({ sql, args });
    return res.rows ? [...res.rows] : [];
  }

  async function run(sql, args = []) {
    assertOpen();
    const res = await client.execute({ sql, args });
    return {
      changes: Number(res?.rowsAffected ?? 0),
      lastInsertRowid: res?.lastInsertRowid,
    };
  }

  async function batch(statements = [], mode = 'write') {
    assertOpen();
    const list = statements.map(normalizeStatement);
    if (list.length === 0) return [];
    const results = await client.batch(list, mode);
    return results.map(res => ({
      changes: Number(res?.rowsAffected ?? 0),
      lastInsertRowid: res?.lastInsertRowid,
    }));
  }

  async function transaction(callback) {
    assertOpen();
    const runTx = async () => {
      assertOpen();
      const tx = await client.transaction('write');
      let txActive = true;
      const assertTx = () => {
        if (!txActive) throw new Error('Transaction is no longer active.');
      };
      const handle = {
        get: async (sql, args = []) => {
          assertTx();
          const res = await tx.execute({ sql, args });
          return res.rows?.[0];
        },
        all: async (sql, args = []) => {
          assertTx();
          const res = await tx.execute({ sql, args });
          return res.rows ? [...res.rows] : [];
        },
        run: async (sql, args = []) => {
          assertTx();
          const res = await tx.execute({ sql, args });
          return { changes: Number(res?.rowsAffected ?? 0), lastInsertRowid: res?.lastInsertRowid };
        },
      };
      try {
        const result = await callback(handle);
        txActive = false;
        await tx.commit();
        return result;
      } catch (err) {
        txActive = false;
        try { await tx.rollback(); } catch {}
        throw err;
      }
    };
    const next = txChain.then(runTx);
    txChain = next.catch(() => {});
    return next;
  }

  async function healthCheck() {
    if (closed) return false;
    try {
      const res = await client.execute('SELECT 1 AS ok');
      return Number(res.rows?.[0]?.ok ?? res.rows?.[0]?.[0]) === 1;
    } catch {
      return false;
    }
  }

  async function close() {
    if (closed) return;
    closed = true;
    try { client.close(); } catch {}
  }

  return { driver: 'libsql', get, all, run, batch, transaction, healthCheck, close };
}

async function runAsyncMigrations(adapter) {
  await adapter.run(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    )
  `);

  const appliedRows = await adapter.all('SELECT version FROM schema_migrations');
  const applied = new Set(appliedRows.map(r => Number(r.version)));

  for (const m of MIGRATIONS) {
    if (!applied.has(m.version)) {
      const stmts = splitSqlStatements(m.sql).map(sql => ({ sql, args: [] }));
      stmts.push({
        sql: 'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        args: [m.version, Date.now()],
      });
      await adapter.batch(stmts, 'write');
    }
  }

  await adapter.batch(
    ACHIEVEMENT_CATALOG.map(a => ({
      sql: `
        INSERT INTO achievements (id, title, description, xp_reward, icon)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          description = excluded.description,
          xp_reward = excluded.xp_reward,
          icon = excluded.icon
      `,
      args: [a.id, a.title, a.description, a.xp_reward, a.icon],
    })),
    'write'
  );
}

let asyncInstance = null;

/**
 * Initializes the async database adapter.
 * Remote libSQL failures NEVER silently fall back to local SQLite.
 */
export async function initAsyncDatabase({ customPath, env = process.env, createLibsqlClient } = {}) {
  const cfg = resolveDatabaseConfig(env, { customPath });

  if (cfg.driver === 'libsql') {
    const clientFactory = createLibsqlClient || (await import('@libsql/client')).createClient;
    const client = clientFactory({ url: cfg.url, authToken: cfg.authToken });
    const adapter = createLibsqlAsyncAdapter(client);
    await adapter.run('PRAGMA foreign_keys = ON;');
    await runAsyncMigrations(adapter);
    asyncInstance = adapter;
    return adapter;
  }

  mkdirSync(dirname(cfg.path), { recursive: true });
  const db = new DatabaseSync(cfg.path);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  const adapter = createSqliteAsyncAdapter(db);
  await runAsyncMigrations(adapter);
  asyncInstance = adapter;
  return adapter;
}

export function getAsyncDb() {
  return asyncInstance;
}

export async function closeAsyncDatabase() {
  if (asyncInstance) {
    const current = asyncInstance;
    asyncInstance = null;
    await current.close();
  }
}
