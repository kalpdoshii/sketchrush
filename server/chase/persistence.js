import { randomUUID } from 'crypto';
import { getAsyncDb } from '../db.js';

/**
 * Idempotently persists a completed CHASE INDIA match using the async DB adapter.
 * NEVER persists active Fugitive positions, hidden routes, session tokens,
 * rejoin secrets, socket IDs, or black-ticket masked transport details.
 */
export async function saveChaseMatch(room, { finishedAt = Date.now() } = {}) {
  if (!room || !room.gameState || room.gameState.phase !== 'ENDED') return null;
  if (room.matchPersisted) return { matchId: room.matchId, duplicate: true };

  const db = getAsyncDb();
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

  const outcome = await db.transaction(async tx => {
    const res = await tx.run(
      `
        INSERT OR IGNORE INTO chase_matches (
          id, room_code, map_version, player_count, winner_role, end_reason,
          rounds_played, max_rounds, duration_ms, config_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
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
        finishedAt,
      ]
    );

    if (!res || res.changes === 0) {
      return { matchId, duplicate: true };
    }

    for (const gp of gs.players) {
      const rp = room.players.get(gp.id);
      const userId = rp?.accountId || null;
      const captured = gs.capturedByPlayerId === gp.id ? 1 : 0;
      await tx.run(
        `
          INSERT OR IGNORE INTO chase_match_players (
            match_id, user_id, display_name, role, captured_fugitive, moves_made
          ) VALUES (?, ?, ?, ?, ?, ?)
        `,
        [matchId, userId, gp.name, gp.role, captured, gp.movesMade || 0]
      );
    }

    return { matchId, duplicate: false };
  });

  room.matchPersisted = true;
  return outcome;
}
