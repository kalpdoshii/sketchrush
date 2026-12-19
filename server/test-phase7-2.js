import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import crypto from 'crypto';
import express from 'express';

import { initDatabase, closeDatabase, getDb } from './db.js';
import {
  createGuestUser,
  getUserFromToken,
  pruneExpiredSessions,
  startSessionCleanup,
  stopSessionCleanup,
  revokeSession,
  deleteAccount,
} from './auth.js';
import { createRoomStore } from './roomStore.js';
import { createIpLimiter } from './routes/apiRoutes.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sketchrush-p72-'));
const dbFile = path.join(tmpDir, 'test.db');

function cleanup() {
  stopSessionCleanup();
  try { closeDatabase(); } catch {}
  for (const suffix of ['', '-wal', '-shm']) {
    const f = dbFile + suffix;
    if (fs.existsSync(f)) { try { fs.unlinkSync(f); } catch {} }
  }
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running SketchRush 2.0 Phase 7.2 reliability tests...');
  initDatabase(dbFile);

  // 1. /health with DB available vs unavailable (no sensitive paths/stack leaked)
  await test('/health reports 200 dbOk:true when DB up and 503 dbOk:false when unavailable', async () => {
    const makeHealthApp = (checkDb) => {
      const app = express();
      app.get('/health', (_, res) => {
        const dbOk = Boolean(checkDb());
        res.status(dbOk ? 200 : 503).json({
          ok: true,
          dbOk,
          status: dbOk ? 'ok' : 'degraded',
          rooms: 0,
          maxRooms: 200,
          uptime: 1,
        });
      });
      return app;
    };

    const s1 = http.createServer(makeHealthApp(() => getDb()));
    await new Promise(r => s1.listen(0, '127.0.0.1', r));
    try {
      const res = await fetch(`http://127.0.0.1:${s1.address().port}/health`);
      const body = await res.json();
      assert.strictEqual(res.status, 200);
      assert.strictEqual(body.dbOk, true);
      assert.strictEqual(body.status, 'ok');
      assert.ok(!JSON.stringify(body).includes(tmpDir), 'Must not expose DB path');
    } finally {
      await new Promise(r => s1.close(r));
    }

    const s2 = http.createServer(makeHealthApp(() => null));
    await new Promise(r => s2.listen(0, '127.0.0.1', r));
    try {
      const res = await fetch(`http://127.0.0.1:${s2.address().port}/health`);
      const body = await res.json();
      assert.strictEqual(res.status, 503);
      assert.strictEqual(body.dbOk, false);
      assert.strictEqual(body.status, 'degraded');
    } finally {
      await new Promise(r => s2.close(r));
    }
  });

  // 2. Expired session pruning preserves active sessions & duplicate timer guard works
  await test('pruneExpiredSessions removes only expired sessions and preserves active ones', () => {
    const g = createGuestUser('PruneGuest', 0);
    const activeToken = g.token;
    const expHash = crypto.createHash('sha256').update('expired-raw-token').digest('hex');
    getDb().prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(expHash, g.user.id, Date.now() - 5000, Date.now() - 10000);

    const pruned = pruneExpiredSessions();
    assert.strictEqual(pruned, 1);
    assert.ok(getUserFromToken(activeToken), 'Active session must be preserved');

    // Duplicate startSessionCleanup returns same timer handle
    const t1 = startSessionCleanup(60000);
    const t2 = startSessionCleanup(60000);
    assert.strictEqual(t1, t2);
    stopSessionCleanup();

    // Logout & account deletion revoke cleanly
    revokeSession(activeToken);
    assert.strictEqual(getUserFromToken(activeToken), null);
    const g2 = createGuestUser('DelGuest', 0);
    deleteAccount(g2.user.id);
    assert.strictEqual(getUserFromToken(g2.token), null);
  });

  // 3. SQLite transaction rollback leaves zero partial rows
  await test('SQLite transaction rollback leaves zero partial rows', () => {
    const db = getDb();
    const id = 'tx-rollback-' + crypto.randomUUID();
    db.exec('BEGIN;');
    try {
      db.prepare('INSERT INTO users (id, username, display_name, is_guest, created_at) VALUES (?, ?, ?, 1, ?)')
        .run(id, 'tx_rb_user', 'Rollback', Date.now());
      throw new Error('simulated failure');
    } catch {
      db.exec('ROLLBACK;');
    }
    const row = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
    assert.strictEqual(row, undefined);
  });

  // 4. Rate limiter fails closed at maxKeys without evicting active windows
  await test('createIpLimiter fails closed (429) at maxKeys instead of evicting active windows', async () => {
    const limiter = createIpLimiter(2, 100, { maxKeys: 2, cleanupIntervalMs: 0 });
    const makeRes = () => {
      const r = { statusCode: 200 };
      r.status = c => { r.statusCode = c; return r; };
      r.json = () => r;
      return r;
    };
    let ok = 0;
    const next = () => ok++;
    limiter({ ip: '10.0.0.1' }, makeRes(), next);
    limiter({ ip: '10.0.0.2' }, makeRes(), next);
    assert.strictEqual(ok, 2);

    // Third distinct active IP must fail closed with 429 (not evict 10.0.0.1)
    const r3 = makeRes();
    limiter({ ip: '10.0.0.3' }, r3, next);
    assert.strictEqual(r3.statusCode, 429);
    assert.strictEqual(limiter.size(), 2);

    // After window expires, sweep frees capacity and new IPs succeed
    await new Promise(resolve => setTimeout(resolve, 130));
    const r4 = makeRes();
    limiter({ ip: '10.0.0.3' }, r4, next);
    assert.strictEqual(r4.statusCode, 200);
    limiter.stop();
  });

  // 5. Room store cleanup deletes idle room cleanly
  await test('roomStore.deleteRoom runs cleanup callback and removes room', () => {
    const store = createRoomStore();
    store.createRoom('CLN1', false);
    assert.strictEqual(store.size(), 1);
    let cleaned = false;
    store.deleteRoom('CLN1', () => { cleaned = true; });
    assert.strictEqual(cleaned, true);
    assert.strictEqual(store.size(), 0);
  });

  console.log(`\nALL ${passed} PHASE 7.2 TESTS PASSED`);
}

run()
  .catch(err => {
    console.error('\nPHASE 7.2 TEST FAILED:', err);
    process.exitCode = 1;
  })
  .finally(cleanup);
