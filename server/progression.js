import { randomUUID } from 'crypto';
import { getAsyncDb } from './db.js';
import { getDailyChallenge } from './modes.js';

export const XP_RULES = {
  MATCH_COMPLETE: 40,
  MATCH_WIN: 60,
  CORRECT_GUESS: 15,
  MAX_GUESS_XP_PER_MATCH: 150,
  DAILY_CHALLENGE: 75,
};

/**
 * Level formula:
 * xpForLevel(L) = 100 * L * (L - 1) / 2
 * L1=0, L2=100, L3=300, L4=600, L5=1000, ...
 */
export function xpForLevel(level) {
  const l = Math.max(1, Math.floor(level));
  return (100 * l * (l - 1)) / 2;
}

export function levelFromXp(xp) {
  const safe = Math.max(0, Math.floor(Number(xp) || 0));
  return Math.floor((1 + Math.sqrt(1 + (8 * safe) / 100)) / 2);
}

export function levelProgress(xp) {
  const level = levelFromXp(xp);
  const currentFloor = xpForLevel(level);
  const nextFloor = xpForLevel(level + 1);
  return {
    level,
    xp,
    currentLevelXp: xp - currentFloor,
    nextLevelXp: nextFloor - currentFloor,
    percent: Math.min(100, Math.round(((xp - currentFloor) / Math.max(1, nextFloor - currentFloor)) * 100)),
  };
}

export async function unlockAchievement(userId, achievementId) {
  const db = getAsyncDb();
  if (!db || !userId || !achievementId) return null;
  return db.transaction(async tx => {
    const ach = await tx.get('SELECT * FROM achievements WHERE id = ?', [achievementId]);
    if (!ach) return null;
    const exists = await tx.get(
      'SELECT 1 FROM user_achievements WHERE user_id = ? AND achievement_id = ?',
      [userId, achievementId]
    );
    if (exists) return null;

    await tx.run(
      'INSERT INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES (?, ?, ?)',
      [userId, achievementId, Date.now()]
    );
    const user = await tx.get('SELECT xp FROM users WHERE id = ?', [userId]);
    if (user) {
      const newXp = (user.xp || 0) + ach.xp_reward;
      await tx.run('UPDATE users SET xp = ?, level = ? WHERE id = ?', [newXp, levelFromXp(newXp), userId]);
    }
    return ach;
  });
}

export async function getUserAchievements(userId) {
  const db = getAsyncDb();
  if (!db) return [];
  const rows = await db.all(
    `
      SELECT a.id, a.title, a.description, a.xp_reward AS xpReward, a.icon, ua.unlocked_at AS unlockedAt
      FROM achievements a
      LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = ?
      ORDER BY ua.unlocked_at DESC NULLS LAST, a.xp_reward ASC
    `,
    [userId]
  );
  return rows.map(r => ({ ...r, unlocked: Boolean(r.unlockedAt) }));
}

