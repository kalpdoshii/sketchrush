import { randomUUID } from 'crypto';
import { getDb } from './db.js';
import { publicUser, normalizeUsername } from './auth.js';
import { unlockAchievement } from './progression.js';

export function isBlocked(a, b) {
  const db = getDb();
  if (!db || !a || !b) return false;
  return Boolean(db.prepare('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)').get(a, b, b, a));
}

export function areFriends(a, b) {
  const db = getDb();
  if (!db || !a || !b) return false;
  return Boolean(db.prepare(`
    SELECT 1 FROM friendships
    WHERE status = 'accepted'
      AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))
  `).get(a, b, b, a));
}

export function searchUsers(viewerId, query = '', limit = 15) {
  const db = getDb();
  if (!db) return [];
  const q = normalizeUsername(query);
  if (q.length < 2) return [];
  const rows = db.prepare(`
    SELECT id, username, display_name, is_guest, avatar, frame, bio, privacy, xp, level,
           matches_played, wins, losses, correct_guesses, avg_guess_ms, favourite_mode, daily_streak, created_at
    FROM users
    WHERE username LIKE ? AND id != ?
    ORDER BY wins DESC, xp DESC
    LIMIT ?
  `).all(`%${q}%`, viewerId || '', Math.min(25, Math.max(1, limit)));

  return rows
    .filter(r => !isBlocked(viewerId, r.id) && r.privacy !== 'private')
    .map(r => publicUser(r));
}

export function getProfileForViewer(viewerId, targetUsername) {
  const db = getDb();
  if (!db) return { error: 'Database unavailable.' };
  const uname = normalizeUsername(targetUsername);
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(uname);
  if (!row) return { error: 'Profile not found.' };
  if (viewerId === row.id) return { user: publicUser(row, { includePrivate: true }) };
  if (isBlocked(viewerId, row.id)) return { error: 'Profile not found.' };
  if (row.privacy === 'private') return { error: 'This profile is private.' };
  if (row.privacy === 'friends' && !areFriends(viewerId, row.id)) {
    return { error: 'This profile is visible to friends only.' };
  }
  return { user: publicUser(row) };
}

export function sendFriendRequest(requesterId, targetUsername) {
  const db = getDb();
  if (!db) return { error: 'Database unavailable.' };
  const uname = normalizeUsername(targetUsername);
  const target = db.prepare('SELECT id FROM users WHERE username = ?').get(uname);
  if (!target) return { error: 'User not found.' };
  if (target.id === requesterId) return { error: 'Cannot add yourself as a friend.' };
  if (isBlocked(requesterId, target.id)) return { error: 'Cannot send friend request to this user.' };

  const existing = db.prepare(`
    SELECT * FROM friendships
    WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)
  `).get(requesterId, target.id, target.id, requesterId);
  if (existing) {
    return { error: existing.status === 'accepted' ? 'Already friends.' : 'Friend request already pending.' };
  }

  const now = Date.now();
  db.prepare(`
    INSERT INTO friendships (requester_id, addressee_id, status, created_at, updated_at)
    VALUES (?, ?, 'pending', ?, ?)
  `).run(requesterId, target.id, now, now);
  return { ok: true, targetId: target.id };
}

export function respondFriendRequest(userId, requesterId, action) {
  const db = getDb();
  if (!db) return { error: 'Database unavailable.' };
  const row = db.prepare(`
    SELECT * FROM friendships WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'
  `).get(requesterId, userId);
  if (!row) return { error: 'Friend request not found.' };

  if (action === 'accept') {
    db.prepare(`UPDATE friendships SET status = 'accepted', updated_at = ? WHERE requester_id = ? AND addressee_id = ?`)
      .run(Date.now(), requesterId, userId);
    unlockAchievement(userId, 'social_butterfly');
    unlockAchievement(requesterId, 'social_butterfly');
    return { ok: true, status: 'accepted' };
  }
  db.prepare('DELETE FROM friendships WHERE requester_id = ? AND addressee_id = ?').run(requesterId, userId);
  return { ok: true, status: 'rejected' };
}

