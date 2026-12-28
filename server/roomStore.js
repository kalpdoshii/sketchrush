import { randomInt } from 'crypto';
import { ROOM_LIMITS } from './config.js';

export function createRoomStore() {
  const rooms = new Map();

  function maxPlayersFor(room) {
    return room.isPublic ? ROOM_LIMITS.MAX_PLAYERS_PUBLIC : ROOM_LIMITS.MAX_PLAYERS_PRIVATE;
  }

  function generateCode() {
    if (rooms.size >= ROOM_LIMITS.MAX_ROOMS) return null;
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    for (let attempt = 0; attempt < 200; attempt++) {
      const code = Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('');
      if (!rooms.has(code)) return code;
    }
    return null;
  }

  function createRoom(code, isPublic = false) {
    if (rooms.size >= ROOM_LIMITS.MAX_ROOMS) return null;
    const room = {
      code,
      isPublic,
      players: new Map(),
      phase: 'WAITING',
      rounds: 2,
      round: 0,
      turn: 0,
      turns: 0,
      idle: 0,
      queue: [],
      correct: [],
      strokes: [],
      redoStrokes: [],
      feed: [],
      hints: new Set(),
      used: new Set(),
      customWords: [],
      word: '',
      endsAt: 0,
    };
    rooms.set(code, room);
    return room;
  }

  function getRoom(code) {
    return rooms.get(code);
  }

  function deleteRoom(code, onCleanup) {
    const r = rooms.get(code);
    if (!r) return;
    if (onCleanup) onCleanup(r);
    rooms.delete(code);
  }

  function findOpenPublicRoom(onlineFn) {
    return [...rooms.values()].find(
      room => room.isPublic && !room.locked && room.phase === 'WAITING'
        && room.players.size < ROOM_LIMITS.MAX_PLAYERS_PUBLIC
        && onlineFn(room).length < ROOM_LIMITS.MAX_PLAYERS_PUBLIC
    );
  }

  function startIdleCleanup(io, onCleanup) {
    return setInterval(() => {
      for (const [code, r] of rooms) {
        r.idle = io.sockets.adapter.rooms.has(code) ? 0 : r.idle + 1;
        if (r.idle >= ROOM_LIMITS.IDLE_MINUTES) {
          deleteRoom(code, onCleanup);
        }
      }
    }, 60000);
  }

  return {
    rooms,
    maxPlayersFor,
    generateCode,
    createRoom,
    getRoom,
    deleteRoom,
    findOpenPublicRoom,
    startIdleCleanup,
    size: () => rooms.size,
  };
}
