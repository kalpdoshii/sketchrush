import os from 'os';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { performance, monitorEventLoopDelay } from 'perf_hooks';
import { io } from '../client/node_modules/socket.io-client/build/esm/index.js';

import { initAsyncDatabase, closeAsyncDatabase, getAsyncDb } from './db.js';
import { createRoomStore } from './roomStore.js';
import { getLeaderboard, searchUsers } from './social.js';
import { getMatchHistory, recordMatchResult, claimDailyChallenge } from './progression.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sketchrush-bench-'));
const dbFile = path.join(tmpDir, 'bench.db');
const sockDbFile = path.join(tmpDir, 'sock-bench.db');

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

function mb(bytes) {
  return Number((bytes / (1024 * 1024)).toFixed(2));
}

async function cleanupTmp() {
  try { await closeAsyncDatabase(); } catch {}
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
}

async function benchSqlite() {
  const db = await initAsyncDatabase({ customPath: dbFile });
  console.log(`\n--- 1. Database Benchmark [driver=${db.driver}, local=true] (500 users, 1,000 matches, 4,000 match_players) ---`);

  const userIds = [];
  const tSeed = performance.now();
  const now = Date.now();
  await db.transaction(async tx => {
    for (let i = 0; i < 500; i++) {
      const id = `u-${i}`;
      userIds.push(id);
      const xp = Math.floor(Math.random() * 5000);
      const wins = Math.floor(Math.random() * 40);
      const mp = wins + Math.floor(Math.random() * 40);
      await tx.run(
        `INSERT INTO users (id, username, display_name, is_guest, xp, level, matches_played, wins, losses, correct_guesses, created_at)
         VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
        [id, `user_${i}`, `Player ${i}`, xp, Math.max(1, Math.floor(xp / 250)), mp, wins, mp - wins, mp * 2, now - i * 60000]
      );
    }
    for (let m = 0; m < 1000; m++) {
      const mid = `m-${m}`;
      const ageMs = (m % 45) * 24 * 60 * 60 * 1000; // spread across 45 days
      const base = (m * 4) % 500;
      await tx.run(
        `INSERT INTO matches (id, room_code, mode, duration_ms, winner_user_id, player_count, created_at)
         VALUES (?, ?, ?, 60000, ?, 4, ?)`,
        [mid, 'BNCH', m % 2 === 0 ? 'classic' : 'speed', userIds[base], now - ageMs]
      );
      for (let k = 0; k < 4; k++) {
        const uid = userIds[(base + k) % 500];
        await tx.run(
          `INSERT INTO match_players (match_id, user_id, display_name, score, placement, correct_guesses, xp_earned)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [mid, uid, `Player ${k}`, 500 - k * 100, k + 1, 3 - Math.min(3, k), k === 0 ? 120 : 50]
        );
      }
    }
    for (let i = 1; i <= 25; i++) {
      await tx.run(
        `INSERT INTO friendships (requester_id, addressee_id, status, created_at, updated_at) VALUES (?, ?, 'accepted', ?, ?)`,
        [userIds[0], userIds[i], now, now]
      );
    }
  });
  const seedMs = (performance.now() - tSeed).toFixed(2);
  console.log(`Seeded dataset in ${seedMs} ms (DB size: ${mb(fs.statSync(dbFile).size)} MB)`);

  const timeOp = async (label, runs, fn) => {
    const samples = [];
    for (let i = 0; i < runs; i++) {
      const t0 = performance.now();
      await fn(i);
      samples.push(performance.now() - t0);
    }
    console.log(`  ${label.padEnd(36)} p50=${percentile(samples, 50)}ms  p95=${percentile(samples, 95)}ms  max=${percentile(samples, 100)}ms (${runs} runs)`);
  };

  await timeOp('Leaderboard global all-time XP', 50, () => getLeaderboard({ scope: 'global', metric: 'xp', period: 'all', pageSize: 20 }));
  await timeOp('Leaderboard global weekly XP', 50, () => getLeaderboard({ scope: 'global', metric: 'xp', period: 'weekly', pageSize: 20 }));
  await timeOp('Leaderboard friends monthly wins', 50, () => getLeaderboard({ scope: 'friends', metric: 'wins', period: 'monthly', userId: userIds[0], pageSize: 20 }));
  await timeOp('Match history (user 0, limit 20)', 50, () => getMatchHistory(userIds[0], 20));
  await timeOp('User search ("user_12")', 50, () => searchUsers(userIds[0], 'user_12', 15));
  await timeOp('recordMatchResult (4 players tx)', 25, (i) => recordMatchResult({
    matchId: `bench-write-${i}-${crypto.randomUUID()}`,
    roomCode: 'WR01',
    mode: 'classic',
    durationMs: 45000,
    participants: [
      { userId: userIds[0], displayName: 'P0', score: 600, correctGuesses: 2 },
      { userId: userIds[1], displayName: 'P1', score: 400, correctGuesses: 1 },
      { userId: userIds[2], displayName: 'P2', score: 200, correctGuesses: 0 },
      { userId: userIds[3], displayName: 'P3', score: 100, correctGuesses: 0 },
    ],
  }));
  await timeOp('claimDailyChallenge (unique date)', 10, (i) => {
    const d = new Date(Date.UTC(2026, 5, 1 + i));
    return claimDailyChallenge(userIds[0], d);
  });

  await closeAsyncDatabase();
}

