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
