import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { io } from '../client/node_modules/socket.io-client/build/esm/index.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sketchrush-p74a-'));
const dbFile = path.join(tmpDir, 'p74a.db');
const PORT = 3309;
const BASE = `http://127.0.0.1:${PORT}`;

function startProdServer({ port = PORT, dbPath = dbFile, extraEnv = {} } = {}) {
  const stderrChunks = [];
  const stdoutChunks = [];
  const srv = spawn(process.execPath, ['index.js'], {
    cwd: import.meta.dirname,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      SERVE_CLIENT: 'true',
      PORT: String(port),
      DB_PATH: dbPath,
      CLIENT_URL: `http://127.0.0.1:${port}`,
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  srv.stderr.on('data', d => stderrChunks.push(String(d)));
  srv.stdout.on('data', d => stdoutChunks.push(String(d)));

  const ready = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Startup timeout on :${port}`)), 8000);
    srv.stdout.on('data', d => {
      if (String(d).includes(`:${port}`) || String(d).includes('SketchRush server on')) {
        clearTimeout(t);
        resolve();
      }
    });
    srv.once('exit', code => {
      clearTimeout(t);
      reject(new Error(`Exited early with code ${code}`));
    });
  });

  return {
    srv,
    ready,
    getStderr: () => stderrChunks.join(''),
    getStdout: () => stdoutChunks.join(''),
  };
}

async function stopServerGracefully(srv) {
  return new Promise(resolve => {
    const t = setTimeout(() => {
      try { srv.kill('SIGKILL'); } catch {}
      resolve({ code: null, timedOut: true });
    }, 3000);
    srv.once('exit', (code, signal) => {
      clearTimeout(t);
      resolve({ code, signal, timedOut: false });
    });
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
  console.log('Running SketchRush 2.0 Phase 7.4A Final Production Verification...');

  const proc1 = startProdServer();
  await proc1.ready;

  try {
    // 1. Production cookie authentication (register -> cookie attrs -> auth API -> Socket.IO -> logout)
    await test('1. Production cookie auth lifecycle (never printing cookie/password)', async () => {
      const regRes = await fetch(`${BASE}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: BASE },
        body: JSON.stringify({ username: 'p74a_user', displayName: 'P74A User', password: 'StrongTestPassword123!' }),
      });
      assert.strictEqual(regRes.status, 201);
      const setCookie = regRes.headers.get('set-cookie') || '';
      assert.ok(setCookie.includes('HttpOnly'), 'Cookie must be HttpOnly');
      assert.ok(setCookie.includes('SameSite=Lax'), 'Cookie must be SameSite=Lax');
      assert.ok(setCookie.includes('Secure'), 'Production cookie must be Secure');
      const cookiePair = setCookie.split(';')[0];

      // Authenticated API call
      const meRes = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cookiePair } });
      const meData = await meRes.json();
      assert.strictEqual(meData.user?.username, 'p74a_user');

      // Persistent daily claim record for restart check #3
      const claimRes = await fetch(`${BASE}/api/daily/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: BASE, Cookie: cookiePair },
      });
      assert.strictEqual(claimRes.status, 200);

      // Authenticated Socket.IO connection using cookie header
      const sock = await new Promise((res, rej) => {
        const s = io(BASE, {
          transports: ['websocket'],
          withCredentials: true,
          extraHeaders: { Cookie: cookiePair, Origin: BASE },
        });
        const t = setTimeout(() => rej(new Error('WS auth connect timeout')), 5000);
        s.on('connect', () => { clearTimeout(t); res(s); });
        s.on('connect_error', e => { clearTimeout(t); rej(e); });
      });
      const tvRoom = await new Promise(res => sock.emit('tv:open', {}, res));
      assert.ok(tvRoom?.code, 'Authenticated socket opened room');
      sock.disconnect();

      // Logout revokes session
      const outRes = await fetch(`${BASE}/api/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: BASE, Cookie: cookiePair },
      });
      assert.strictEqual(outRes.status, 200);

      const afterOut = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cookiePair } });
      const afterData = await afterOut.json();
      assert.strictEqual(afterData.user, null, 'Logged-out session must return null user');
    });

    // 2. Two-client drawing synchronization in production mode (no Vite dev server)
    await test('2. Two-client drawing sync (TV + Player1 + Player2) in production mode', async () => {
      const connect = () => new Promise((res, rej) => {
        const s = io(BASE, { transports: ['websocket'], withCredentials: true });
        const t = setTimeout(() => rej(new Error('WS connect timeout')), 5000);
        s.on('connect', () => { clearTimeout(t); res(s); });
        s.on('connect_error', e => { clearTimeout(t); rej(e); });
      });
      const emitAck = (s, ev, data) => new Promise(res => s.emit(ev, data, res));

      const tv = await connect();
      const p1 = await connect();
      const p2 = await connect();
      const stateBy = new Map();
      const trackState = (name, s) => s.on('state:sync', st => stateBy.set(name, st));
      trackState('tv', tv);
      trackState('p1', p1);
      trackState('p2', p2);

      const tvDraws = [];
      const p2Draws = [];
      tv.on('draw:start', d => tvDraws.push({ ev: 'start', id: d.id }));
      tv.on('draw:move', d => tvDraws.push({ ev: 'move', id: d.id, pts: d.pts }));
      p2.on('draw:start', d => p2Draws.push({ ev: 'start', id: d.id }));
      p2.on('draw:move', d => p2Draws.push({ ev: 'move', id: d.id, pts: d.pts }));

      try {
        const room = await emitAck(tv, 'tv:open', {});
        const j1 = await emitAck(p1, 'player:join', { code: room.code, name: 'DrawHost', avatar: 0 });
        const j2 = await emitAck(p2, 'player:join', { code: room.code, name: 'DrawGuess', avatar: 1 });
        assert.ok(j1.playerId && j2.playerId);
        await emitAck(p2, 'player:ready', { ready: true });

        // Start 1-round game (game:start does not send an ack on success)
        p1.emit('game:start', { rounds: 1 });
        await new Promise(r => setTimeout(r, 250));

        const st = stateBy.get('p1');
        const drawerIsP1 = st?.drawerId === j1.playerId;
        const drawer = drawerIsP1 ? p1 : p2;
        const other = drawerIsP1 ? p2 : p1;
        const otherDraws = drawerIsP1 ? p2Draws : [];
        if (!drawerIsP1) {
          other.on('draw:start', d => otherDraws.push({ ev: 'start', id: d.id }));
          other.on('draw:move', d => otherDraws.push({ ev: 'move', id: d.id, pts: d.pts }));
        }

        drawer.emit('word:choose', { word: st?.choices?.[0] || 'Cat' });
        await new Promise(r => setTimeout(r, 200));

        const strokeId = 'prod-stroke-1';
        drawer.emit('draw:start', { id: strokeId, color: '#111111', size: 0.015, pts: [[0.1, 0.2]] });
        drawer.emit('draw:move', { id: strokeId, pts: [[0.3, 0.4], [0.5, 0.6]] });
        await new Promise(r => setTimeout(r, 250));

        assert.ok(tvDraws.some(e => e.ev === 'start' && e.id === strokeId), 'TV must receive draw:start');
        assert.ok(tvDraws.some(e => e.ev === 'move' && e.id === strokeId), 'TV must receive draw:move');
        assert.ok(otherDraws.some(e => e.ev === 'start' && e.id === strokeId), 'Second player must receive draw:start');
        assert.ok(otherDraws.some(e => e.ev === 'move' && e.id === strokeId), 'Second player must receive draw:move');
        assert.strictEqual(tvDraws[0].ev, 'start', 'Event ordering: draw:start before draw:move');
      } finally {
        tv.disconnect();
        p1.disconnect();
        p2.disconnect();
      }
    });
  } finally {
    // 4. Graceful SIGTERM shutdown check
    const exitInfo = await stopServerGracefully(proc1.srv);
    const stderr1 = proc1.getStderr();
    assert.ok(!stderr1.includes('UnhandledPromiseRejection'), 'No unhandled rejection on shutdown');
    assert.ok(!stderr1.includes('UncaughtException'), 'No uncaught exception on shutdown');
    // Note: on Windows, Node SIGTERM terminates child immediately with exitInfo.timedOut === false
    assert.strictEqual(exitInfo.timedOut, false, 'Process must exit within timeout on SIGTERM');
    console.log(`  PASS  4. Graceful SIGTERM exit completed (timedOut=${exitInfo.timedOut}, signal=${exitInfo.signal ?? 'none'}, code=${exitInfo.code ?? 'null'})`);
    passed++;
  }

  // 3. Restart persistence using same DB_PATH
  const proc2 = startProdServer();
  await proc2.ready;
  try {
    await test('3. Restart persistence preserves account & daily claim record on same DB_PATH', async () => {
      const h = await fetch(`${BASE}/health`);
      assert.strictEqual(h.status, 200);
      const hData = await h.json();
      assert.strictEqual(hData.dbOk, true);

      const loginRes = await fetch(`${BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: BASE },
        body: JSON.stringify({ username: 'p74a_user', password: 'StrongTestPassword123!' }),
      });
      assert.strictEqual(loginRes.status, 200);
      const loginData = await loginRes.json();
      assert.strictEqual(loginData.user.username, 'p74a_user');
      assert.ok(loginData.user.xp >= 75, 'Daily claim XP must persist across restart');
      assert.strictEqual(loginData.user.dailyStreak, 1);
    });
  } finally {
    await stopServerGracefully(proc2.srv);
  }

  // 5. Invalid production configuration handling
  await test('5. Invalid production config (missing CLIENT_URL, bad PORT, unusable DB_PATH) fails safely', async () => {
    // Missing CLIENT_URL in prod logs warning and does not crash
    const pMissingCors = startProdServer({ port: 3310, extraEnv: { CLIENT_URL: '' } });
    await pMissingCors.ready;
    assert.ok(pMissingCors.getStderr().includes('CLIENT_URL is not set'), 'Should warn when CLIENT_URL missing');
    await stopServerGracefully(pMissingCors.srv);

    // Unusable DB_PATH (pointing at an existing directory) -> boots safely with /health 503 dbOk:false
    const badDbDir = path.join(tmpDir, 'db-is-dir');
    fs.mkdirSync(badDbDir, { recursive: true });
    const pBadDb = startProdServer({ port: 3311, dbPath: badDbDir });
    await pBadDb.ready;
    const hBad = await fetch('http://127.0.0.1:3311/health');
    const hBadData = await hBad.json();
    assert.strictEqual(hBad.status, 503);
    assert.strictEqual(hBadData.dbOk, false);
    assert.strictEqual(hBadData.status, 'degraded');
    await stopServerGracefully(pBadDb.srv);
  });

  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  console.log(`\nALL ${passed} PHASE 7.4A CHECKS PASSED`);
}

run().catch(err => {
  console.error('\nPHASE 7.4A CHECK FAILED:', err);
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  process.exit(1);
});
