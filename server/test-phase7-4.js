import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { DatabaseSync } from 'node:sqlite';
import { io } from '../client/node_modules/socket.io-client/build/esm/index.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sketchrush-p74-'));
const dbFile = path.join(tmpDir, 'nested', 'prod-sim.db');
const backupFile = path.join(tmpDir, 'backup.db');
const PORT = 3304;
const BASE = `http://127.0.0.1:${PORT}`;

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running SketchRush 2.0 Phase 7.4 production simulation & backup tests...');

  const srv = spawn(process.execPath, ['index.js'], {
    cwd: import.meta.dirname,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      SERVE_CLIENT: 'true',
      PORT: String(PORT),
      DB_PATH: dbFile,
      CLIENT_URL: BASE,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Production simulation server startup timeout')), 8000);
    srv.stdout.on('data', d => { if (String(d).includes(`:${PORT}`)) { clearTimeout(t); resolve(); } });
    srv.stderr.on('data', () => {});
  });

  try {
    await test('Single-origin production server creates nested DB dir and reports /health 200', async () => {
      assert.ok(fs.existsSync(dbFile), 'DB file should be created in nested parent dir');
      const res = await fetch(`${BASE}/health`);
      const body = await res.json();
      assert.strictEqual(res.status, 200);
      assert.strictEqual(body.dbOk, true);
      assert.strictEqual(body.status, 'ok');
      assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
      assert.strictEqual(res.headers.get('x-frame-options'), 'DENY');
    });

    await test('SPA routes (/, /hub, /tv) serve client/dist/index.html', async () => {
      for (const route of ['/', '/hub', '/tv']) {
        const res = await fetch(`${BASE}${route}`);
        const html = await res.text();
        assert.strictEqual(res.status, 200, `Expected 200 on ${route}`);
        assert.ok(html.includes('SketchRush'), `Expected built app HTML on ${route}`);
      }
    });

    await test('Production API serves /api/daily and enforces missing-Origin CSRF protection on cookie POST', async () => {
      const daily = await fetch(`${BASE}/api/daily`);
      assert.strictEqual(daily.status, 200);
      const data = await daily.json();
      assert.ok(data?.daily?.date && data?.daily?.word);

      const csrf = await fetch(`${BASE}/api/daily/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: 'sr_session=dummy' },
      });
      assert.strictEqual(csrf.status, 403, 'Production must reject cookie POST with missing Origin');
    });

    await test('Socket.IO WebSocket connects, opens room, and joins player in production mode', async () => {
      const connect = () => new Promise((res, rej) => {
        const s = io(BASE, { transports: ['websocket'], withCredentials: true });
        const t = setTimeout(() => rej(new Error('WS timeout')), 5000);
        s.on('connect', () => { clearTimeout(t); res(s); });
        s.on('connect_error', e => { clearTimeout(t); rej(e); });
      });
      const emitAck = (s, ev, data) => new Promise(res => s.emit(ev, data, res));
      const tv = await connect();
      const p1 = await connect();
      try {
        const room = await emitAck(tv, 'tv:open', {});
        assert.ok(room?.code && room.code.length === 4);
        const joined = await emitAck(p1, 'player:join', { code: room.code, name: 'SimPlayer', avatar: 0 });
        assert.ok(joined?.playerId);
      } finally {
        tv.disconnect();
        p1.disconnect();
      }
    });

    await test('SQLite VACUUM INTO online backup preserves data in separate restored DB', () => {
      const src = new DatabaseSync(dbFile);
      src.prepare('INSERT INTO users (id, username, display_name, is_guest, created_at) VALUES (?, ?, ?, 1, ?)')
        .run('bk-u1', 'backup_user', 'Backup User', Date.now());
      src.exec(`VACUUM INTO '${backupFile.replace(/\\/g, '/')}';`);
      src.close();

      assert.ok(fs.existsSync(backupFile));
      const restored = new DatabaseSync(backupFile);
      const row = restored.prepare('SELECT username FROM users WHERE id = ?').get('bk-u1');
      restored.close();
      assert.strictEqual(row?.username, 'backup_user');
    });
  } finally {
    srv.kill('SIGTERM');
    await new Promise(r => srv.on('exit', r));
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }

  console.log(`\nALL ${passed} PHASE 7.4 TESTS PASSED`);
}

run().catch(err => {
  console.error('\nPHASE 7.4 TEST FAILED:', err);
  process.exit(1);
});
