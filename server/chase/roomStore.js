import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'crypto';
import { DEFAULT_CHASE_CONFIG } from './config.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // excludes I, O
const PAIR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_CHAT_HISTORY = 50;
const MAX_CHASE_ROOMS = 200;
export const MAX_DISPLAYS_PER_ROOM = 3;
export const PAIRING_TTL_MS = 2 * 60 * 1000;

export function hashChaseToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function generateChaseToken() {
  return randomBytes(32).toString('base64url');
}

export function verifyChaseToken(storedHashHex, candidateToken) {
  if (typeof storedHashHex !== 'string' || typeof candidateToken !== 'string' || !candidateToken) return false;
  try {
    const candidateHashHex = hashChaseToken(candidateToken);
    const a = Buffer.from(storedHashHex, 'hex');
    const b = Buffer.from(candidateHashHex, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function createChaseRoomStore({ maxRooms = MAX_CHASE_ROOMS, idleMinutes = 15, now = () => Date.now() } = {}) {
  const rooms = new Map();

  function generateCode() {
    if (rooms.size >= maxRooms) return null;
    for (let attempt = 0; attempt < 200; attempt++) {
      const code = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
      if (!rooms.has(code)) return code;
    }
    return null;
  }

  function createRoom({ hostName, hostAvatar = 0, hostAccountId = null, codeOverride = null } = {}) {
    if (rooms.size >= maxRooms) return null;
    const code = codeOverride || generateCode();
    if (!code || rooms.has(code)) return null;

    const hostToken = generateChaseToken();
    const hostPlayer = {
      id: `cp-${randomUUID()}`,
      name: String(hostName || 'Host').slice(0, 20),
      avatar: Number.isInteger(hostAvatar) ? hostAvatar : 0,
      accountId: hostAccountId || null,
      ready: true, // Host auto-ready in lobby
      online: true,
      disconnectedAt: null,
      graceTimer: null,
      tokenHash: hashChaseToken(hostToken),
    };

    const room = {
      code,
      phase: 'WAITING', // 'WAITING' | 'ACTIVE' | 'ENDED'
      hostId: hostPlayer.id,
      players: new Map([[hostPlayer.id, hostPlayer]]),
      config: {
        ...DEFAULT_CHASE_CONFIG,
        fugitiveTickets: { ...DEFAULT_CHASE_CONFIG.fugitiveTickets },
        detectiveTickets: { ...DEFAULT_CHASE_CONFIG.detectiveTickets },
        revealRounds: [...DEFAULT_CHASE_CONFIG.revealRounds],
      },
      gameState: null, // Strictly private server-authoritative Phase 1 engine state
      displays: new Map(), // displayId -> { id, roomCode, tokenHash, label, createdAt, authorized }
      pendingPairings: new Map(), // pairingCode -> { pairingCode, roomCode, socketId, createdAt, expiresAt, used, timer }
      turnTimer: null,
      matchId: null,
      matchStartedAt: null,
      matchPersisted: false,
      chat: [],
      idle: 0,
      createdAt: now(),
      lastActivityAt: now(),
    };

    rooms.set(code, room);
    return { room, player: hostPlayer, sessionToken: hostToken };
  }

  function addPlayer(room, { name, avatar = 0, accountId = null } = {}) {
    if (!room) return { error: 'Room not found.' };
    if (room.phase !== 'WAITING') return { error: 'Game has already started.' };
    if (room.players.size >= room.config.maxPlayers) return { error: 'Room is full.' };

    const token = generateChaseToken();
    const player = {
      id: `cp-${randomUUID()}`,
      name: String(name || 'Player').slice(0, 20),
      avatar: Number.isInteger(avatar) ? avatar : room.players.size % 24,
      accountId: accountId || null,
      ready: false,
      online: true,
      disconnectedAt: null,
      graceTimer: null,
      tokenHash: hashChaseToken(token),
    };
    room.players.set(player.id, player);
    room.lastActivityAt = now();
    return { player, sessionToken: token };
  }

  function removePlayer(room, playerId) {
    const p = room?.players.get(playerId);
    if (!p) return null;
    clearTimeout(p.graceTimer);
    p.graceTimer = null;
    room.players.delete(playerId);
    if (room.hostId === playerId) {
      const nextHost = [...room.players.values()].find(q => q.online) || [...room.players.values()][0] || null;
      room.hostId = nextHost ? nextHost.id : null;
      if (nextHost && room.phase === 'WAITING') nextHost.ready = true;
    }
    room.lastActivityAt = now();
    if (room.players.size === 0) {
      deleteRoom(room.code);
    }
    return p;
  }

  function pushChat(room, entry) {
    room.chat.push(entry);
    if (room.chat.length > MAX_CHAT_HISTORY) {
      room.chat.splice(0, room.chat.length - MAX_CHAT_HISTORY);
    }
    room.lastActivityAt = now();
  }

  function generatePairingCode(room) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const code = Array.from({ length: 6 }, () => PAIR_ALPHABET[randomInt(PAIR_ALPHABET.length)]).join('');
      if (!room.pendingPairings.has(code)) return code;
    }
    return null;
  }

  function createPairingRequest(room, socketId, onExpire) {
    if (!room || !socketId) return { error: 'Invalid pairing request.' };
    if (room.displays.size >= MAX_DISPLAYS_PER_ROOM) {
      return { error: `Maximum of ${MAX_DISPLAYS_PER_ROOM} TV displays reached for this room.` };
    }
    // Clear any existing pending request from the same socket
    for (const [k, req] of room.pendingPairings) {
      if (req.socketId === socketId) {
        clearTimeout(req.timer);
        room.pendingPairings.delete(k);
      }
    }
    const pairingCode = generatePairingCode(room);
    if (!pairingCode) return { error: 'Unable to allocate pairing code. Try again.' };
    const createdAt = now();
    const expiresAt = createdAt + PAIRING_TTL_MS;
    const timer = setTimeout(() => {
      const pending = room.pendingPairings.get(pairingCode);
      if (pending && !pending.used) {
        room.pendingPairings.delete(pairingCode);
        if (onExpire) onExpire(pending);
      }
    }, PAIRING_TTL_MS);
    timer.unref?.();

    const req = { pairingCode, roomCode: room.code, socketId, createdAt, expiresAt, used: false, timer };
    room.pendingPairings.set(pairingCode, req);
    return { ok: true, pairingCode, expiresAt };
  }

  function cancelPairingRequest(room, socketId) {
    if (!room) return;
    for (const [k, req] of room.pendingPairings) {
      if (req.socketId === socketId) {
        clearTimeout(req.timer);
        room.pendingPairings.delete(k);
      }
    }
  }

  function approvePairingRequest(room, pairingCode) {
    if (!room || typeof pairingCode !== 'string') return { error: 'Invalid pairing code.' };
    const clean = pairingCode.trim().toUpperCase();
    const req = room.pendingPairings.get(clean);
    if (!req || req.roomCode !== room.code || req.used || req.expiresAt <= now()) {
      if (req) {
        clearTimeout(req.timer);
        room.pendingPairings.delete(clean);
      }
      return { error: 'Pairing request not found or expired.' };
    }
    if (room.displays.size >= MAX_DISPLAYS_PER_ROOM) {
      return { error: `Maximum of ${MAX_DISPLAYS_PER_ROOM} TV displays reached.` };
    }
    req.used = true;
    clearTimeout(req.timer);
    room.pendingPairings.delete(clean);

    const displayToken = generateChaseToken();
    const displayId = `cd-${randomUUID()}`;
    const session = {
      id: displayId,
      roomCode: room.code,
      tokenHash: hashChaseToken(displayToken),
      label: `TV ${room.displays.size + 1}`,
      createdAt: now(),
      authorized: true,
    };
    room.displays.set(displayId, session);
    return { ok: true, displayId, displayToken, socketId: req.socketId, label: session.label };
  }

  function verifyDisplaySession(room, displayId, candidateToken) {
    if (!room || typeof displayId !== 'string' || typeof candidateToken !== 'string') return null;
    const session = room.displays.get(displayId);
    if (!session || !session.authorized || session.roomCode !== room.code) return null;
    if (!verifyChaseToken(session.tokenHash, candidateToken)) return null;
    return session;
  }

  function revokeDisplay(room, displayId) {
    if (!room) return null;
    const session = room.displays.get(displayId);
    if (!session) return null;
    session.authorized = false;
    room.displays.delete(displayId);
    return session;
  }

  function revokeAllDisplays(room) {
    if (!room) return [];
    const list = [...room.displays.values()];
    for (const s of list) s.authorized = false;
    room.displays.clear();
    for (const req of room.pendingPairings.values()) clearTimeout(req.timer);
    room.pendingPairings.clear();
    return list;
  }

  function listDisplaySummary(room) {
    if (!room) return { displays: [], pendingPairings: [] };
    return {
      displays: [...room.displays.values()].map(d => ({
        id: d.id,
        label: d.label,
        createdAt: d.createdAt,
      })),
      pendingPairings: [...room.pendingPairings.values()]
        .filter(r => !r.used && r.expiresAt > now())
        .map(r => ({
          pairingCode: r.pairingCode,
          expiresAt: r.expiresAt,
        })),
    };
  }

  function clearRoomTimers(room) {
    if (!room) return;
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
    for (const p of room.players.values()) {
      clearTimeout(p.graceTimer);
      p.graceTimer = null;
    }
    for (const req of room.pendingPairings.values()) {
      clearTimeout(req.timer);
    }
    room.pendingPairings.clear();
    room.displays.clear();
  }

  function deleteRoom(code) {
    const r = rooms.get(code);
    if (!r) return;
    clearRoomTimers(r);
    rooms.delete(code);
  }

  function getRoom(code) {
    return rooms.get(code) || null;
  }

  function startIdleCleanup() {
    const timer = setInterval(() => {
      const cutoff = now() - idleMinutes * 60 * 1000;
      for (const [code, r] of rooms) {
        const anyOnline = [...r.players.values()].some(p => p.online);
        if (!anyOnline && r.lastActivityAt <= cutoff) {
          deleteRoom(code);
        }
      }
    }, 60 * 1000);
    timer.unref?.();
    return timer;
  }

  return {
    rooms,
    generateCode,
    createRoom,
    addPlayer,
    removePlayer,
    pushChat,
    createPairingRequest,
    cancelPairingRequest,
    approvePairingRequest,
    verifyDisplaySession,
    revokeDisplay,
    revokeAllDisplays,
    listDisplaySummary,
    clearRoomTimers,
    deleteRoom,
    getRoom,
    startIdleCleanup,
    size: () => rooms.size,
  };
}