export function cancelFriendRequest(userId, addresseeId) {
  const db = getDb();
  if (!db) return { error: 'Database unavailable.' };
  db.prepare(`DELETE FROM friendships WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'`)
    .run(userId, addresseeId);
  return { ok: true };
}

export function removeFriend(userId, friendId) {
  const db = getDb();
  if (!db) return { error: 'Database unavailable.' };
  db.prepare(`
    DELETE FROM friendships
    WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)
  `).run(userId, friendId, friendId, userId);
  return { ok: true };
}

export function listFriendsAndRequests(userId) {
  const db = getDb();
  if (!db) return { friends: [], incoming: [], outgoing: [] };
  const friends = db.prepare(`
    SELECT u.*
    FROM friendships f
    JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
    WHERE f.status = 'accepted' AND (f.requester_id = ? OR f.addressee_id = ?)
    ORDER BY u.display_name ASC
  `).all(userId, userId, userId).map(r => publicUser(r));

  const incoming = db.prepare(`
    SELECT u.* FROM friendships f
    JOIN users u ON u.id = f.requester_id
    WHERE f.addressee_id = ? AND f.status = 'pending'
    ORDER BY f.created_at DESC
  `).all(userId).map(r => publicUser(r));

  const outgoing = db.prepare(`
    SELECT u.* FROM friendships f
    JOIN users u ON u.id = f.addressee_id
    WHERE f.requester_id = ? AND f.status = 'pending'
    ORDER BY f.created_at DESC
  `).all(userId).map(r => publicUser(r));

  return { friends, incoming, outgoing };
}

export function blockUser(blockerId, targetId) {
  const db = getDb();
  if (!db) return { error: 'Database unavailable.' };
  if (!targetId || targetId === blockerId) return { error: 'Invalid user.' };
  removeFriend(blockerId, targetId);
  db.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)')
    .run(blockerId, targetId, Date.now());
  return { ok: true };
}

export function unblockUser(blockerId, targetId) {
  const db = getDb();
  if (!db) return { error: 'Database unavailable.' };
  db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(blockerId, targetId);
  return { ok: true };
}