async function benchRooms() {
  console.log('\n--- 2. RoomStore Allocation & Cleanup Benchmark ---');
  const store = createRoomStore();
  const heapBefore = process.memoryUsage().heapUsed;
  for (let i = 0; i < 50; i++) {
    const r = store.createRoom(`R${String(i).padStart(3, '0')}`, i % 2 === 0);
    if (r) {
      for (let p = 0; p < 6; p++) {
        r.players.set(`p-${p}`, { id: `p-${p}`, name: `Player${p}`, score: p * 100, online: true });
      }
      for (let s = 0; s < 50; s++) {
        r.strokes.push({ id: `s-${s}`, color: '#111111', size: 0.01, points: [[0.1, 0.1], [0.5, 0.5]] });
      }
    }
  }
  const heapAfter = process.memoryUsage().heapUsed;
  console.log(`  50 rooms (6 players + 50 strokes each): heap delta = ${mb(heapAfter - heapBefore)} MB`);
  for (const code of [...store.rooms.keys()]) store.deleteRoom(code);
  console.log(`  After deleteRoom cleanup: rooms=${store.size()}`);
}

async function benchSocketIO() {
  console.log('\n--- 3. Socket.IO Concurrency Benchmark (5, 10, 25, 50 clients) ---');
  const PORT = 3299;
  const URL = `http://127.0.0.1:${PORT}`;
  const srv = spawn(process.execPath, ['index.js'], {
    cwd: import.meta.dirname,
    env: { ...process.env, PORT: String(PORT), DB_PATH: sockDbFile, MAX_ROOMS: '100' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Benchmark server start timeout')), 8000);
    srv.stdout.on('data', d => { if (String(d).includes(`:${PORT}`)) { clearTimeout(t); resolve(); } });
    srv.stderr.on('data', d => { /* suppress experimental SQLite warning */ });
  });

  const eld = monitorEventLoopDelay({ resolution: 20 });
  eld.enable();

  const connect = () => new Promise((res, rej) => {
    const s = io(URL, { transports: ['websocket'], forceNew: true });
    const t = setTimeout(() => rej(new Error('connect timeout')), 5000);
    s.on('connect', () => { clearTimeout(t); res(s); });
    s.on('connect_error', e => { clearTimeout(t); rej(e); });
  });
  const emitAck = (s, ev, data) => new Promise(res => {
    const t0 = performance.now();
    s.emit(ev, data, ack => res({ ack, ms: performance.now() - t0 }));
  });

  try {
    for (const count of [5, 10, 25, 50]) {
      eld.reset();
      const sockets = [];
      const joinLatencies = [];
      const roomCodes = [];

      // Create 1 TV room per 5 players
      const numRooms = Math.max(1, Math.ceil(count / 5));
      for (let r = 0; r < numRooms; r++) {
        const tv = await connect();
        const { ack } = await emitAck(tv, 'tv:open', {});
        roomCodes.push(ack.code);
        sockets.push(tv);
      }

      const tStart = performance.now();
      const players = [];
      for (let i = 0; i < count; i++) {
        const p = await connect();
        const code = roomCodes[i % numRooms];
        const { ack, ms } = await emitAck(p, 'player:join', { code, name: `Bench${i}`, avatar: i % 24 });
        if (ack?.playerId) {
          joinLatencies.push(ms);
          players.push(p);
        }
        sockets.push(p);
      }

      // Send rapid room:info reads to measure server ack latency under load
      const infoLatencies = [];
      await Promise.all(players.map(async (p, idx) => {
        for (let j = 0; j < 5; j++) {
          const { ms } = await emitAck(p, 'room:info', { code: roomCodes[idx % numRooms] });
          infoLatencies.push(ms);
        }
      }));

      const durationMs = (performance.now() - tStart).toFixed(0);
      const hRes = await fetch(`${URL}/health`);
      const health = await hRes.json();

      console.log(
        `  ${String(count).padStart(2)} clients (${numRooms} rooms): ` +
        `joined=${players.length}/${count}  join_p95=${percentile(joinLatencies, 95)}ms  ` +
        `info_p50=${percentile(infoLatencies, 50)}ms  info_p95=${percentile(infoLatencies, 95)}ms  ` +
        `eld_p95=${(eld.percentile(95) / 1e6).toFixed(2)}ms  rooms=${health.rooms}  elapsed=${durationMs}ms`
      );

      for (const s of sockets) s.disconnect();
      await new Promise(r => setTimeout(r, 150));
    }

    // Short soak burst: 20 sequential connect -> quick:join -> disconnect cycles
    console.log('\n--- 4. Short Soak Burst (20 connect/join/disconnect cycles) ---');
    const soakStart = performance.now();
    let soakErrors = 0;
    for (let i = 0; i < 20; i++) {
      try {
        const s = await connect();
        await emitAck(s, 'quick:join', { name: `Soak${i}` });
        s.disconnect();
      } catch {
        soakErrors++;
      }
    }
    const soakMs = (performance.now() - soakStart).toFixed(0);
    console.log(`  Soak complete: 20 cycles in ${soakMs}ms, errors=${soakErrors}`);
  } finally {
    eld.disable();
    srv.kill('SIGTERM');
    await new Promise(r => srv.on('exit', r));
  }
}

async function main() {
  const cpus = os.cpus();
  console.log('SketchRush 2.0 — Phase 7.3 Performance Benchmark');
  console.log(`Runtime: Node ${process.version} | OS: ${os.platform()} ${os.release()} | CPU: ${cpus[0]?.model || 'unknown'} (${cpus.length} cores) | RAM: ${mb(os.totalmem())} MB`);
  await benchSqlite();
  await benchRooms();
  await benchSocketIO();
  console.log('\nBenchmark complete.');
}

main()
  .catch(err => {
    console.error('BENCHMARK ERROR:', err);
    process.exitCode = 1;
  })
  .finally(cleanupTmp);
