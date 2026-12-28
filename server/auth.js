import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'crypto';
import { getAsyncDb } from './db.js';
import { IS_PROD, ALLOWED_FRAMES, AVATAR_COUNT } from './config.js';

export const SESSION_COOKIE = 'sr_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const derived = scryptSync(password, parts[1], 64);
    const expected = Buffer.from(parts[2], 'hex');
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function normalizeUsername(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

export function sanitizeDisplayName(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, 20);
}

export function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}

export function setSessionCookie(res, token) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (IS_PROD) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res) {
  const parts = [`${SESSION_COOKIE}=`, 'HttpOnly', 'Path=/', 'SameSite=Lax', 'Max-Age=0'];
  if (IS_PROD) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function publicUser(row, { includePrivate = false } = {}) {
  if (!row) return null;
  const winRate = row.matches_played > 0 ? Math.round((row.wins / row.matches_played) * 100) : 0;
  const base = {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    isGuest: Boolean(row.is_guest),
    avatar: row.avatar,
    frame: row.frame,
    bio: row.bio || '',
    privacy: row.privacy || 'public',
    xp: row.xp || 0,
    level: row.level || 1,
    matchesPlayed: row.matches_played || 0,
    wins: row.wins || 0,
    losses: row.losses || 0,
    winRate,
    correctGuesses: row.correct_guesses || 0,
    avgGuessMs: row.avg_guess_ms || 0,
    favouriteMode: row.favourite_mode || 'classic',
    dailyStreak: row.daily_streak || 0,
    createdAt: row.created_at,
  };
  if (includePrivate) {
    base.lastDailyDate = row.last_daily_date || null;
  }
  return base;
}

export async function createSession(userId, ttlMs = SESSION_TTL_MS) {
  const db = getAsyncDb();
  if (!db) return null;
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  await db.run(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
    [hashToken(token), userId, now + ttlMs, now]
  );
  return token;
}

export async function revokeSession(token) {
  const db = getAsyncDb();
  if (!db || !token) return;
  await db.run('DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)]);
}

let sessionCleanupTimer = null;

export async function pruneExpiredSessions(now = Date.now()) {
  const db = getAsyncDb();
  if (!db) return 0;
  try {
    const res = await db.run('DELETE FROM sessions WHERE expires_at <= ?', [now]);
    return res?.changes || 0;
  } catch (err) {
    const label = err?.code || err?.name || 'Error';
    console.warn('[auth] Failed to prune expired sessions:', label);
    return 0;
  }
}

export function startSessionCleanup(intervalMs = 15 * 60 * 1000, runCleanup = pruneExpiredSessions) {
  if (sessionCleanupTimer) return sessionCleanupTimer;
  sessionCleanupTimer = setInterval(() => {
    Promise.resolve()
      .then(() => runCleanup())
      .catch(err => {
        const label = err?.code || err?.name || 'Error';
        console.warn('[auth] Periodic session cleanup failed:', label);
      });
  }, intervalMs);
  sessionCleanupTimer.unref?.();
  return sessionCleanupTimer;
}

export function stopSessionCleanup() {
  if (sessionCleanupTimer) {
    clearInterval(sessionCleanupTimer);
    sessionCleanupTimer = null;
  }
}

export async function getUserFromToken(token) {
  const db = getAsyncDb();
  if (!db || !token) return null;
  const now = Date.now();
  const row = await db.get(
    `
      SELECT u.*, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `,
    [hashToken(token)]
  );
  if (!row) return null;
  if (row.expires_at <= now) {
    await db.run('DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)]);
    return null;
  }
  return row;
}

export async function getUserFromRequest(req) {
  const cookies = parseCookies(req.headers?.cookie || '');
  return getUserFromToken(cookies[SESSION_COOKIE]);
}

export async function createGuestUser(displayName = 'Guest', avatar = 0) {
  const db = getAsyncDb();
  if (!db) return { error: 'Database unavailable.' };
  const id = randomUUID();
  const suffix = randomBytes(4).toString('hex');
  const username = `guest_${suffix}`;
  const cleanName = sanitizeDisplayName(displayName) || `Guest ${suffix.slice(0, 4)}`;
  const safeAvatar = Number.isInteger(avatar) && avatar >= 0 && avatar < AVATAR_COUNT ? avatar : 0;
  const now = Date.now();
  const token = randomBytes(32).toString('base64url');

  const user = await db.transaction(async tx => {
    await tx.run(
      `
        INSERT INTO users (id, username, display_name, password_hash, is_guest, avatar, created_at)
        VALUES (?, ?, ?, NULL, 1, ?, ?)
      `,
      [id, username, cleanName, safeAvatar, now]
    );
    await tx.run(
      'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
      [hashToken(token), id, now + SESSION_TTL_MS, now]
    );
    return tx.get('SELECT * FROM users WHERE id = ?', [id]);
  });

  return { user: publicUser(user, { includePrivate: true }), token };
}

export async function registerUser({ username, displayName, password, avatar = 0 }) {
  const db = getAsyncDb();
  if (!db) return { error: 'Database unavailable.' };
  const uname = normalizeUsername(username);
  if (!USERNAME_RE.test(uname)) {
    return { error: 'Username must be 3–20 lowercase letters, numbers, or underscores.' };
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return { error: 'Password must be 8–128 characters.' };
  }
  const existing = await db.get('SELECT id FROM users WHERE username = ?', [uname]);
  if (existing) return { error: 'That username is already taken.' };

  const id = randomUUID();
  const cleanName = sanitizeDisplayName(displayName) || uname;
  const safeAvatar = Number.isInteger(avatar) && avatar >= 0 && avatar < AVATAR_COUNT ? avatar : 0;
  const now = Date.now();
  const token = randomBytes(32).toString('base64url');
  const pwHash = hashPassword(password);

  try {
    const user = await db.transaction(async tx => {
      await tx.run(
        `
          INSERT INTO users (id, username, display_name, password_hash, is_guest, avatar, created_at)
          VALUES (?, ?, ?, ?, 0, ?, ?)
        `,
        [id, uname, cleanName, pwHash, safeAvatar, now]
      );
      await tx.run(
        'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
        [hashToken(token), id, now + SESSION_TTL_MS, now]
      );
      return tx.get('SELECT * FROM users WHERE id = ?', [id]);
    });
    return { user: publicUser(user, { includePrivate: true }), token };
  } catch (err) {
    if (String(err?.message || '').includes('UNIQUE')) {
      return { error: 'That username is already taken.' };
    }
    throw err;
  }
}

export async function upgradeGuestUser(guestUser, { username, displayName, password }) {
  const db = getAsyncDb();
  if (!db) return { error: 'Database unavailable.' };
  if (!guestUser || !guestUser.is_guest) return { error: 'Only guest accounts can be upgraded.' };
  const uname = normalizeUsername(username);
  if (!USERNAME_RE.test(uname)) {
    return { error: 'Username must be 3–20 lowercase letters, numbers, or underscores.' };
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return { error: 'Password must be 8–128 characters.' };
  }

  const cleanName = sanitizeDisplayName(displayName) || guestUser.display_name || uname;
  const pwHash = hashPassword(password);
  const newToken = randomBytes(32).toString('base64url');
  const now = Date.now();

  try {
    const outcome = await db.transaction(async tx => {
      const conflict = await tx.get('SELECT id FROM users WHERE username = ? AND id != ?', [uname, guestUser.id]);
      if (conflict) return { error: 'That username is already taken.' };

      const result = await tx.run(
        `
          UPDATE users
          SET username = ?, display_name = ?, password_hash = ?, is_guest = 0
          WHERE id = ? AND is_guest = 1
        `,
        [uname, cleanName, pwHash, guestUser.id]
      );
      if (!result || result.changes !== 1) {
        return { error: 'Only guest accounts can be upgraded.' };
      }

      // Rotate session atomically: invalidate all prior guest sessions and issue fresh token
      await tx.run('DELETE FROM sessions WHERE user_id = ?', [guestUser.id]);
      await tx.run(
        'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
        [hashToken(newToken), guestUser.id, now + SESSION_TTL_MS, now]
      );
      const updated = await tx.get('SELECT * FROM users WHERE id = ?', [guestUser.id]);
      return { user: publicUser(updated, { includePrivate: true }), token: newToken };
    });
    return outcome;
  } catch (err) {
    if (String(err?.message || '').includes('UNIQUE')) {
      return { error: 'That username is already taken.' };
    }
    throw err;
  }
}

export async function loginUser({ username, password }) {
  const db = getAsyncDb();
  if (!db) return { error: 'Database unavailable.' };
  const uname = normalizeUsername(username);
  if (!uname || typeof password !== 'string' || password.length === 0 || password.length > 128) {
    return { error: 'Invalid username or password.' };
  }
  const row = await db.get('SELECT * FROM users WHERE username = ?', [uname]);
  if (!row || row.is_guest || !verifyPassword(password, row.password_hash)) {
    return { error: 'Invalid username or password.' };
  }
  const token = await createSession(row.id);
  return { user: publicUser(row, { includePrivate: true }), token };
}

export async function updateProfile(userId, patch = {}) {
  const db = getAsyncDb();
  if (!db) return { error: 'Database unavailable.' };
  const cur = await db.get('SELECT * FROM users WHERE id = ?', [userId]);
  if (!cur) return { error: 'Account not found.' };

  const displayName = patch.displayName !== undefined ? (sanitizeDisplayName(patch.displayName) || cur.display_name) : cur.display_name;
  const bio = patch.bio !== undefined ? String(patch.bio).trim().slice(0, 160) : cur.bio;
  const avatar = Number.isInteger(patch.avatar) && patch.avatar >= 0 && patch.avatar < AVATAR_COUNT ? patch.avatar : cur.avatar;
  const frame = ALLOWED_FRAMES.has(patch.frame) ? patch.frame : cur.frame;
  const privacy = ['public', 'friends', 'private'].includes(patch.privacy) ? patch.privacy : cur.privacy;

  await db.run(
    'UPDATE users SET display_name = ?, bio = ?, avatar = ?, frame = ?, privacy = ? WHERE id = ?',
    [displayName, bio, avatar, frame, privacy, userId]
  );

  const updated = await db.get('SELECT * FROM users WHERE id = ?', [userId]);
  return { user: publicUser(updated, { includePrivate: true }) };
}

export async function deleteAccount(userId) {
  const db = getAsyncDb();
  if (!db) return { error: 'Database unavailable.' };
  await db.run('DELETE FROM users WHERE id = ?', [userId]);
  return { ok: true };
}
