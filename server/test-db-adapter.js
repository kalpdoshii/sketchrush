import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  closeAsyncDatabase,
  closeDatabase,
  getAsyncDb,
  initAsyncDatabase,
  initDatabase,
  resolveDatabaseConfig,
} from './db.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'db-adapter-test-'));
let passed = 0;

async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running Stage 1 async database adapter contract tests...');
  const dbPath = path.join(tmpDir, 'adapter.db');
  let db;

  try {
    await test('1. Initialization creates v1, v2, and additive v3 Hall of Fame schema', async () => {
      db = await initAsyncDatabase({ customPath: dbPath });
      assert.strictEqual(db.driver, 'sqlite');
      assert.strictEqual(getAsyncDb(), db);
      const versions = (await db.all('SELECT version FROM schema_migrations ORDER BY version')).map(r => r.version);
      assert.deepStrictEqual(versions, [1, 2, 3]);
      const tables = new Set(
        (await db.all("SELECT name FROM sqlite_master WHERE type='table'")).map(r => r.name)
      );
      assert.ok(tables.has('hall_of_fame_scores'));
      assert.ok(tables.has('hall_of_fame_records'));
      assert.ok(tables.has('chase_matches'));
    });

    await test('2. get() returns row for existing record and undefined for missing record', async () => {
      const hit = await db.get('SELECT id, title FROM achievements WHERE id = ?', ['first_match']);
      assert.strictEqual(hit?.id, 'first_match');
      const miss = await db.get('SELECT id FROM achievements WHERE id = ?', ['nonexistent_id']);
      assert.strictEqual(miss, undefined);
    });

    await test('3. all() returns multiple rows in order', async () => {
      const rows = await db.all('SELECT id FROM achievements ORDER BY id ASC LIMIT 5');
      assert.strictEqual(rows.length, 5);
    });

    await test('4. run() reports changes and lastInsertRowid for insert/update', async () => {
      const ins = await db.run(
        'INSERT INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)',
        ['Alice', 650, 1700000000001]
      );
      assert.strictEqual(ins.changes, 1);
      assert.ok(ins.lastInsertRowid !== undefined);

      const upd = await db.run(
        'UPDATE hall_of_fame_scores SET score = ? WHERE player_name = ?',
        [700, 'Alice']
      );
      assert.strictEqual(upd.changes, 1);
    });

    await test('5. Positional parameter binding handles strings, numbers, and UNIQUE constraint', async () => {
      const dup = await db.run(
        'INSERT OR IGNORE INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)',
        ['Alice', 700, 1700000000001]
      );
      assert.strictEqual(dup.changes, 0);
    });

    await test('6. batch() executes multiple statements atomically and returns result array', async () => {
      const results = await db.batch([
        {
          sql: 'INSERT INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)',
          args: ['Bob', 500, 1700000000002],
        },
        {
          sql: 'INSERT INTO hall_of_fame_records (key, player_name, value_ms, secs_label, updated_at) VALUES (?, ?, ?, ?, ?)',
          args: ['fastest_guess', 'Bob', 3100, '3.1', 1700000000002],
        },
      ], 'write');
      assert.strictEqual(results.length, 2);
      assert.strictEqual(results[0].changes, 1);
      assert.strictEqual(results[1].changes, 1);
    });

    await test('7. transaction() commits successfully on normal return', async () => {
      const out = await db.transaction(async tx => {
        await tx.run(
          'INSERT INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)',
          ['Carol', 820, 1700000000003]
        );
        return tx.get('SELECT score FROM hall_of_fame_scores WHERE player_name = ?', ['Carol']);
      });
      assert.strictEqual(out.score, 820);
      const persisted = await db.get('SELECT score FROM hall_of_fame_scores WHERE player_name = ?', ['Carol']);
      assert.strictEqual(persisted.score, 820);
    });

    await test('8. transaction() rolls back cleanly after deliberate error', async () => {
      await assert.rejects(
        () => db.transaction(async tx => {
          await tx.run(
            'INSERT INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)',
            ['RollbackUser', 999, 1700000000004]
          );
          throw new Error('deliberate failure');
        }),
        /deliberate failure/
      );
      const missing = await db.get('SELECT * FROM hall_of_fame_scores WHERE player_name = ?', ['RollbackUser']);
      assert.strictEqual(missing, undefined);
    });

    await test('9. Foreign-key enforcement rejects orphaned session rows', async () => {
      await assert.rejects(() =>
        db.run(
          'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
          ['orphan-hash', 'missing-user-id', Date.now() + 10000, Date.now()]
        )
      );
    });

    await test('10. Repeated initialization and v3 migration are idempotent', async () => {
      await closeAsyncDatabase();
      const db2 = await initAsyncDatabase({ customPath: dbPath });
      const versions = (await db2.all('SELECT version FROM schema_migrations ORDER BY version')).map(r => r.version);
      assert.deepStrictEqual(versions, [1, 2, 3]);
      const alice = await db2.get('SELECT score FROM hall_of_fame_scores WHERE player_name = ?', ['Alice']);
      assert.strictEqual(alice.score, 700, 'Existing data must survive re-initialization');
      db = db2;
    });

    await test('11. healthCheck() returns true when open and false after close', async () => {
      assert.strictEqual(await db.healthCheck(), true);
      await closeAsyncDatabase();
      assert.strictEqual(await db.healthCheck(), false);
      assert.strictEqual(getAsyncDb(), null);
    });

    await test('12. resolveDatabaseConfig selects libsql for TURSO_DATABASE_URL and requires token for remote URLs', () => {
      assert.throws(
        () => resolveDatabaseConfig({ TURSO_DATABASE_URL: 'libsql://example.turso.io' }),
        /TURSO_AUTH_TOKEN is required/
      );
      const cfg = resolveDatabaseConfig({
        TURSO_DATABASE_URL: 'libsql://example.turso.io',
        TURSO_AUTH_TOKEN: 'dummy-test-token',
      });
      assert.strictEqual(cfg.driver, 'libsql');
      assert.strictEqual(cfg.url, 'libsql://example.turso.io');
    });

    await test('13. Production local SQLite mode requires explicit DB_PATH', () => {
      assert.throws(
        () => resolveDatabaseConfig({ NODE_ENV: 'production' }),
        /DB_PATH must be explicitly configured/
      );
      const cfg = resolveDatabaseConfig({ NODE_ENV: 'production', DB_PATH: '/data/sketchrush.db' });
      assert.strictEqual(cfg.driver, 'sqlite');
      assert.strictEqual(cfg.path, '/data/sketchrush.db');
    });

    await test('14. Remote driver failure never silently falls back to local SQLite (mocked, no network)', async () => {
      await assert.rejects(
        () => initAsyncDatabase({
          env: {
            TURSO_DATABASE_URL: 'libsql://mock.invalid',
            TURSO_AUTH_TOKEN: 'mock-token',
          },
          createLibsqlClient: () => ({
            execute: async () => { throw new Error('Simulated remote failure'); },
            batch: async () => { throw new Error('Simulated remote failure'); },
            transaction: async () => { throw new Error('Simulated remote failure'); },
            close: () => {},
          }),
        }),
        /Simulated remote failure/
      );
      assert.strictEqual(getAsyncDb(), null, 'Must NOT fall back to local SQLite after remote failure');
    });

    await test('15. Existing synchronous initDatabase() remains compatible with v3 migration', () => {
      const syncPath = path.join(tmpDir, 'sync.db');
      const syncDb = initDatabase(syncPath);
      const versions = syncDb.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(r => r.version);
      assert.deepStrictEqual(versions, [1, 2, 3]);
      closeDatabase();
    });

    // Stage 1.1 SQLite Transaction Isolation & Serialization Tests (A–F)
    const isoPath = path.join(tmpDir, 'isolation.db');
    const isoDb = await initAsyncDatabase({ customPath: isoPath });

    await test('A. Concurrent standalone write waits for active transaction and survives rollback', async () => {
      let releaseBarrier;
      let enteredTx;
      const enteredP = new Promise(r => { enteredTx = r; });
      const barrierP = new Promise(r => { releaseBarrier = r; });
      const events = [];

      const txP = isoDb.transaction(async tx => {
        await tx.run(
          'INSERT INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)',
          ['TxRollbackA', 111, 1700000010001]
        );
        events.push('tx-inserted');
        enteredTx();
        await barrierP;
        events.push('tx-throwing');
        throw new Error('tx-abort-a');
      });

      await enteredP;
      const standaloneP = isoDb.run(
        'INSERT INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)',
        ['StandaloneSurvivesA', 222, 1700000010002]
      ).then(r => { events.push('standalone-done'); return r; });

      // Give microtasks a turn to prove standaloneP did NOT slip ahead of txP
      await Promise.resolve();
      await Promise.resolve();
      assert.deepStrictEqual(events, ['tx-inserted']);

      releaseBarrier();
      await assert.rejects(() => txP, /tx-abort-a/);
      const res = await standaloneP;
      assert.strictEqual(res.changes, 1);
      assert.deepStrictEqual(events, ['tx-inserted', 'tx-throwing', 'standalone-done']);

      const rolledBack = await isoDb.get('SELECT * FROM hall_of_fame_scores WHERE player_name = ?', ['TxRollbackA']);
      const survived = await isoDb.get('SELECT * FROM hall_of_fame_scores WHERE player_name = ?', ['StandaloneSurvivesA']);
      assert.strictEqual(rolledBack, undefined, 'Rolled-back tx row must not exist');
      assert.strictEqual(survived?.score, 222, 'Standalone write MUST survive tx rollback');
    });

    await test('B. No dirty reads during suspended transaction (rollback and commit)', async () => {
      let release1;
      let entered1;
      const e1 = new Promise(r => { entered1 = r; });
      const b1 = new Promise(r => { release1 = r; });
      let readResolved = false;

      const txRollback = isoDb.transaction(async tx => {
        await tx.run(
          'INSERT INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)',
          ['DirtyCheckRB', 333, 1700000020001]
        );
        entered1();
        await b1;
        throw new Error('abort-b');
      });

      await e1;
      const readP = isoDb.get('SELECT * FROM hall_of_fame_scores WHERE player_name = ?', ['DirtyCheckRB'])
        .then(row => { readResolved = true; return row; });
      await Promise.resolve();
      assert.strictEqual(readResolved, false, 'Standalone read must wait until tx completes');
      release1();
      await assert.rejects(() => txRollback, /abort-b/);
      assert.strictEqual(await readP, undefined, 'Read must not observe rolled-back row');

      let release2;
      let entered2;
      const e2 = new Promise(r => { entered2 = r; });
      const b2 = new Promise(r => { release2 = r; });
      const txCommit = isoDb.transaction(async tx => {
        await tx.run(
          'INSERT INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)',
          ['DirtyCheckCommit', 444, 1700000020002]
        );
        entered2();
        await b2;
      });
      await e2;
      const readCommitP = isoDb.get('SELECT * FROM hall_of_fame_scores WHERE player_name = ?', ['DirtyCheckCommit']);
      release2();
      await txCommit;
      assert.strictEqual((await readCommitP)?.score, 444, 'Read after commit must see committed row');
    });

    await test('C. Standalone operation execution order matches invocation order', async () => {
      const order = [];
      await Promise.all([
        isoDb.run('INSERT INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)', ['Ord1', 10, 1700000030001]).then(() => order.push(1)),
        isoDb.run('INSERT INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)', ['Ord2', 20, 1700000030002]).then(() => order.push(2)),
        isoDb.get('SELECT player_name FROM hall_of_fame_scores WHERE player_name = ?', ['Ord2']).then(r => { assert.strictEqual(r.player_name, 'Ord2'); order.push(3); }),
        isoDb.all('SELECT player_name FROM hall_of_fame_scores WHERE player_name IN (?, ?) ORDER BY played_at', ['Ord1', 'Ord2']).then(r => { assert.strictEqual(r.length, 2); order.push(4); }),
      ]);
      assert.deepStrictEqual(order, [1, 2, 3, 4]);
    });

    await test('D. Queue recovers cleanly after an earlier operation rejects', async () => {
      const bad = isoDb.run('SELECT * FROM table_that_does_not_exist');
      const good = isoDb.get('SELECT 1 AS ok');
      await assert.rejects(() => bad);
      assert.strictEqual((await good).ok, 1);
    });

    await test('E. tx.get/tx.all/tx.run/tx.batch complete without deadlock inside transaction', async () => {
      const res = await isoDb.transaction(async tx => {
        await tx.run('INSERT INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)', ['TxE1', 50, 1700000040001]);
        await tx.batch([
          { sql: 'INSERT INTO hall_of_fame_scores (player_name, score, played_at) VALUES (?, ?, ?)', args: ['TxE2', 60, 1700000040002] },
        ]);
        const one = await tx.get('SELECT score FROM hall_of_fame_scores WHERE player_name = ?', ['TxE1']);
        const many = await tx.all('SELECT player_name FROM hall_of_fame_scores WHERE player_name IN (?, ?) ORDER BY score', ['TxE1', 'TxE2']);
        return { one, many };
      });
      assert.strictEqual(res.one.score, 50);
      assert.strictEqual(res.many.length, 2);
    });

    await test('F. Two concurrent top-level transactions execute serially without overlap', async () => {
      let active = 0;
      let maxActive = 0;
      const trace = [];
      let releaseFirst;
      let enteredFirst;
      const eFirst = new Promise(r => { enteredFirst = r; });
      const bFirst = new Promise(r => { releaseFirst = r; });

      const t1 = isoDb.transaction(async () => {
        active++; maxActive = Math.max(maxActive, active);
        trace.push('t1-start');
        enteredFirst();
        await bFirst;
        trace.push('t1-end');
        active--;
      });

      await eFirst;
      const t2 = isoDb.transaction(async () => {
        active++; maxActive = Math.max(maxActive, active);
        trace.push('t2-start');
        trace.push('t2-end');
        active--;
      });

      releaseFirst();
      await Promise.all([t1, t2]);
      assert.strictEqual(maxActive, 1, 'Transactions must never overlap');
      assert.deepStrictEqual(trace, ['t1-start', 't1-end', 't2-start', 't2-end']);
    });

    await closeAsyncDatabase();

    console.log(`\nALL ${passed} STAGE 1 ADAPTER CONTRACT TESTS PASSED`);
  } finally {
    await closeAsyncDatabase();
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch(err => {
  console.error('Adapter test failed:', err);
  process.exit(1);
});
