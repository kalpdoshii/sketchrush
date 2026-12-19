import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { resolvePort, resolveTrustProxy } from './config.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sketchrush-p74b-'));

function startProd(envOverrides = {}) {
  const stderr = [];
  const stdout = [];
  const srv = spawn(process.execPath, ['index.js'], {
    cwd: import.meta.dirname,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      SERVE_CLIENT: 'true',
      DB_PATH: path.join(tmpDir, `db-${Math.random().toString(36).slice(2)}.db`),
      ...envOverrides,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  srv.stderr.on('data', d => stderr.push(String(d)));
  srv.stdout.on('data', d => stdout.push(String(d)));
  const ready = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Startup timeout')), 8000);
    srv.stdout.on('data', d => {
      if (String(d).includes('SketchRush server on')) { clearTimeout(t); resolve(); }
    });
    srv.once('exit', code => { clearTimeout(t); reject(new Error(`Exited early code=${code}`)); });
  });
  return { srv, ready, getStderr: () => stderr.join(''), getStdout: () => stdout.join('') };
}

async function stop(srv) {
  await new Promise(r => {
    const t = setTimeout(() => { try { srv.kill('SIGKILL'); } catch {} r(); }, 2500);
    srv.once('exit', () => { clearTimeout(t); r(); });
    srv.kill('SIGTERM');
  });
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running SketchRush 2.0 Phase 7.4B Configuration Validation Verification...');

  // 1. Invalid TRUST_PROXY safely falls back to false (unit + child server)
  await test('1. Invalid TRUST_PROXY falls back safely to false without crashing', async () => {
    assert.strictEqual(resolveTrustProxy('bogus-value'), false);
    assert.strictEqual(resolveTrustProxy('999'), false);
    assert.strictEqual(resolveTrustProxy('1'), 1);
    assert.strictEqual(resolveTrustProxy('loopback'), 'loopback');
    assert.deepStrictEqual(resolveTrustProxy('10.0.0.1, 10.0.0.2'), ['10.0.0.1', '10.0.0.2']);

    const p = startProd({ PORT: '3321', CLIENT_URL: 'http://127.0.0.1:3321', TRUST_PROXY: 'bogus-value' });
    await p.ready;
    try {
      assert.ok(p.getStderr().includes('Invalid TRUST_PROXY'), 'Expected warning for invalid TRUST_PROXY');
      const res = await fetch('http://127.0.0.1:3321/health');
      assert.strictEqual(res.status, 200, 'Request must succeed instead of crashing proxy-addr');
    } finally {
      await stop(p.srv);
    }
  });

  // 2. Invalid PORT (non-numeric & out-of-range) safely falls back to 3001
  await test('2. Invalid PORT (non-numeric & out-of-range) safely falls back to 3001', async () => {
    assert.strictEqual(resolvePort('not-a-number'), 3001);
    assert.strictEqual(resolvePort('99999'), 3001);
    assert.strictEqual(resolvePort('0'), 3001);
    assert.strictEqual(resolvePort('-5'), 3001);
    assert.strictEqual(resolvePort('4000'), 4000);

    const p = startProd({ PORT: '99999', CLIENT_URL: 'http://127.0.0.1:3001' });
    await p.ready;
    try {
      assert.ok(p.getStderr().includes('Invalid PORT'), 'Expected warning for out-of-range PORT');
      assert.ok(p.getStdout().includes(':3001'), 'Expected safe fallback to port 3001');
    } finally {
      await stop(p.srv);
    }
  });

  // 3. Numeric MAX_ROOMS validation (invalid value falls back safely to default 200)
  await test('3. Invalid MAX_ROOMS falls back cleanly to documented default 200', async () => {
    const p = startProd({ PORT: '3322', CLIENT_URL: 'http://127.0.0.1:3322', MAX_ROOMS: '-10' });
    await p.ready;
    try {
      const h = await (await fetch('http://127.0.0.1:3322/health')).json();
      assert.strictEqual(h.maxRooms, 200);
    } finally {
      await stop(p.srv);
    }
  });

  // 4. Missing CLIENT_URL in prod: same-origin works, cross-origin denied
  await test('4. Missing CLIENT_URL allows same-origin and denies untrusted cross-origin', async () => {
    const p = startProd({ PORT: '3323', CLIENT_URL: '' });
    await p.ready;
    try {
      assert.ok(p.getStderr().includes('CLIENT_URL is not set'));
      const sameOrigin = await fetch('http://127.0.0.1:3323/api/daily');
      assert.strictEqual(sameOrigin.status, 200);
      const cross = await fetch('http://127.0.0.1:3323/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example.com' },
      });
      assert.strictEqual(cross.status, 403);
    } finally {
      await stop(p.srv);
    }
  });

  // 5. Unusable DB_PATH: degraded /health 503 guest-only fallback
  await test('5. Unusable DB_PATH boots safely with /health 503 dbOk:false', async () => {
    const badDir = path.join(tmpDir, 'bad-db-dir');
    fs.mkdirSync(badDir, { recursive: true });
    const p = startProd({ PORT: '3324', CLIENT_URL: 'http://127.0.0.1:3324', DB_PATH: badDir });
    await p.ready;
    try {
      const res = await fetch('http://127.0.0.1:3324/health');
      const body = await res.json();
      assert.strictEqual(res.status, 503);
      assert.strictEqual(body.dbOk, false);
      assert.strictEqual(body.status, 'degraded');
    } finally {
      await stop(p.srv);
    }
  });

  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  console.log(`\nALL ${passed} PHASE 7.4B CHECKS PASSED`);
}

run().catch(err => {
  console.error('\nPHASE 7.4B FAILED:', err);
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  process.exit(1);
});
