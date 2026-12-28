import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createHallOfFameStore, resolveHallOfFamePath } from './hallOfFame.js';

const baseDir = path.resolve('/app/server');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hof-test-'));

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

try {
  console.log('Running Hall of Fame persistent storage tests...');

  test('1. No env vars uses default server/halloffame.json', () => {
    assert.strictEqual(resolveHallOfFamePath({}, baseDir), path.join(baseDir, 'halloffame.json'));
  });

  test('2. DB_PATH determines default directory when HALL_OF_FAME_PATH is unset or blank', () => {
    const absDb = path.resolve('/tmp/test/sketchrush.db');
    assert.strictEqual(resolveHallOfFamePath({ DB_PATH: absDb }, baseDir), path.join(path.dirname(absDb), 'halloffame.json'));
    const dataDb = path.resolve('/data/sketchrush.db');
    assert.strictEqual(resolveHallOfFamePath({ DB_PATH: dataDb, HALL_OF_FAME_PATH: '   ' }, baseDir), path.join(path.dirname(dataDb), 'halloffame.json'));
  });

  test('3. Explicit HALL_OF_FAME_PATH takes precedence over DB_PATH', () => {
    const custom = path.resolve('/data/custom-hof.json');
    const db = path.resolve('/other/sketchrush.db');
    assert.strictEqual(resolveHallOfFamePath({ DB_PATH: db, HALL_OF_FAME_PATH: custom }, baseDir), custom);
  });

  test('4. Absolute paths are preserved exactly', () => {
    const target = path.join(tmpRoot, 'abs-hof.json');
    assert.strictEqual(resolveHallOfFamePath({ HALL_OF_FAME_PATH: target }, baseDir), target);
  });

  test('5. Relative configured paths resolve consistently against baseDir', () => {
    assert.strictEqual(
      resolveHallOfFamePath({ HALL_OF_FAME_PATH: 'data/hof.json' }, baseDir),
      path.resolve(baseDir, 'data/hof.json')
    );
    assert.strictEqual(
      resolveHallOfFamePath({ DB_PATH: 'data/sketchrush.db' }, baseDir),
      path.join(path.dirname(path.resolve(baseDir, 'data/sketchrush.db')), 'halloffame.json')
    );
  });

  test('6. Missing parent directory is created safely on save', () => {
    const nested = path.join(tmpRoot, 'deep', 'nested', 'halloffame.json');
    const store = createHallOfFameStore(nested);
    store.recordWinnerScore('Alice', 500);
    assert.strictEqual(store.saveHallOfFame(), true);
    assert.ok(fs.existsSync(nested));
    const parsed = JSON.parse(fs.readFileSync(nested, 'utf8'));
    assert.strictEqual(parsed.topScores[0].name, 'Alice');
    assert.strictEqual(parsed.topScores[0].score, 500);
  });

  test('7. Missing file initializes with default empty structure without creating file on load', () => {
    const missing = path.join(tmpRoot, 'does-not-exist.json');
    const store = createHallOfFameStore(missing);
    assert.deepStrictEqual(store.getHallOfFame(), { topScores: [], fastestGuess: null });
    assert.strictEqual(fs.existsSync(missing), false);
  });

  test('8. Existing valid JSON is preserved on load', () => {
    const valid = path.join(tmpRoot, 'valid.json');
    const seed = {
      topScores: [{ name: 'Kalp', score: 900, date: 1700000000000 }],
      fastestGuess: { name: 'Maya', ms: 3200, secs: '3.2' },
    };
    fs.writeFileSync(valid, JSON.stringify(seed, null, 2));
    const store = createHallOfFameStore(valid);
    assert.deepStrictEqual(store.getHallOfFame(), seed);
  });

  test('9. Ranking (top 5 desc) and fastestGuess logic remain unchanged', () => {
    const rankFile = path.join(tmpRoot, 'rank.json');
    const store = createHallOfFameStore(rankFile);
    store.recordWinnerScore('P1', 100);
    store.recordWinnerScore('P2', 400);
    store.recordWinnerScore('P3', 300);
    store.recordWinnerScore('P4', 200);
    store.recordWinnerScore('P5', 600);
    store.recordWinnerScore('P6', 500);
    store.recordWinnerScore('Ignored', 0);
    store.recordFastestGuess({ name: 'Slow', ms: 8500 });
    store.recordFastestGuess({ name: 'Fast', ms: 2400 });
    store.recordFastestGuess({ name: 'Slower', ms: 5000 });
    const hof = store.getHallOfFame();
    assert.strictEqual(hof.topScores.length, 5);
    assert.deepStrictEqual(hof.topScores.map(x => x.name), ['P5', 'P6', 'P2', 'P3', 'P4']);
    assert.strictEqual(hof.fastestGuess.name, 'Fast');
    assert.strictEqual(hof.fastestGuess.secs, '2.4');
    assert.strictEqual(store.saveHallOfFame(), true);
  });

  test('10. Malformed JSON does NOT silently overwrite or destroy existing file', () => {
    const badFile = path.join(tmpRoot, 'malformed.json');
    const original = '{ not valid json ';
    fs.writeFileSync(badFile, original);
    const store = createHallOfFameStore(badFile);
    store.recordWinnerScore('NewWinner', 999);
    assert.strictEqual(store.saveHallOfFame(), false, 'Save must refuse to overwrite malformed file');
    assert.strictEqual(fs.readFileSync(badFile, 'utf8'), original, 'Original malformed file must stay intact');
  });

  test('11. Unexpected JSON schema (missing topScores array) is preserved without overwriting', () => {
    const oddFile = path.join(tmpRoot, 'unexpected.json');
    const original = JSON.stringify({ other: 'data' });
    fs.writeFileSync(oddFile, original);
    const store = createHallOfFameStore(oddFile);
    store.recordWinnerScore('NewWinner', 777);
    assert.strictEqual(store.saveHallOfFame(), false);
    assert.strictEqual(fs.readFileSync(oddFile, 'utf8'), original);
  });

  console.log(`\nALL ${passed} HALL OF FAME PERSISTENT STORAGE TESTS PASSED`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