export function reportUser(reporterId, targetId, reason, details = '') {
  const db = getDb();
  if (!db) return { error: 'Database unavailable.' };
  if (!targetId || targetId === reporterId) return { error: 'Invalid report target.' };
  const cleanReason = String(reason || '').trim().slice(0, 60);
  if (!cleanReason) return { error: 'Reason is required.' };
  const id = randomUUID();
  db.prepare('INSERT INTO reports (id, reporter_id, reported_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, reporterId, targetId, cleanReason, String(details || '').trim().slice(0, 400), Date.now());
  return { ok: true, id };
}

export function getLeaderboard({ scope = 'global', metric = 'xp', period = 'all', userId = null, page = 1, pageSize = 20 } = {}) {
  const db = getDb();
  if (!db) return { entries: [], page: 1, total: 0 };
  const safeSize = Math.min(50, Math.max(1, Number(pageSize) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeSize;

  if (period === 'weekly' || period === 'monthly') {
    const since = Date.now() - (period === 'weekly' ? 7 : 30) * 24 * 60 * 60 * 1000;
    const orderCol = metric === 'wins' ? 'wins DESC, xp DESC' : 'xp DESC, wins DESC';
    const friendsClause = (scope === 'friends' && userId)
      ? `AND (u.id = ? OR EXISTS (
           SELECT 1 FROM friendships f
           WHERE f.status = 'accepted'
             AND ((f.requester_id = ? AND f.addressee_id = u.id) OR (f.addressee_id = ? AND f.requester_id = u.id))
         ))`
      : `AND u.privacy != 'private'`;
    const params = (scope === 'friends' && userId)
      ? [since, userId, userId, userId, safeSize, offset]
      : [since, safeSize, offset];
    const rows = db.prepare(`
      SELECT u.id, u.username, u.display_name, u.avatar, u.frame,
             COALESCE(SUM(mp.xp_earned), 0) AS xp,
             COALESCE(SUM(CASE WHEN mp.placement = 1 AND mp.score > 0 THEN 1 ELSE 0 END), 0) AS wins,
             COUNT(mp.match_id) AS matches_played
      FROM users u
      JOIN match_players mp ON mp.user_id = u.id
      JOIN matches m ON m.id = mp.match_id
      WHERE m.created_at >= ? ${friendsClause}
      GROUP BY u.id
      ORDER BY ${orderCol}, u.username ASC
      LIMIT ? OFFSET ?
    `).all(...params);
    return {
      entries: rows.map((r, i) => ({
        rank: offset + i + 1,
        id: r.id,
        username: r.username,
        displayName: r.display_name,
        avatar: r.avatar,
        frame: r.frame,
        xp: r.xp,
        wins: r.wins,
        matchesPlayed: r.matches_played,
      })),
      page: safePage,
      total: rows.length,
    };
  }

  const orderCol = metric === 'wins' ? 'wins DESC, xp DESC, created_at ASC' : 'xp DESC, wins DESC, created_at ASC';
  if (scope === 'friends' && userId) {
    const rows = db.prepare(`
      SELECT u.* FROM users u
      WHERE u.id = ? OR EXISTS (
        SELECT 1 FROM friendships f
        WHERE f.status = 'accepted'
          AND ((f.requester_id = ? AND f.addressee_id = u.id) OR (f.addressee_id = ? AND f.requester_id = u.id))
      )
      ORDER BY ${orderCol}
      LIMIT ? OFFSET ?
    `).all(userId, userId, userId, safeSize, offset);
    return {
      entries: rows.map((r, i) => ({ rank: offset + i + 1, ...publicUser(r) })),
      page: safePage,
      total: rows.length,
    };
  }

  const totalRow = db.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE privacy != 'private'`).get();
  const rows = db.prepare(`
    SELECT * FROM users
    WHERE privacy != 'private'
    ORDER BY ${orderCol}
    LIMIT ? OFFSET ?
  `).all(safeSize, offset);
  return {
    entries: rows.map((r, i) => ({ rank: offset + i + 1, ...publicUser(r) })),
    page: safePage,
    total: totalRow?.cnt || 0,
  };
}

// Single-elimination tournament foundation
export function createTournament(creatorId, name) {
  const db = getDb();
  if (!db) return { error: 'Database unavailable.' };
  const clean = String(name || '').trim().slice(0, 40);
  if (clean.length < 3) return { error: 'Tournament name must be at least 3 characters.' };
  const id = randomUUID();
  db.prepare(`
    INSERT INTO tournaments (id, name, creator_id, status, bracket_json, created_at)
    VALUES (?, ?, ?, 'open', '[]', ?)
  `).run(id, clean, creatorId, Date.now());
  db.prepare('INSERT INTO tournament_entries (tournament_id, user_id, seed, eliminated) VALUES (?, ?, 1, 0)')
    .run(id, creatorId);
  return { ok: true, id, name: clean, status: 'open' };
}

export function joinTournament(tournamentId, userId) {
  const db = getDb();
  if (!db) return { error: 'Database unavailable.' };
  const t = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(tournamentId);
  if (!t || t.status !== 'open') return { error: 'Tournament is not open for registration.' };
  const count = db.prepare('SELECT COUNT(*) AS cnt FROM tournament_entries WHERE tournament_id = ?').get(tournamentId)?.cnt || 0;
  if (count >= 16) return { error: 'Tournament is full (max 16 players).' };
  db.prepare('INSERT OR IGNORE INTO tournament_entries (tournament_id, user_id, seed, eliminated) VALUES (?, ?, ?, 0)')
    .run(tournamentId, userId, count + 1);
  return { ok: true };
}

export function startTournament(tournamentId, userId) {
  const db = getDb();
  if (!db) return { error: 'Database unavailable.' };
  const t = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(tournamentId);
  if (!t || t.creator_id !== userId) return { error: 'Only the creator can start this tournament.' };
  if (t.status !== 'open') return { error: 'Tournament already started.' };
  const entries = db.prepare('SELECT user_id FROM tournament_entries WHERE tournament_id = ? ORDER BY seed ASC').all(tournamentId);
  if (entries.length < 2) return { error: 'Need at least 2 players to start.' };

  const bracket = [];
  for (let i = 0; i < entries.length; i += 2) {
    const p1 = entries[i].user_id;
    const p2 = entries[i + 1]?.user_id || null; // bye if odd
    bracket.push({ matchId: randomUUID(), round: 1, p1, p2, winnerId: p2 ? null : p1 });
  }
  db.prepare('UPDATE tournaments SET status = ?, bracket_json = ? WHERE id = ?')
    .run('active', JSON.stringify(bracket), tournamentId);
  return { ok: true, status: 'active', bracket };
}

export function advanceTournamentMatch(tournamentId, matchId, winnerId, userId) {
  const db = getDb();
  if (!db) return { error: 'Database unavailable.' };
  db.exec('BEGIN IMMEDIATE;');
  try {
    const t = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(tournamentId);
    if (!t || t.creator_id !== userId || t.status !== 'active') {
      db.exec('ROLLBACK;');
      return { error: 'Cannot advance match.' };
    }

    const bracket = JSON.parse(t.bracket_json || '[]');
    const m = bracket.find(x => x.matchId === matchId);
    if (!m || m.winnerId) {
      db.exec('ROLLBACK;');
      return { error: 'Match not found or already decided.' };
    }
    if (winnerId !== m.p1 && winnerId !== m.p2) {
      db.exec('ROLLBACK;');
      return { error: 'Winner must be a match participant.' };
    }

    m.winnerId = winnerId;
    const loserId = winnerId === m.p1 ? m.p2 : m.p1;
    if (loserId) {
      db.prepare('UPDATE tournament_entries SET eliminated = 1 WHERE tournament_id = ? AND user_id = ?').run(tournamentId, loserId);
    }

    const curRound = m.round;
    const roundMatches = bracket.filter(x => x.round === curRound);
    if (roundMatches.every(x => Boolean(x.winnerId))) {
      const winners = roundMatches.map(x => x.winnerId);
      if (winners.length === 1) {
        db.prepare('UPDATE tournaments SET status = ?, winner_id = ?, bracket_json = ? WHERE id = ?')
          .run('finished', winners[0], JSON.stringify(bracket), tournamentId);
        db.exec('COMMIT;');
        return { ok: true, status: 'finished', winnerId: winners[0], bracket };
      }
      for (let i = 0; i < winners.length; i += 2) {
        const p1 = winners[i];
        const p2 = winners[i + 1] || null;
        bracket.push({ matchId: randomUUID(), round: curRound + 1, p1, p2, winnerId: p2 ? null : p1 });
      }
    }
    db.prepare('UPDATE tournaments SET bracket_json = ? WHERE id = ?').run(JSON.stringify(bracket), tournamentId);
    db.exec('COMMIT;');
    return { ok: true, status: 'active', bracket };
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch {}
    throw err;
  }
}

export function listTournaments() {
  const db = getDb();
  if (!db) return [];
  return db.prepare(`
    SELECT t.id, t.name, t.creator_id AS creatorId, t.status, t.winner_id AS winnerId,
           t.bracket_json AS bracketJson, t.created_at AS createdAt,
           (SELECT COUNT(*) FROM tournament_entries te WHERE te.tournament_id = t.id) AS entryCount
    FROM tournaments t
    ORDER BY t.created_at DESC
    LIMIT 20
  `).all().map(r => ({
    id: r.id,
    name: r.name,
    creatorId: r.creatorId,
    status: r.status,
    winnerId: r.winnerId,
    entryCount: r.entryCount,
    bracket: JSON.parse(r.bracketJson || '[]'),
    createdAt: r.createdAt,
  }));
}
