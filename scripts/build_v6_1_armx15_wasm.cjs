'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { WasmModuleBuilder } = require('./wasm_dsl.cjs');
const { MEM_PAGES, M, addGlobals } = require('./wasm_v61_layout.cjs');
const { addMovegenFuncs } = require('./wasm_v61_movegen.cjs');
const { addEvalFuncs } = require('./wasm_armx15_eval.cjs');
const { addSearchFuncs } = require('./wasm_v61_search.cjs');
const { initStaticTablesInWasmMemory } = require('./build_v6_1_wasm.cjs');

function buildArmx15WasmBytes(vectorPicker = false) {
  const b = new WasmModuleBuilder(MEM_PAGES);
  addGlobals(b);
  addMovegenFuncs(b);
  addEvalFuncs(b);
  addSearchFuncs(b, vectorPicker);
  return b.build();
}

function initArmx15TablesInWasmMemory(memBuffer) {
  initStaticTablesInWasmMemory(memBuffer);
  const u8 = new Uint8Array(memBuffer);
  for (let d = 1; d < 32; d += 1) {
    for (let m = 1; m < 64; m += 1) {
      u8[M.LMR_TABLE + ((d << 6) | m)] = (0.85 + (Math.log(d) * Math.log(m)) / 1.95) | 0;
    }
  }
}

function verifyArmx15Wasm(bytes) {
  if (!WebAssembly.validate(bytes)) {
    throw new Error('WebAssembly.validate failed for ARMX 1.5 Lite WASM module');
  }
  const mod = new WebAssembly.Module(bytes);
  const inst = new WebAssembly.Instance(mod, {});
  const w = inst.exports;
  initArmx15TablesInWasmMemory(w.memory.buffer);
  const memI8 = new Int8Array(w.memory.buffer);
  const memI32 = new Int32Array(w.memory.buffer);

  const root = path.resolve(__dirname, '..');
  const ctx = vm.createContext({
    console,
    Math,
    performance,
    Int8Array, Int16Array, Int32Array,
    Uint8Array, Uint16Array, Uint32Array,
    Float64Array, BigInt64Array,
    Map, Set, Array, Object, Number, String, JSON
  });
  ctx.globalThis = ctx;
  ctx.self = ctx;
  ctx.window = ctx;
  const chessCode = fs.readFileSync(path.join(root, 'StonefishChess.js'), 'utf8') + '\nglobalThis.Chess = Chess;\n';
  vm.runInContext(chessCode, ctx, { filename: 'StonefishChess.js' });

  const loadWasmPos = (game, forceCache = 0) => {
    memI8.set(game.boardState, M.board);
    const pBase = M.params >>> 2;
    memI32[pBase + 0] = game.side;
    memI32[pBase + 1] = game.castling;
    memI32[pBase + 2] = game.ep;
    memI32[pBase + 3] = game.halfmove;
    memI32[pBase + 4] = game.kingSq[1];
    memI32[pBase + 5] = game.kingSq[-1];
    memI32[pBase + 7] = 100;
    memI32[pBase + 8] = 0;
    return w.preparePosition(0, forceCache);
  };

  const testFens = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
    'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
    'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
    'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
    '8/2P2pk1/6p1/3R4/8/4K3/5PP1/8 w - - 0 1',
    '8/8/8/4k3/8/8/3Q4/4K3 w - - 0 1',
    'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
    '4k3/8/8/3Pp3/8/8/8/4K3 w - e6 0 1'
  ];

  const jsPerft = (game, depth) => {
    const ms = game.fastMoves();
    if (depth <= 1) return ms.length;
    let total = 0;
    for (let i = 0; i < ms.length; i += 1) {
      game._applyRaw(ms[i], false);
      total += jsPerft(game, depth - 1);
      game._undoRaw();
    }
    return total;
  };

  for (const fen of testFens) {
    const game = new ctx.Chess(fen);
    w.clearEvalCache();
    loadWasmPos(game, 0);
    const ev = w.evaluate();
    if (!Number.isFinite(ev) || Math.abs(ev) > 25000) {
      throw new Error(`Invalid eval ${ev} on ${fen}`);
    }
    const rLen = w.prepareSearch();
    const jsMoves = game.fastMoves();
    if (rLen !== jsMoves.length) {
      throw new Error(`Legal move count mismatch on ${fen}: wasm=${rLen}, js=${jsMoves.length}`);
    }
    const wp2 = Number(w.perft(2));
    const jp2 = jsPerft(game, 2);
    if (wp2 !== jp2) {
      throw new Error(`Perft(2) mismatch on ${fen}: wasm=${wp2}, js=${jp2}`);
    }
  }

  // Test Search smoke on opening position
  w.clearSearchTables();
  w.clearEvalCache();
  const openGame = new ctx.Chess();
  loadWasmPos(openGame, 1);
  const rLen = w.prepareSearch();
  w.orderRootMoves(24);
  const t0 = performance.now();
  for (let d = 1; d <= 8; d += 1) {
    w.searchDepth(d, -32000, 32000, 2000000);
  }
  const t1 = performance.now();
  const outBase = M.out >>> 2;
  const bestM = memI32[outBase + 0];
  const bestSc = memI32[outBase + 1];
  const nodes = w.getNodeCount();

  console.log(`Validated ARMX 1.5 Lite WASM (${testFens.length} perft2 + eval positions, 0 mismatches).`);
  console.log(`WASM size: ${bytes.length} bytes (${(bytes.length / 1024).toFixed(1)} KB), b64=${Buffer.from(bytes).toString('base64').length} chars`);
  console.log(`Opening depth 8 smoke: ${(t1 - t0).toFixed(2)} ms, nodes=${nodes}, bestMove=0x${bestM.toString(16)}, score=${bestSc}, rootLen=${rLen}`);
}

if (require.main === module) {
  const bytes = buildArmx15WasmBytes();
  const b64 = Buffer.from(bytes).toString('base64');
  if (process.argv.includes('--inject-model')) {
    const modelPath = path.resolve(__dirname, '..', 'models', 'v6_1_armx15.js');
    const src = fs.readFileSync(modelPath, 'utf8');
    const updated = src.replace(
      /(\/\* __WASM_B64_START__ \*\/\s*')[^']*('\s*\/\* __WASM_B64_END__ \*\/)/,
      (_, p1, p2) => `${p1}${b64}${p2}`
    );
    if (updated === src && !src.includes(b64)) {
      throw new Error('Could not find __WASM_B64_START__/__WASM_B64_END__ markers in models/v6_1_armx15.js');
    }
    fs.writeFileSync(modelPath, updated);
    console.log(`Injected ${b64.length}-char WASM binary into ${modelPath}`);
  }
  verifyArmx15Wasm(bytes);
}

module.exports = { buildArmx15WasmBytes, initArmx15TablesInWasmMemory };
