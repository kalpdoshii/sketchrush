import { randomUUID } from 'crypto';
import { cleanName, cleanRoomCode } from '../validation.js';
import { AVATAR_COUNT } from '../config.js';
import { getUserFromToken, parseCookies, SESSION_COOKIE } from '../auth.js';
import { validateChaseConfig } from './config.js';
import { ChaseError } from './errors.js';
import { createGame, loadChaseMap, skipTurnOnTimeout, submitMove, useAbility } from './engine.js';
import { serializeForDetective, serializeForDisplay, serializeForFugitive } from './serializer.js';
import { verifyChaseToken } from './roomStore.js';
import { saveChaseMatch } from './persistence.js';
import {
  clearChaseDisplayFields,
  clearChasePlayerFields,
  hasActiveChaseMembership,
  hasActivePartyMembership,
  hasActiveSketchRushMembership,
  isSocketAuthorizedPartyHandoff,
} from '../socketMembership.js';

const privChannel = playerId => `chase:priv:${playerId}`;
const roomChannel = code => `chase:room:${code}`;
const displayChannel = code => `chase:display:${code}`;
const displayItemChannel = displayId => `chase:disp:${displayId}`;

function lobbySnapshot(room, viewerId) {
  return {
    phase: 'WAITING',
    roomCode: room.code,
    hostId: room.hostId,
    viewerId,
    config: {
      minPlayers: room.config.minPlayers,
      maxPlayers: room.config.maxPlayers,
      maxRounds: room.config.maxRounds,
      turnTimerSec: room.config.turnTimerSec,
      discussionSec: room.config.discussionSec,
      escapeUnlockRound: room.config.escapeUnlockRound,
      revealRounds: [...room.config.revealRounds],
    },
    players: [...room.players.values()].map(p => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      ready: Boolean(p.ready),
      online: Boolean(p.online),
      isHost: p.id === room.hostId,
    })),
    chat: room.chat.slice(-20),
  };
}

function serializeForPlayer(room, player) {
  if (room.phase === 'WAITING' || !room.gameState) {
    return lobbySnapshot(room, player.id);
  }
  const gp = room.gameState.players.find(p => p.id === player.id);
  if (!gp) return null;
  const base = gp.role === 'fugitive'
    ? serializeForFugitive(room.gameState, player.id)
    : serializeForDetective(room.gameState, player.id);
  return {
    ...base,
    roomCode: room.code,
    hostId: room.hostId,
    turnDeadline: room.turnDeadline || null,
    turnTimerSec: room.config.turnTimerSec,
    playersMeta: [...room.players.values()].map(p => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      online: Boolean(p.online),
      isHost: p.id === room.hostId,
    })),
    chat: room.chat.slice(-20),
  };
}

