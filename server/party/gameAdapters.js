import { randomUUID } from 'crypto';
import { generateSessionToken } from '../validation.js';
import { AVATAR_COUNT } from '../config.js';

/**
 * Game Adapter Architecture (Phase 10 + Phase 12 Participant Handoff).
 * Connects the shared party container to independent game implementations
 * without merging their gameplay rules, state machines, or private data.
 */

export function createGameAdapterRegistry(initialAdapters = []) {
  const adapters = new Map();

  function register(adapter) {
    if (!adapter || typeof adapter.id !== 'string' || !adapter.id.trim()) {
      throw new Error('Game adapter must define a non-empty string id.');
    }
    const id = adapter.id.trim().toLowerCase();
    for (const fn of ['isAvailable', 'canStart', 'createSession', 'getPublicState', 'handleComplete', 'returnToLobby', 'cleanup']) {
      if (typeof adapter[fn] !== 'function') {
        throw new Error(`Game adapter "${id}" is missing required method: ${fn}`);
      }
    }
    adapters.set(id, adapter);
    return adapter;
  }

  function get(gameId) {
    if (typeof gameId !== 'string') return null;
    return adapters.get(gameId.trim().toLowerCase()) || null;
  }

  function list() {
    return [...adapters.values()].map(a => ({
      id: a.id,
      name: a.name,
      minPlayers: a.minPlayers,
      maxPlayers: a.maxPlayers,
      available: Boolean(a.isAvailable()),
    }));
  }

  for (const a of initialAdapters) register(a);
  return { register, get, list };
}

/**
 * SketchRush compatibility adapter.
 * Creates and cleans up an independent SketchRush room inside `roomStore`
 * without altering existing SketchRush event names or gameplay rules.
 */
export function createSketchRushAdapter({ roomStore, engine = null } = {}) {
  return {
    id: 'sketchrush',
    name: 'SketchRush',
    minPlayers: 2,
    maxPlayers: 10,
    isAvailable() {
      return Boolean(roomStore);
    },
    canStart(party) {
      const count = party?.participants?.size || 0;
      if (count < 2) return { ok: false, error: 'SketchRush requires at least 2 players.' };
      if (count > 10) return { ok: false, error: 'SketchRush supports at most 10 players.' };
      if (!roomStore) return { ok: false, error: 'SketchRush room store unavailable.' };
      return { ok: true };
    },
    createSession(party) {
      const code = roomStore.generateCode();
      if (!code) throw new Error('SketchRush room limit reached.');
      const room = roomStore.createRoom(code, false);
      if (!room) throw new Error('SketchRush room limit reached.');
      room.partyId = party.id;
      room.partyCode = party.code;
      const maxPlayers = roomStore.maxPlayersFor(room);
      const handoffs = new Map();
      const usedAvatars = new Set();
      for (const participant of party.participants.values()) {
        if (room.players.size >= maxPlayers) {
          roomStore.deleteRoom(room.code, r => engine?.clearRoomTimers?.(r));
          throw new Error(`SketchRush supports at most ${maxPlayers} players.`);
        }
        const avatar = Number.isInteger(participant.avatar) && !usedAvatars.has(participant.avatar) && participant.avatar < AVATAR_COUNT
          ? participant.avatar
          : ([...Array(AVATAR_COUNT).keys()].find(i => !usedAvatars.has(i)) ?? 0);
        usedAvatars.add(avatar);
        const sessionToken = generateSessionToken();
        const player = {
          id: randomUUID(),
          accountId: participant.accountId || null,
          sessionToken,
          name: participant.name,
          avatar,
          frame: 'none',
          score: 0,
          ready: false,
          online: false,
        };
        room.players.set(player.id, player);
        if (!room.hostId && participant.id === party.hostId) {
          room.hostId = player.id;
        }
        handoffs.set(participant.id, {
          gameId: 'sketchrush',
          roomCode: room.code,
          playerId: player.id,
          sessionToken,
          route: `/play/${room.code}`,
        });
      }
      return {
        gameId: 'sketchrush',
        roomCode: room.code,
        displayRoute: `/tv/${room.code}`,
        partyId: party.id,
        startedAt: Date.now(),
        room,
        handoffs,
      };
    },
    getPublicState(session) {
      if (!session?.room) return null;
      return {
        gameId: 'sketchrush',
        roomCode: session.roomCode,
        phase: session.room.phase,
        playerCount: session.room.players.size,
      };
    },
    handleComplete(_party, session) {
      return { ok: true, gameId: 'sketchrush', roomCode: session?.roomCode || null };
    },
    returnToLobby(_party, session) {
      this.cleanup(session);
      return { ok: true };
    },
    cleanup(session) {
      if (session?.roomCode && roomStore?.getRoom(session.roomCode)) {
        roomStore.deleteRoom(session.roomCode, r => engine?.clearRoomTimers?.(r));
      }
    },
  };
}

