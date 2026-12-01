import { spawn } from 'child_process';
import assert from 'assert';
import { io } from '../client/node_modules/socket.io-client/build/esm/index.js';

const PORT = 3199;
const SERVER_URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['index.js'], {
  cwd: import.meta.dirname,
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});

await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('Server startup timeout')), 6000);
  srv.stdout.on('data', d => { if (String(d).includes(`:${PORT}`)) { clearTimeout(t); resolve(); } });
  srv.stderr.on('data', d => console.error(String(d)));
});

const connect = () => new Promise(res => {
  const s = io(SERVER_URL, { transports: ['websocket'] });
  s.on('connect', () => res(s));
});
const emit = (s, ev, data) => new Promise(res => s.emit(ev, data, res));
const waitPhase = (s, phase) => new Promise(res => {
  const f = st => { if (st.phase === phase) { s.off('state:sync', f); res(st); } };
  s.on('state:sync', f);
});

const tv = await connect();
const p1 = await connect();
const p2 = await connect();
const quick1 = await connect();
const quick2 = await connect();

try {
  const q1 = await emit(quick1, 'quick:join', { name: 'Quick One' });
  const q2 = await emit(quick2, 'quick:join', { name: 'Quick Two' });
  assert.equal(q2.code, q1.code, 'Quick Play puts players in the same public room');
  assert.ok(q1.playerId && q2.playerId, 'Quick Play joins both players');

  const { code } = await emit(tv, 'tv:open', {});
  assert.ok(code && code.length === 4, 'Room code generated');

  const j1 = await emit(p1, 'player:join', { code, name: 'Alice', avatar: 0 });
  const j2 = await emit(p2, 'player:join', { code, name: 'Bob', avatar: 1 });
  assert.ok(j1.playerId && j2.playerId, 'Both players joined');

  let latestState;
  p1.on('state:sync', st => { latestState = st; });
  await emit(p1, 'player:ready', { ready: true });
  p1.emit('game:start', { rounds: 1 });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(latestState.phase, 'WAITING', 'Host cannot start while another player is not ready');
  await emit(p2, 'player:ready', { ready: true });

  const wordSel = waitPhase(p1, 'WORD_SELECTION');
  p1.emit('game:start', { rounds: 1 });
  const st1 = await wordSel;
  const drawer = st1.drawerId === j1.playerId ? p1 : p2;
  const guesser = drawer === p1 ? p2 : p1;

  const choices = await new Promise(res => {
    if (st1.choices) return res(st1.choices);
    drawer.once('state:sync', st => res(st.choices));
  });
  assert.equal(choices.length, 3, '3 word choices provided');

  const drawingWait = waitPhase(drawer, 'DRAWING');
  drawer.emit('word:choose', { word: choices[0] });
  await drawingWait;

  drawer.emit('draw:start', { id: 's1', color: '#111111', size: 0.02, pts: [[0.1, 0.1], [0.5, 0.5]] });
  const undoSync = new Promise(resolve => drawer.once('draw:sync', resolve));
  drawer.emit('draw:undo');
  assert.equal((await undoSync).length, 0, 'Undo removes the latest stroke');
  const redoSync = new Promise(resolve => drawer.once('draw:sync', resolve));
  drawer.emit('draw:redo');
  assert.equal((await redoSync).length, 1, 'Redo restores the last undone stroke');
  const revealWait = waitPhase(tv, 'TURN_REVEAL');
  const gRes = await emit(guesser, 'guess', { text: choices[0] });
  assert.equal(gRes.correct, true, 'Exact guess accepted');
  const rev = await revealWait;
  assert.equal(rev.word, choices[0], 'Turn revealed correct word');
  assert.ok(rev.players.every(p => p.score > 0), 'Both drawer and guesser scored');

  console.log('Smoke test passed: room', code, 'word', choices[0]);
} finally {
  tv.close(); p1.close(); p2.close(); quick1.close(); quick2.close();
  srv.kill();
}