export function registerChaseHandlers({ io, socket, on, chaseRoomStore, roomStore = null, partyStore = null, onGameComplete = null }) {
  const chaseCtx = () => {
    if (socket.data?.chaseRole === 'display') return [null, null];
    const code = socket.data?.chaseCode;
    const id = socket.data?.chasePlayerId;
    const room = code ? chaseRoomStore.getRoom(code) : null;
    const player = room ? room.players.get(id) : null;
    return [room, player];
  };

  // Strict explicit player authorization helper (never relies on negative display check alone).
  const requirePlayer = () => {
    if (socket.data?.chaseRole !== 'player') return [null, null];
    const code = socket.data?.chaseCode;
    const id = socket.data?.chasePlayerId;
    if (!code || !id) return [null, null];
    const room = chaseRoomStore.getRoom(code);
    if (!room) return [null, null];
    const player = room.players.get(id);
    if (!player) return [null, null];
    return [room, player];
  };

  const requireHost = () => {
    const [room, player] = requirePlayer();
    if (!room || !player || player.id !== room.hostId) return [null, null];
    return [room, player];
  };

  const hasActiveDisplayMembership = () => {
    if (socket.data?.chaseRole === 'display') return true;
    if (socket.data?.chaseDisplayId && socket.data?.chaseDisplayCode) return true;
    if (socket.data?.chasePendingPairCode) return true;
    return false;
  };

  const hasActivePlayerMembership = () => {
    const code = socket.data?.chaseCode;
    const id = socket.data?.chasePlayerId;
    if (socket.data?.chaseRole === 'player') {
      if (code && id) {
        const room = chaseRoomStore.getRoom(code);
        if (room && room.players.has(id)) return true;
      } else {
        return true;
      }
    }
    if (code && id) {
      const room = chaseRoomStore.getRoom(code);
      if (room && room.players.has(id)) return true;
    }
    return false;
  };

  const canStartNewPlayerMembership = () => {
    if (hasActivePartyMembership(socket, partyStore)) {
      return { ok: false, error: 'Leave your active party before joining a standalone CHASE INDIA room.' };
    }
    if (hasActiveSketchRushMembership(socket, roomStore)) {
      return { ok: false, error: 'Leave your active SketchRush room before joining CHASE INDIA.' };
    }
    if (hasActiveDisplayMembership()) {
      return { ok: false, error: 'Display connections cannot create or join a player seat.' };
    }
    if (hasActivePlayerMembership()) {
      return { ok: false, error: 'You are already in a CHASE INDIA room. Leave your current room first.' };
    }
    if (hasActiveChaseMembership(socket, chaseRoomStore)) {
      return { ok: false, error: 'You are already in a CHASE INDIA room. Leave your current room first.' };
    }
    // Clear purely dead/stale CHASE player metadata pointing to a deleted room/player
    clearChasePlayerFields(socket);
    return { ok: true };
  };

  const canStartDisplayMembership = (opts = {}) => {
    if (hasActivePartyMembership(socket, partyStore)) {
      return { ok: false, error: 'Leave your active party before pairing a standalone CHASE INDIA display.' };
    }
    if (hasActiveSketchRushMembership(socket, roomStore)) {
      return { ok: false, error: 'Leave your active SketchRush room before pairing a CHASE INDIA display.' };
    }
    if (socket.data?.chaseRole === 'player' || hasActivePlayerMembership()) {
      return { ok: false, error: 'Player connections cannot pair or join as a TV display.' };
    }
    if (hasActiveChaseMembership(socket, chaseRoomStore, opts)) {
      return { ok: false, error: 'This connection is already attached to another CHASE INDIA session.' };
    }
    return { ok: true };
  };

  function emitStatePerPlayer(room) {
    if (!room) return;
    const displaySummary = chaseRoomStore.listDisplaySummary(room);
    // STRICT UNICAST: never call io.to(roomCode).emit('chase:state', ...)
    for (const player of room.players.values()) {
      const payload = serializeForPlayer(room, player);
      if (payload) {
        if (player.id === room.hostId) {
          payload.displaySummary = displaySummary;
        }
        io.to(privChannel(player.id)).emit('chase:state', payload);
      }
    }
    // Dedicated public-only read-only TV display push
    const displayPayload = serializeForDisplay(room);
    if (displayPayload) {
      io.to(displayChannel(room.code)).emit('chase:display:state', displayPayload);
    }
  }

  function joinSocketToPlayer(room, player) {
    clearTimeout(player.graceTimer);
    player.graceTimer = null;
    player.online = true;
    player.disconnectedAt = null;
    socket.data ||= {};
    socket.data.chaseRole = 'player';
    socket.data.chaseCode = room.code;
    socket.data.chasePlayerId = player.id;
    socket.join([roomChannel(room.code), privChannel(player.id)]);
  }

  function leaveSocketFromChase(room, player) {
    if (player) socket.leave(privChannel(player.id));
    if (room) socket.leave(roomChannel(room.code));
    if (socket.data) {
      delete socket.data.chaseRole;
      delete socket.data.chaseCode;
      delete socket.data.chasePlayerId;
    }
  }

  function joinSocketToDisplay(room, displaySession) {
    socket.data ||= {};
    socket.data.chaseRole = 'display';
    socket.data.chaseDisplayCode = room.code;
    socket.data.chaseDisplayId = displaySession.id;
    socket.join([displayChannel(room.code), displayItemChannel(displaySession.id)]);
  }

  function leaveDisplaySocket() {
    const code = socket.data?.chaseDisplayCode;
    const dispId = socket.data?.chaseDisplayId;
    if (code) socket.leave(displayChannel(code));
    if (dispId) socket.leave(displayItemChannel(dispId));
    if (socket.data) {
      if (socket.data.chaseRole === 'display') delete socket.data.chaseRole;
      delete socket.data.chaseDisplayCode;
      delete socket.data.chaseDisplayId;
      delete socket.data.chasePendingPairCode;
    }
  }

  function scheduleTurnTimer(room) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
    room.turnDeadline = null;
    if (!room.gameState || room.gameState.phase !== 'ACTIVE') return;
    const ms = Math.max(5, Number(room.config.turnTimerSec) || 45) * 1000;
    room.turnDeadline = Date.now() + ms;
    const expectedRound = room.gameState.round;
    const expectedTurn = room.gameState.turnIndex;
    room.turnTimer = setTimeout(() => {
      if (!room.gameState || room.gameState.phase !== 'ACTIVE') return;
      // Guard against stale timeout firing after turn already advanced
      if (room.gameState.round !== expectedRound || room.gameState.turnIndex !== expectedTurn) return;
      const { outcome } = skipTurnOnTimeout(room.gameState, loadChaseMap());
      if (outcome) finalizeGameEnded(room);
      else {
        scheduleTurnTimer(room);
        emitStatePerPlayer(room);
      }
    }, ms);
    room.turnTimer.unref?.();
  }

  async function finalizeGameEnded(room) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
    room.turnDeadline = null;
    room.phase = 'ENDED';
    emitStatePerPlayer(room);
    io.to(roomChannel(room.code)).emit('chase:ended', {
      roomCode: room.code,
      winnerRole: room.gameState?.winnerRole || null,
      endReason: room.gameState?.endReason || null,
    });
    if (onGameComplete && room.partyCode) {
      try {
        onGameComplete({
          partyCode: room.partyCode,
          gameId: 'chase',
          roomCode: room.code,
          summary: {
            winnerRole: room.gameState?.winnerRole || null,
            endReason: room.gameState?.endReason || null,
          },
        });
      } catch {}
    }
    try {
      await saveChaseMatch(room);
    } catch (err) {
      const label = err?.code || err?.name || 'Error';
      console.warn('[chase:persistence] Match persistence failed:', label);
    }
  }

  async function currentAccountId() {
    const cookies = parseCookies(socket.handshake?.headers?.cookie || '');
    const account = await getUserFromToken(cookies[SESSION_COOKIE]);
    return account?.id || null;
  }

  on('chase:room:create', async (data, ack) => {
    const eligible = canStartNewPlayerMembership();
    if (!eligible.ok) return ack({ error: eligible.error });
    const name = cleanName(data.name);
    if (!name) return ack({ error: 'Enter your display name.' });
    const avatar = Number.isInteger(data.avatar) && data.avatar >= 0 && data.avatar < AVATAR_COUNT ? data.avatar : 0;
    const hostAccountId = await currentAccountId();
    const recheck = canStartNewPlayerMembership();
    if (!recheck.ok) return ack({ error: recheck.error });
    const created = chaseRoomStore.createRoom({ hostName: name, hostAvatar: avatar, hostAccountId });
    if (!created) return ack({ error: 'CHASE INDIA room limit reached. Try again later.' });
    const { room, player, sessionToken } = created;
    joinSocketToPlayer(room, player);
    ack({ ok: true, code: room.code, playerId: player.id, sessionToken });
    emitStatePerPlayer(room);
  });

  on('chase:room:join', async (data, ack) => {
    const eligible = canStartNewPlayerMembership();
    if (!eligible.ok) return ack({ error: eligible.error });
    const code = cleanRoomCode(data.code);
    const name = cleanName(data.name);
    if (!code) return ack({ error: 'Enter a valid 4-letter room code.' });
    if (!name) return ack({ error: 'Enter your display name.' });
    const room = chaseRoomStore.getRoom(code);
    if (!room) return ack({ error: 'CHASE INDIA room not found.' });
    const avatar = Number.isInteger(data.avatar) && data.avatar >= 0 && data.avatar < AVATAR_COUNT
      ? data.avatar
      : room.players.size % AVATAR_COUNT;
    const accountId = await currentAccountId();
    const recheck = canStartNewPlayerMembership();
    if (!recheck.ok) return ack({ error: recheck.error });
    const added = chaseRoomStore.addPlayer(room, { name, avatar, accountId });
    if (added.error) return ack({ error: added.error });
    joinSocketToPlayer(room, added.player);
    ack({ ok: true, code: room.code, playerId: added.player.id, sessionToken: added.sessionToken });
    emitStatePerPlayer(room);
  });

  on('chase:room:rejoin', (data, ack) => {
    const code = cleanRoomCode(data.code);
    const playerId = typeof data.playerId === 'string' ? data.playerId : '';
    const token = typeof data.sessionToken === 'string' ? data.sessionToken : '';
    const allowPartyHandoff = isSocketAuthorizedPartyHandoff(socket, partyStore, 'chase', code, playerId);
    if (!allowPartyHandoff && hasActivePartyMembership(socket, partyStore)) {
      return ack({ error: 'Leave your active party before rejoining a standalone CHASE INDIA room.' });
    }
    if (hasActiveSketchRushMembership(socket, roomStore)) {
      return ack({ error: 'Leave your active SketchRush room before rejoining CHASE INDIA.' });
    }
    if (hasActiveDisplayMembership()) return ack({ error: 'Display connections cannot rejoin as a player.' });
    if (hasActiveChaseMembership(socket, chaseRoomStore, { allowPlayerCode: code, allowPlayerId: playerId })) {
      return ack({ error: 'Socket is already attached to another active player seat.' });
    }
    const room = code ? chaseRoomStore.getRoom(code) : null;
    const player = room?.players.get(playerId);
    if (!room || !player || !verifyChaseToken(player.tokenHash, token)) {
      return ack({ error: 'Session expired or invalid.' });
    }
    joinSocketToPlayer(room, player);
    ack({ ok: true, code: room.code, playerId: player.id });
    emitStatePerPlayer(room);
  });

  on('chase:room:leave', (_, ack) => {
    const [room, player] = requirePlayer();
    if (!room || !player) return ack({ error: 'Not in a CHASE INDIA room.' });
    const code = room.code;
    leaveSocketFromChase(room, player);
    chaseRoomStore.removePlayer(room, player.id);
    ack({ ok: true });
    if (chaseRoomStore.getRoom(code)) {
      emitStatePerPlayer(room);
    } else {
      io.to(displayChannel(code)).emit('chase:display:revoked', { reason: 'room_closed' });
    }
  });

  on('chase:player:ready', (data, ack) => {
    const [room, player] = requirePlayer();
    if (!room || !player || room.phase !== 'WAITING') return ack({ error: 'Cannot change ready state now.' });
    player.ready = Boolean(data.ready);
    room.lastActivityAt = Date.now();
    ack({ ok: true, ready: player.ready });
    emitStatePerPlayer(room);
  });

  on('chase:config:update', (data, ack) => {
    const [room, player] = requireHost();
    if (!room || !player || room.phase !== 'WAITING') {
      return ack({ error: 'Only the host can update settings in the lobby.' });
    }
    try {
      const allowed = {};
      if (data.maxRounds !== undefined) allowed.maxRounds = Number(data.maxRounds);
      if (data.turnTimerSec !== undefined) allowed.turnTimerSec = Math.min(120, Math.max(15, Number(data.turnTimerSec) || 45));
      if (data.escapeUnlockRound !== undefined) allowed.escapeUnlockRound = Number(data.escapeUnlockRound);
      if (Array.isArray(data.revealRounds)) allowed.revealRounds = data.revealRounds;
      room.config = validateChaseConfig({ ...room.config, ...allowed });
      room.lastActivityAt = Date.now();
      ack({ ok: true, config: room.config });
      emitStatePerPlayer(room);
    } catch (err) {
      ack({ error: err?.message || 'Invalid configuration.' });
    }
  });

  on('chase:game:start', (_, ack) => {
    const [room, player] = requireHost();
    if (!room || !player) return ack({ error: 'Only the host can start the game.' });
    if (room.phase !== 'WAITING') return ack({ error: 'Game already started.' });
    if (room.players.size < room.config.minPlayers) {
      return ack({ error: `Need at least ${room.config.minPlayers} players to start.` });
    }
    const allReady = [...room.players.values()].every(p => p.ready || p.id === room.hostId);
    if (!allReady) return ack({ error: 'All players must be ready.' });

    const playerList = [...room.players.values()].map(p => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      rejoinSecret: p.tokenHash, // never serialized by Phase 1 allowlist serializers
    }));

    room.gameState = createGame({
      players: playerList,
      map: loadChaseMap(),
      configOverrides: room.config,
    });
    room.phase = 'ACTIVE';
    room.matchId = `chase-${randomUUID()}`;
    room.matchStartedAt = Date.now();
    room.matchPersisted = false;
    room.lastActivityAt = Date.now();

    scheduleTurnTimer(room);
    ack({ ok: true });
    emitStatePerPlayer(room);
  });

  on('chase:move:request', (data, ack) => {
    const [room, player] = requirePlayer();
    if (!room || !player || !room.gameState) return ack({ error: 'No active CHASE INDIA game.' });

    const toNodeId = typeof data.toNodeId === 'string' ? data.toNodeId.trim() : '';
    const transport = typeof data.transport === 'string' ? data.transport.trim() : '';
    const actionId = typeof data.actionId === 'string' ? data.actionId.trim().slice(0, 64) : null;
    if (!toNodeId || !transport) return ack({ error: 'Missing destination or transport.' });

    try {
      const result = submitMove(room.gameState, {
        playerId: player.id,
        toNodeId,
        transport,
        useBlack: Boolean(data.useBlack),
        useDouble: Boolean(data.useDouble),
        actionId,
      }, loadChaseMap());

      room.lastActivityAt = Date.now();
      if (result.outcome) {
        finalizeGameEnded(room);
      } else {
        scheduleTurnTimer(room);
        emitStatePerPlayer(room);
      }
      ack({ ok: true, awaitingSecondMove: Boolean(result.awaitingSecondMove) });
    } catch (err) {
      if (err instanceof ChaseError) {
        socket.emit('chase:error', { code: err.code, message: err.message });
        return ack({ error: err.message, code: err.code });
      }
      throw err;
    }
  });

  on('chase:ability:use', (data, ack) => {
    const [room, player] = requirePlayer();
    if (!room || !player || !room.gameState) return ack({ error: 'No active CHASE INDIA game.' });

    const abilityId = typeof data.abilityId === 'string' ? data.abilityId.trim() : '';
    const actionId = typeof data.actionId === 'string' ? data.actionId.trim().slice(0, 64) : null;
    const target = data.target && typeof data.target === 'object' ? {
      nodeId: typeof data.target.nodeId === 'string' ? data.target.nodeId.trim() : undefined,
      edgeId: typeof data.target.edgeId === 'string' ? data.target.edgeId.trim() : undefined,
      regionId: typeof data.target.regionId === 'string' ? data.target.regionId.trim() : undefined,
    } : null;

    try {
      const result = useAbility(room.gameState, {
        playerId: player.id,
        abilityId,
        target,
        actionId,
      }, loadChaseMap());
      room.lastActivityAt = Date.now();
      emitStatePerPlayer(room);
      ack({ ok: true, message: result.message, outcome: { abilityId, found: result.outcome?.found, regionName: result.outcome?.regionName } });
    } catch (err) {
      if (err instanceof ChaseError) {
        socket.emit('chase:error', { code: err.code, message: err.message });
        return ack({ error: err.message, code: err.code });
      }
      throw err;
    }
  });

  on('chase:chat:send', (data, ack) => {
    const [room, player] = requirePlayer();
    if (!room || !player) return ack({ error: 'Not in a CHASE INDIA room.' });
    const raw = typeof data.text === 'string' ? data.text.trim() : '';
    if (!raw) return ack({ error: 'Message cannot be empty.' });
    const text = raw.slice(0, 140);
    const entry = {
      id: randomUUID(),
      playerId: player.id,
      name: player.name,
      text,
      ts: Date.now(),
    };
    chaseRoomStore.pushChat(room, entry);
    io.to(roomChannel(room.code)).emit('chase:chat', entry);
    ack({ ok: true });
  });

  on('chase:game:rematch', (_, ack) => {
    const [room, player] = requireHost();
    if (!room || !player) return ack({ error: 'Only the host can start a rematch.' });
    if (room.phase !== 'ENDED') return ack({ error: 'Game has not ended yet.' });
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
    room.phase = 'WAITING';
    room.gameState = null;
    room.matchId = null;
    room.matchStartedAt = null;
    room.matchPersisted = false;
    for (const p of room.players.values()) {
      p.ready = p.id === room.hostId;
      if (!p.online) chaseRoomStore.removePlayer(room, p.id);
    }
    room.lastActivityAt = Date.now();
    ack({ ok: true });
    emitStatePerPlayer(room);
  });

  // ---- Phase 6.2 Host-Approved Read-Only TV Display Events ----
  on('chase:display:pair:request', (data, ack) => {
    const eligible = canStartDisplayMembership();
    if (!eligible.ok) return ack({ error: eligible.error });
    const code = cleanRoomCode(data.code);
    if (!code) return ack({ error: 'Invalid room code.' });
    const room = chaseRoomStore.getRoom(code);
    if (!room) return ack({ error: 'Room not found or unavailable.' });

    const created = chaseRoomStore.createPairingRequest(room, socket.id, expired => {
      io.to(expired.socketId).emit('chase:display:pair:expired', { pairingCode: expired.pairingCode });
      emitStatePerPlayer(room);
    });
    if (created.error) return ack({ error: created.error });

    socket.data ||= {};
    socket.data.chaseRole = 'display';
    socket.data.chasePendingPairCode = room.code;
    socket.emit('chase:display:pair:pending', {
      roomCode: room.code,
      pairingCode: created.pairingCode,
      expiresAt: created.expiresAt,
    });
    ack({ ok: true, roomCode: room.code, pairingCode: created.pairingCode, expiresAt: created.expiresAt });
    // Notify host of pending request via private unicast state
    emitStatePerPlayer(room);
  });

  on('chase:display:pair:cancel', (_, ack) => {
    const code = socket.data?.chasePendingPairCode;
    const room = code ? chaseRoomStore.getRoom(code) : null;
    if (room) {
      chaseRoomStore.cancelPairingRequest(room, socket.id);
      emitStatePerPlayer(room);
    }
    if (socket.data) {
      delete socket.data.chasePendingPairCode;
      // Clear temporary display role only if no established display session exists.
      if (socket.data.chaseRole === 'display' && !socket.data.chaseDisplayId && !socket.data.chaseDisplayCode) {
        delete socket.data.chaseRole;
      }
    }
    ack({ ok: true });
  });

  on('chase:display:pair:approve', (data, ack) => {
    const [room, host] = requireHost();
    if (!room || !host) return ack({ error: 'Only the room host can approve TV displays.' });
    const pairingCode = typeof data.pairingCode === 'string' ? data.pairingCode.trim() : '';
    if (!pairingCode) return ack({ error: 'Missing pairing code.' });

    const approved = chaseRoomStore.approvePairingRequest(room, pairingCode);
    if (approved.error) return ack({ error: approved.error });

    // Deliver display credential ONLY to the specific TV socket that initiated pairing
    const targetSocket = io.sockets.sockets.get(approved.socketId);
    if (!targetSocket) {
      chaseRoomStore.revokeDisplay(room, approved.displayId);
      emitStatePerPlayer(room);
      return ack({ error: 'TV display disconnected before approval completed.' });
    }

    targetSocket.data ||= {};
    targetSocket.data.chaseRole = 'display';
    targetSocket.data.chaseDisplayCode = room.code;
    targetSocket.data.chaseDisplayId = approved.displayId;
    delete targetSocket.data.chasePendingPairCode;
    targetSocket.join([displayChannel(room.code), displayItemChannel(approved.displayId)]);

    targetSocket.emit('chase:display:pair:approved', {
      roomCode: room.code,
      displayId: approved.displayId,
      displayToken: approved.displayToken,
      label: approved.label,
    });
    const displayPayload = serializeForDisplay(room);
    if (displayPayload) targetSocket.emit('chase:display:state', displayPayload);

    ack({ ok: true, displayId: approved.displayId, label: approved.label });
    emitStatePerPlayer(room);
  });

  on('chase:display:join', (data, ack) => {
    const code = cleanRoomCode(data.code);
    const displayId = typeof data.displayId === 'string' ? data.displayId.trim() : '';
    const displayToken = typeof data.displayToken === 'string' ? data.displayToken : '';
    const eligible = canStartDisplayMembership({ allowDisplayCode: code, allowDisplayId: displayId });
    if (!eligible.ok) return ack({ error: eligible.error });
    const room = code ? chaseRoomStore.getRoom(code) : null;
    const session = chaseRoomStore.verifyDisplaySession(room, displayId, displayToken);
    if (!room || !session) return ack({ error: 'Unauthorized or expired display session.' });

    joinSocketToDisplay(room, session);
    const displayPayload = serializeForDisplay(room);
    if (displayPayload) socket.emit('chase:display:state', displayPayload);
    ack({ ok: true, roomCode: room.code, displayId: session.id, label: session.label });
  });

  on('chase:display:rejoin', (data, ack) => {
    const code = cleanRoomCode(data.code);
    const displayId = typeof data.displayId === 'string' ? data.displayId.trim() : '';
    const displayToken = typeof data.displayToken === 'string' ? data.displayToken : '';
    const eligible = canStartDisplayMembership({ allowDisplayCode: code, allowDisplayId: displayId });
    if (!eligible.ok) return ack({ error: eligible.error });
    const room = code ? chaseRoomStore.getRoom(code) : null;
    const session = chaseRoomStore.verifyDisplaySession(room, displayId, displayToken);
    if (!room || !session) return ack({ error: 'Display session expired or revoked.' });

    joinSocketToDisplay(room, session);
    const displayPayload = serializeForDisplay(room);
    if (displayPayload) socket.emit('chase:display:state', displayPayload);
    ack({ ok: true, roomCode: room.code, displayId: session.id, label: session.label });
  });

  on('chase:display:revoke', (data, ack) => {
    const [room, host] = requireHost();
    if (!room || !host) return ack({ error: 'Only the host can revoke TV displays.' });
    const displayId = typeof data.displayId === 'string' ? data.displayId.trim() : '';
    const removed = chaseRoomStore.revokeDisplay(room, displayId);
    if (!removed) return ack({ error: 'Display not found.' });

    io.to(displayItemChannel(displayId)).emit('chase:display:revoked', { reason: 'revoked_by_host' });
    io.in(displayItemChannel(displayId)).socketsLeave([displayChannel(room.code), displayItemChannel(displayId)]);
    ack({ ok: true });
    emitStatePerPlayer(room);
  });

  on('chase:display:revoke-all', (_, ack) => {
    const [room, host] = requireHost();
    if (!room || !host) return ack({ error: 'Only the host can revoke TV displays.' });
    chaseRoomStore.revokeAllDisplays(room);
    io.to(displayChannel(room.code)).emit('chase:display:revoked', { reason: 'revoked_all_by_host' });
    io.in(displayChannel(room.code)).socketsLeave(displayChannel(room.code));
    ack({ ok: true });
    emitStatePerPlayer(room);
  });

  socket.on('disconnect', async () => {
    // TV display disconnect must NEVER affect player seats, host, turns, or game timers.
    if (socket.data?.chaseRole === 'display') {
      const pairCode = socket.data?.chasePendingPairCode;
      if (pairCode) {
        const pairRoom = chaseRoomStore.getRoom(pairCode);
        if (pairRoom) {
          chaseRoomStore.cancelPairingRequest(pairRoom, socket.id);
          emitStatePerPlayer(pairRoom);
        }
      }
      leaveDisplaySocket();
      return;
    }
    try {
      const [room, player] = requirePlayer();
      if (!room || !player) return;
      const remaining = await io.in(privChannel(player.id)).fetchSockets();
      if (remaining.length > 0) return;
      player.online = false;
      player.disconnectedAt = Date.now();
      clearTimeout(player.graceTimer);
      const graceMs = (Number(room.config.reconnectGraceSec) || 90) * 1000;
      player.graceTimer = setTimeout(() => {
        if (!player.online && room.phase === 'WAITING') {
          chaseRoomStore.removePlayer(room, player.id);
          if (chaseRoomStore.getRoom(room.code)) emitStatePerPlayer(room);
        }
      }, graceMs);
      player.graceTimer.unref?.();
      emitStatePerPlayer(room);
    } catch {}
  });
}