/**
 * CHASE INDIA compatibility adapter.
 * Creates and cleans up an independent CHASE INDIA room inside `chaseRoomStore`
 * without altering CHASE rules, serializers, or TV privacy allowlists.
 */
export function createChaseAdapter({ chaseRoomStore } = {}) {
  return {
    id: 'chase',
    name: 'CHASE INDIA',
    minPlayers: 3,
    maxPlayers: 8,
    isAvailable() {
      return Boolean(chaseRoomStore);
    },
    canStart(party) {
      const count = party?.participants?.size || 0;
      if (count < 3) return { ok: false, error: 'CHASE INDIA requires at least 3 players.' };
      if (count > 8) return { ok: false, error: 'CHASE INDIA supports at most 8 players.' };
      if (!chaseRoomStore) return { ok: false, error: 'CHASE INDIA room store unavailable.' };
      return { ok: true };
    },
    createSession(party) {
      const host = party.participants.get(party.hostId);
      const created = chaseRoomStore.createRoom({
        hostName: host?.name || 'Host',
        hostAvatar: host?.avatar || 0,
        hostAccountId: host?.accountId || null,
      });
      if (!created) throw new Error('CHASE INDIA room limit reached.');
      const { room, player: hostPlayer, sessionToken: hostToken } = created;
      room.partyId = party.id;
      room.partyCode = party.code;

      const handoffs = new Map();
      handoffs.set(party.hostId, {
        gameId: 'chase',
        roomCode: room.code,
        playerId: hostPlayer.id,
        sessionToken: hostToken,
        route: `/chase/${room.code}`,
      });

      for (const participant of party.participants.values()) {
        if (participant.id === party.hostId) continue;
        const added = chaseRoomStore.addPlayer(room, {
          name: participant.name,
          avatar: participant.avatar,
          accountId: participant.accountId || null,
        });
        if (added.error) {
          chaseRoomStore.clearRoomTimers?.(room);
          chaseRoomStore.revokeAllDisplays?.(room);
          chaseRoomStore.rooms?.delete(room.code);
          throw new Error(added.error);
        }
        handoffs.set(participant.id, {
          gameId: 'chase',
          roomCode: room.code,
          playerId: added.player.id,
          sessionToken: added.sessionToken,
          route: `/chase/${room.code}`,
        });
      }

      return {
        gameId: 'chase',
        roomCode: room.code,
        displayRoute: `/chase/display/${room.code}`,
        partyId: party.id,
        startedAt: Date.now(),
        room,
        handoffs,
      };
    },
    getPublicState(session) {
      if (!session?.room) return null;
      return {
        gameId: 'chase',
        roomCode: session.room.code,
        phase: session.room.phase,
        playerCount: session.room.players.size,
      };
    },
    handleComplete(_party, session) {
      return { ok: true, gameId: 'chase', roomCode: session?.roomCode || null };
    },
    returnToLobby(_party, session) {
      this.cleanup(session);
      return { ok: true };
    },
    cleanup(session) {
      if (session?.room && chaseRoomStore?.getRoom(session.roomCode)) {
        chaseRoomStore.clearRoomTimers?.(session.room);
        chaseRoomStore.revokeAllDisplays?.(session.room);
        chaseRoomStore.rooms?.delete(session.roomCode);
      }
    },
  };
}
