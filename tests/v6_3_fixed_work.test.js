const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const shared = ['StonefishChess.js', 'ARMX/ARMX_1_5_Ultra.js', 'models/v6_2.js', 'models/v6_2_zero.js'].map(read).join('\n');
const wrapper = read('models/v6_3.js');

function createEngine(clock, originalCore = false) {
  // Compare the scalar move picker with the shipped SIMD kernel.
  let source = wrapper;
  if (originalCore) {
    const { buildArmx15WasmBytes } = require('../scripts/build_v6_1_armx15_wasm.cjs');
    const scalar = Buffer.from(buildArmx15WasmBytes(false)).toString('base64');
    source = wrapper.replace(/(\/\* __WASM_B64_START__ \*\/ )'[^']*'/, "$1'" + scalar + "'");
  }
  const scope = {};
  const Chess = new Function('globalThis', 'performance', shared + '\n' + source + '\nreturn Chess;')(scope, clock);
  return { scope, Chess };
}

test('v6.3 fixed work preserves the original core’s choices across clocks and call order', () => {
  const opening = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const middlegame = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
  let ticks = 1;
  const original = createEngine(performance, true);
  const optimized = createEngine({ now: () => ticks *= 2 });
  function search({ scope, Chess }, fen, nodes) {
    const game = new Chess(fen);
    const move = scope.getStonefishV63Move(game, { nodes, depth: 14, timeMs: 1 });
    const { ms, ...stats } = scope.SF63_LAST_SEARCH;
    assert.equal(game.fen(), fen);
    assert.ok(game.move(move));
    assert.ok(stats.nodes <= nodes);
    return { move, stats };
  }

  const first = search(original, opening, 16384);
  const second = search(original, middlegame, 4096);
  assert.deepEqual(search(optimized, middlegame, 4096), second);
  assert.deepEqual(search(optimized, opening, 16384), first);
  assert.deepEqual(search(optimized, opening, 16384), first);
  assert.throws(() => optimized.scope.getStonefishV63Move(new optimized.Chess(), { nodes: 255 }), RangeError);
});
