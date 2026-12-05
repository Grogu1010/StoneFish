// Fifty opening lines, each played once with Zero on either side.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

const families = [
  ['e2e4 e7e5 g1f3 b8c6', [
    'f1b5 a7a6', 'f1b5 g8f6', 'f1c4 f8c5', 'f1c4 g8f6', 'd2d4 e5d4'
  ]],
  ['e2e4 c7c5 g1f3', [
    'd7d6 d2d4 c5d4', 'b8c6 d2d4 c5d4', 'e7e6 d2d4 c5d4',
    'b8c6 f1b5 g7g6', 'd7d6 f1b5 c8d7'
  ]],
  ['e2e4 e7e6 d2d4 d7d5', [
    'b1c3 f8b4', 'b1c3 g8f6', 'b1d2 g8f6', 'e4e5 c7c5', 'e4d5 e6d5'
  ]],
  ['e2e4 c7c6 d2d4 d7d5', [
    'b1c3 d5e4', 'b1d2 d5e4', 'e4e5 c8f5', 'e4d5 c6d5', 'f2f3 e7e6'
  ]],
  ['d2d4 d7d5 c2c4', [
    'e7e6 b1c3 g8f6', 'e7e6 g1f3 g8f6', 'c7c6 g1f3 g8f6',
    'd5c4 g1f3 g8f6', 'g8f6 c4d5 f6d5'
  ]],
  ['d2d4 g8f6 c2c4 e7e6', [
    'b1c3 f8b4', 'g1f3 b7b6', 'g1f3 f8b4', 'g2g3 d7d5', 'g1f3 d7d5'
  ]],
  ['d2d4 g8f6 c2c4 g7g6', [
    'b1c3 f8g7', 'b1c3 d7d5', 'g1f3 f8g7', 'g2g3 f8g7', 'f2f3 d7d5'
  ]],
  ['c2c4', [
    'e7e5 b1c3 g8f6', 'e7e5 g2g3 b8c6', 'c7c5 b1c3 b8c6',
    'g8f6 b1c3 e7e6', 'e7e6 g1f3 d7d5'
  ]],
  ['g1f3', [
    'd7d5 g2g3 g8f6', 'd7d5 c2c4 d5d4', 'g8f6 g2g3 g7g6',
    'g8f6 c2c4 b7b6', 'c7c5 c2c4 g8f6'
  ]],
  ['d2d4', [
    'd7d5 c1f4 g8f6', 'g8f6 c1f4 d7d5', 'f7f5 g2g3 g8f6',
    'g8f6 c2c4 c7c5', 'g8f6 g1f3 d7d5'
  ]]
];
const openings = families.flatMap(([prefix, lines]) => lines.map(line => `${prefix} ${line}`));
const games = openings.flatMap((opening, index) => [1, -1].map(zeroSide => ({
  id: index * 2 + (zeroSide === 1 ? 1 : 2),
  opening,
  zeroSide
})));
module.exports = { games };

const root = path.join(__dirname, '..');
const baselineRef = process.env.STONEFISH_BASELINE_REF || 'ef1aa45c57e9c12fec0aa294af3a44434a346f48';
const sharedFiles = [
  'StonefishChess.js', 'ARMX/ARMX-preview.js', 'ARMX/ARMX.js', 'ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js'
];

function loadEngine(source) {
  const engine = vm.createContext({ performance, console });
  vm.runInContext(source, engine, { filename: 'stonefish-zero-benchmark.js' });
  return engine;
}

function makeOpening(engine, opening) {
  const game = vm.runInContext('new Chess()', engine);
  for (const uci of opening.split(' ')) {
    assert.ok(game.move({ from: uci.slice(0, 2), to: uci.slice(2) }), `Illegal opening move ${uci} in ${opening}`);
  }
  return game;
}

function play({ id, opening, zeroSide }) {
  const zero = loadEngine(workerData.zeroSource);
  const baseline = loadEngine(workerData.baselineSource);
  const game = makeOpening(zero, opening);
  const trace = [];
  const started = performance.now();
  let outcome = 'unfinished';
  for (let plies = 0; plies <= 500; plies++) {
    if (!game.fastMoves().length) {
      outcome = game.in_check() ? (game.side === zeroSide ? 'loss' : 'win') : 'draw';
      break;
    }
    if (game.in_draw()) {
      outcome = 'draw';
      break;
    }
    if (plies === 500) break;

    const isZero = game.side === zeroSide;
    const move = isZero ? zero.getStonefishV62ZeroMove(game) : baseline.getStonefishV62Move(game);
    const search = isZero ? zero.SF62_ZERO_LAST_SEARCH : baseline.SF62_LAST_SEARCH;
    if (!move || !game.move(move)) {
      outcome = isZero ? 'illegal-zero' : 'illegal-v62';
      break;
    }
    trace.push({
      move: move.from + move.to + (move.promotion || ''),
      score: search?.score ?? null,
      depth: search?.depth ?? null,
      strategy: search?.strategy
    });
  }
  return {
    id, opening, zeroSide: zeroSide === 1 ? 'white' : 'black', outcome,
    plies: trace.length, fen: game.fen(), ms: Math.round(performance.now() - started), trace
  };
}

async function run() {
  assert.equal(new Set(openings).size, 50);
  const zeroSource = [...sharedFiles, 'models/v6_2.js', 'models/v6_2_zero.js']
    .map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
  const engine = loadEngine(zeroSource);
  const baselineSource = [...sharedFiles, 'models/v6_2.js'].map(file =>
    execFileSync('git', ['show', `${baselineRef}:${file}`], { cwd: root, encoding: 'utf8' })
  ).join('\n');
  for (const opening of openings) makeOpening(engine, opening);
  const limit = Number(process.env.STONEFISH_WORKERS || Math.min(8, os.availableParallelism()));
  assert.ok(Number.isInteger(limit) && limit >= 1 && limit <= games.length);

  const counts = { win: 0, draw: 0, loss: 0, unfinished: 0, 'illegal-zero': 0, 'illegal-v62': 0 };
  const order = games.map((_, index) => games[(index * 37 + games.length - 3) % games.length]);
  let next = 0;
  await Promise.all(Array.from({ length: limit }, () => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { baselineSource, zeroSource } });
    function startNext() {
      if (next < games.length) {
        worker.postMessage(order[next++]);
      } else {
        worker.terminate().then(resolve, reject);
      }
    }
    worker.on('error', reject);
    worker.on('message', result => {
      counts[result.outcome]++;
      console.log(JSON.stringify({ type: 'game', ...result }));
      startNext();
    });
    startNext();
  })));
  const zeroSourceSha256 = createHash('sha256').update(zeroSource).digest('hex');
  console.log(JSON.stringify({ type: 'summary', games: games.length, baselineRef, zeroSourceSha256, ...counts }));
  if (counts.win + counts.draw !== games.length) process.exitCode = 1;
}

if (require.main === module && isMainThread) {
  run().catch(error => {
    console.error(error);
    process.exit(1);
  });
} else if (!isMainThread && require.main === module) {
  parentPort.on('message', game => parentPort.postMessage(play(game)));
}