export async function recordMatchResult({ matchId: providedMatchId = null, roomCode, mode = 'classic', durationMs = 0, participants = [] }) {
  const db = getAsyncDb();
  if (!db || !participants.length) return null;

  const matchId = providedMatchId ? String(providedMatchId) : randomUUID();
  const now = Date.now();
  const sorted = [...participants].sort((a, b) => (b.score || 0) - (a.score || 0));
  const winner = sorted[0]?.userId && (sorted[0].score || 0) > 0 ? sorted[0].userId : null;

  const coreOutcome = await db.transaction(async tx => {
    const insertMatch = await tx.run(
      `
        INSERT OR IGNORE INTO matches (id, room_code, mode, duration_ms, winner_user_id, player_count, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
      [matchId, String(roomCode || ''), String(mode), Math.max(0, Math.round(durationMs)), winner, sorted.length, now]
    );

    // Idempotent: if this matchId was already recorded, do not double-award XP/stats
    if (!insertMatch || insertMatch.changes === 0) {
      return { matchId, duplicate: true, results: [] };
    }

    const results = [];
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      if (!p.userId) continue;
      const user = await tx.get('SELECT * FROM users WHERE id = ?', [p.userId]);
      if (!user) continue;

      const placement = i + 1;
      const won = placement === 1 && (p.score || 0) > 0;
      const guesses = Math.max(0, Math.floor(p.correctGuesses || 0));
      const guessXp = Math.min(XP_RULES.MAX_GUESS_XP_PER_MATCH, guesses * XP_RULES.CORRECT_GUESS);
      const xpEarned = XP_RULES.MATCH_COMPLETE + (won ? XP_RULES.MATCH_WIN : 0) + guessXp;

      await tx.run(
        `
          INSERT INTO match_players (match_id, user_id, display_name, score, placement, correct_guesses, xp_earned)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(match_id, user_id) DO NOTHING
        `,
        [matchId, user.id, p.displayName || user.display_name, Math.round(p.score || 0), placement, guesses, xpEarned]
      );

      const newXp = (user.xp || 0) + xpEarned;
      const newLevel = levelFromXp(newXp);
      await tx.run(
        `
          UPDATE users
          SET xp = ?, level = ?,
              matches_played = matches_played + 1,
              wins = wins + ?,
              losses = losses + ?,
              correct_guesses = correct_guesses + ?,
              favourite_mode = ?
          WHERE id = ?
        `,
        [newXp, newLevel, won ? 1 : 0, won ? 0 : 1, guesses, mode || user.favourite_mode, user.id]
      );

      results.push({
        userId: user.id,
        xpEarned,
        newXp,
        newLevel,
        leveledUp: newLevel > (user.level || 1),
        won,
        guesses,
        score: p.score || 0,
        drawerPoints: p.drawerPoints || 0,
        lightning: Boolean(p.lightning),
      });
    }
    return { matchId, results };
  });

  if (coreOutcome.duplicate) return coreOutcome;

  // Unlock achievements outside the core insert transaction
  for (const r of coreOutcome.results) {
    const unlocked = [];
    const tryUnlock = async id => {
      const a = await unlockAchievement(r.userId, id);
      if (a) unlocked.push(a);
    };
    await tryUnlock('first_match');
    if (r.won) await tryUnlock('first_win');
    if (r.guesses >= 3) await tryUnlock('perfect_guess');
    if (r.lightning) await tryUnlock('speed_demon');
    if (r.drawerPoints > 0) await tryUnlock('artist');
    if (mode !== 'classic') await tryUnlock('game_explorer');
    if (r.won && r.score >= 1000) await tryUnlock('comeback_champ');
    if (r.won && mode === 'royale') await tryUnlock('royale_champ');
    if (mode === 'copycat' && r.score >= 400) await tryUnlock('copycat_master');
    r.unlockedAchievements = unlocked;
  }

  return coreOutcome;
}

export async function getMatchHistory(userId, limit = 20) {
  const db = getAsyncDb();
  if (!db) return [];
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
  return db.all(
    `
      SELECT m.id, m.room_code AS roomCode, m.mode, m.duration_ms AS durationMs,
             m.player_count AS playerCount, m.created_at AS createdAt,
             mp.score, mp.placement, mp.correct_guesses AS correctGuesses, mp.xp_earned AS xpEarned
      FROM match_players mp
      JOIN matches m ON m.id = mp.match_id
      WHERE mp.user_id = ?
      ORDER BY m.created_at DESC
      LIMIT ?
    `,
    [userId, safeLimit]
  );
}

export async function claimDailyChallenge(userId, date = new Date()) {
  const db = getAsyncDb();
  if (!db) return { error: 'Database unavailable.' };
  const daily = getDailyChallenge(date);
  const prevDate = new Date(date.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayKey = getDailyChallenge(prevDate).date;

  let claimOutcome;
  try {
    claimOutcome = await db.transaction(async tx => {
      const user = await tx.get('SELECT * FROM users WHERE id = ?', [userId]);
      if (!user) return { error: 'Account not found.' };

      const already = await tx.get(
        'SELECT 1 FROM daily_claims WHERE user_id = ? AND challenge_date = ?',
        [userId, daily.date]
      );
      if (already) return { error: 'Daily challenge reward already claimed for today (UTC).' };

      const newStreak = user.last_daily_date === yesterdayKey ? (user.daily_streak || 0) + 1 : 1;
      const newXp = (user.xp || 0) + XP_RULES.DAILY_CHALLENGE;
      const newLevel = levelFromXp(newXp);

      await tx.run(
        'INSERT INTO daily_claims (user_id, challenge_date, word, xp_earned, claimed_at) VALUES (?, ?, ?, ?, ?)',
        [userId, daily.date, daily.word, XP_RULES.DAILY_CHALLENGE, Date.now()]
      );
      await tx.run(
        'UPDATE users SET xp = ?, level = ?, daily_streak = ?, last_daily_date = ? WHERE id = ?',
        [newXp, newLevel, newStreak, daily.date, userId]
      );
      return { ok: true, dailyStreak: newStreak, level: newLevel };
    });
  } catch (err) {
    if (String(err?.message || '').includes('UNIQUE')) {
      return { error: 'Daily challenge reward already claimed for today (UTC).' };
    }
    throw err;
  }

  if (claimOutcome.error) return claimOutcome;

  const unlocked = await unlockAchievement(userId, 'daily_challenger');
  return {
    ok: true,
    date: daily.date,
    word: daily.word,
    xpEarned: XP_RULES.DAILY_CHALLENGE,
    dailyStreak: claimOutcome.dailyStreak,
    level: claimOutcome.level,
    unlockedAchievement: unlocked,
  };
}
