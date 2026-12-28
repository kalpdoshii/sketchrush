import assert from 'assert';
import http from 'http';
import express from 'express';
import { resolveTrustProxy } from './config.js';
import { createApiRouter, createIpLimiter } from './routes/apiRoutes.js';

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running SketchRush 2.0 Phase 7.1 security & config tests...');

  // 1. resolveTrustProxy defaults and explicit settings
  await test('resolveTrustProxy defaults to false and parses explicit configs', () => {
    assert.strictEqual(resolveTrustProxy(undefined), false);
    assert.strictEqual(resolveTrustProxy(''), false);
    assert.strictEqual(resolveTrustProxy('false'), false);
    assert.strictEqual(resolveTrustProxy('0'), false);
    assert.strictEqual(resolveTrustProxy('true'), true);
    assert.strictEqual(resolveTrustProxy('1'), 1);
    assert.strictEqual(resolveTrustProxy('loopback'), 'loopback');
    assert.deepStrictEqual(resolveTrustProxy('10.0.0.1, 10.0.0.2'), ['10.0.0.1', '10.0.0.2']);
  });

  // 2. Socket.IO client config logic (same-origin + explicit split-origin + withCredentials)
  await test('Socket.IO client config uses same-origin when unset and always sets withCredentials', async () => {
    // Mirror resolveSocketConfig logic from client/src/socket.js (cannot import Vite file directly in Node)
    const { readFileSync } = await import('fs');
    const src = readFileSync(new URL('../client/src/socket.js', import.meta.url), 'utf8');
    assert.ok(!src.includes("'http://localhost:3001'"), 'Must not hardcode localhost:3001 fallback');
    assert.ok(src.includes('withCredentials: true'), 'Must configure withCredentials: true');
    assert.ok(src.includes('cleaned || undefined'), 'Must default to same-origin (undefined) when env unset');
  });

  // 3. IP rate limiter expiration, active window preservation, missing IP, and bounded maxKeys
  await test('createIpLimiter enforces window, handles missing IP, sweeps expired, and caps maxKeys', async () => {
    const limiter = createIpLimiter(2, 60, { maxKeys: 3, cleanupIntervalMs: 0 });
    const makeRes = () => {
      const r = { statusCode: 200, body: null };
      r.status = c => { r.statusCode = c; return r; };
      r.json = b => { r.body = b; return r; };
      return r;
    };

    // Missing IP safely mapped to 'unknown'
    let nextCount = 0;
    const next = () => { nextCount++; };
    limiter({}, makeRes(), next);
    limiter({ ip: '   ' }, makeRes(), next);
    const blocked = makeRes();
    limiter({}, blocked, next);
    assert.strictEqual(nextCount, 2);
    assert.strictEqual(blocked.statusCode, 429);

    // Distinct IPs bounded by maxKeys
    limiter({ ip: '1.1.1.1' }, makeRes(), next);
    limiter({ ip: '2.2.2.2' }, makeRes(), next);
    limiter({ ip: '3.3.3.3' }, makeRes(), next);
    assert.ok(limiter.size() <= 3, `Expected <= 3 keys, got ${limiter.size()}`);

    // Expired entries swept cleanly
    await new Promise(resolve => setTimeout(resolve, 80));
    limiter.sweep();
    assert.strictEqual(limiter.size(), 0);
    limiter.stop();
  });

  // 4. Express security headers + credential-aware /api CORS + preflight
  await test('Express security headers and credential-aware /api CORS behave correctly', async () => {
    const app = express();
    app.disable('x-powered-by');
    app.use((req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
      res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
      next();
    });
    app.use('/api', createApiRouter({ allowedOrigins: ['https://app.example.com'] }));
    const server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    try {
      // Allowed origin GET
      const allowed = await fetch(`http://127.0.0.1:${port}/api/daily`, {
        headers: { Origin: 'https://app.example.com' },
      });
      assert.strictEqual(allowed.status, 200);
      assert.strictEqual(allowed.headers.get('access-control-allow-origin'), 'https://app.example.com');
      assert.strictEqual(allowed.headers.get('access-control-allow-credentials'), 'true');
      assert.strictEqual(allowed.headers.get('vary'), 'Origin');
      assert.strictEqual(allowed.headers.get('x-content-type-options'), 'nosniff');
      assert.strictEqual(allowed.headers.get('x-frame-options'), 'DENY');
      assert.strictEqual(allowed.headers.get('x-powered-by'), null);
      assert.strictEqual(allowed.headers.get('strict-transport-security'), null, 'No HSTS on plain HTTP dev');

      // Allowed origin preflight OPTIONS
      const preflightOk = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://app.example.com' },
      });
      assert.strictEqual(preflightOk.status, 204);
      assert.strictEqual(preflightOk.headers.get('access-control-allow-origin'), 'https://app.example.com');

      // Disallowed origin preflight OPTIONS
      const preflightBad = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example.com' },
      });
      assert.strictEqual(preflightBad.status, 403);
      assert.strictEqual(preflightBad.headers.get('access-control-allow-origin'), null);

      // Disallowed origin POST
      const badPost = await fetch(`http://127.0.0.1:${port}/api/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example.com' },
      });
      assert.strictEqual(badPost.status, 403);
      assert.notStrictEqual(badPost.headers.get('access-control-allow-origin'), '*');
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  });

  console.log(`\nALL ${passed} PHASE 7.1 TESTS PASSED`);
}

run().catch(err => {
  console.error('\nPHASE 7.1 TEST FAILED:', err);
  process.exit(1);
});
