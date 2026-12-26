import { randomUUID } from 'crypto';
import { getDb } from '../db.js';

/**
 * Idempotently persists a completed CHASE INDIA match.
 * NEVER persists active Fugitive positions, hidden routes, session tokens,
 * rejoin secrets, socket IDs, or black-ticket masked transport details.
 */
export function saveChaseMatch(room, { finishedAt = Date.now() } = {}) {
  if (!room || !room.gameState || room.gameState.phase !== 'ENDED') return null;
  if (room.matchPersisted) return { matchId: room.matchId, duplicate: true };

  const db = getDb();
  if (!db) return null;

  const gs = room.gameState;
  const matchId = room.matchId || `chase-${randomUUID()}`;
  const durationMs = room.matchStartedAt ? Math.max(0, finishedAt - room.matchStartedAt) : 0;
  const safeConfig = JSON.stringify({
    maxRounds: gs.config.maxRounds,
    escapeUnlockRound: gs.config.escapeUnlockRound,
    revealRounds: gs.config.revealRounds,
    turnTimerSec: gs.config.turnTimerSec,
  });

  db.exec('BEGIN;');
  try {
    const res = db.prepare(`
      INSERT OR IGNORE INTO chase_matches (
        id, room_code, map_version, player_count, winner_role, end_reason,
        rounds_played, max_rounds, duration_ms, config_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      matchId,
      String(room.code || ''),
      String(gs.mapVersion || ''),
      gs.players.length,
      String(gs.winnerRole || ''),
      String(gs.endReason || ''),
      Math.min(gs.round, gs.config.maxRounds),
      gs.config.maxRounds,
      durationMs,
      safeConfig,
      finishedAt
    );

    if (!res || res.changes === 0) {
      db.exec('COMMIT;');
      room.matchPersisted = true;
      return { matchId, duplicate: true };
    }

    const insPlayer = db.prepare(`
      INSERT OR IGNORE INTO chase_match_players (
        match_id, user_id, display_name, role, captured_fugitive, moves_made
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const gp of gs.players) {
      const rp = room.players.get(gp.id);
      const userId = rp?.accountId || null;
      const captured = gs.capturedByPlayerId === gp.id ? 1 : 0;
      insPlayer.run(matchId, userId, gp.name, gp.role, captured, gp.movesMade || 0);
    }

    db.exec('COMMIT;');
    room.matchPersisted = true;
    return { matchId, duplicate: false };
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch {}
    console.warn('[chase:persistence] Failed to save match:', err?.message || err);
    return null;
  }
}
