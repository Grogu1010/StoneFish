'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const os = require('node:os');
const { WasmModuleBuilder } = require('./wasm_dsl.cjs');
const { MEM_PAGES, M, addGlobals } = require('./wasm_v67_layout.cjs');
const { addMovegenFuncs } = require('./wasm_v67_movegen.cjs');
const { addEvalFuncs } = require('./wasm_v67_eval.cjs');
const { addSearchFuncs } = require('./wasm_v67_search.cjs');
const { initStaticTablesInWasmMemory } = require('./build_v6_1_wasm.cjs');

function buildV67WasmBytes({ prism = false, nativeSliders = false, kingNet = null, vanguard = true, forge = false, compass = false, pulse = vanguard && !forge && !compass } = {}) {
  const b = new WasmModuleBuilder(MEM_PAGES);
  addGlobals(b);
  if (kingNet) {
    if (!pulse) throw Error('kingNet requires incremental evaluation');
    require('../native/v7/king.cjs').install(b,kingNet);
  } else if (pulse) require('./pulse.cjs').install(b,Buffer.from(require('./pulse-weights.json').weights,'base64'));
  addMovegenFuncs(b, pulse, kingNet ? 1024 : 256);
  addEvalFuncs(b, vanguard, pulse, !!kingNet);
  b.prism = prism;
  addSearchFuncs(b, true, forge || compass || pulse, compass || pulse, pulse, !!kingNet);
  if (nativeSliders) for (const f of b.funcs) {
    if (f.name === "bishopAttacks" || f.name === "rookAttacks") f.inline = false;
  }
  let bytes = b.build();
  if (process.env.WASM_OPT) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stonefish-v67-'));
    try {
      const input = path.join(tmp, 'in.wasm');
      const output = path.join(tmp, 'out.wasm');
      fs.writeFileSync(input, bytes);
      const level = process.env.STONEFISH_WASM_OPT_LEVEL || '-O3';
      if (!['-O2', '-O3', '-O4'].includes(level)) throw new Error('Invalid WASM optimization level: ' + level);
      execFileSync(process.env.WASM_OPT, ['--enable-simd', '--enable-bulk-memory', level, input, '-o', output]);
      bytes = fs.readFileSync(output);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  return bytes;
}

const MOB_TABLES = [
  [M.MOB_N_MG, [-20, -10, -3, 2, 7, 11, 15, 18, 21]],
  [M.MOB_N_EG, [-24, -12, -3, 3, 8, 13, 17, 20, 22]],
  [M.MOB_B_MG, [-24, -14, -6, 0, 5, 10, 14, 18, 21, 24, 27, 29, 31, 33]],
  [M.MOB_B_EG, [-28, -16, -7, -1, 5, 10, 15, 19, 23, 26, 29, 31, 33, 35]],
  [M.MOB_R_MG, [-16, -10, -5, -1, 2, 5, 8, 11, 13, 15, 17, 19, 21, 22, 24]],
  [M.MOB_R_EG, [-24, -15, -8, -2, 3, 8, 13, 17, 21, 24, 27, 30, 32, 34, 36]],
  [M.MOB_Q_MG, [-16, -12, -9, -6, -4, -2, 0, 2, 4, 6, 8, 9, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]],
  [M.MOB_Q_EG, [-20, -15, -11, -8, -5, -2, 0, 3, 5, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 27, 29, 30, 31, 32, 33, 34, 35, 36]]
];

function initV67TablesInWasmMemory(memBuffer) {
  initStaticTablesInWasmMemory(memBuffer);
  const i32 = new Int32Array(memBuffer);
  const u8 = new Uint8Array(memBuffer);

  const passedEg = [0, 0, 12, 26, 55, 102, 180, 0];
  for (let i = 0; i < passedEg.length; i += 1) {
    i32[(M.PASSED_EG >>> 2) + i] = passedEg[i];
  }

  const mgBase = M.MG_PST >>> 2;
  const egBase = M.EG_PST >>> 2;
  for (let sq = 0; sq < 64; sq += 1) {
    const f = sq & 7;
    const r = sq >> 3;
    const center = 7 - Math.abs(2 * f - 7) - Math.abs(2 * r - 7);
    const cScore = 6 - (Math.abs(2 * f - 7) + Math.abs(2 * r - 7)) * 0.5;
    const fCenter = 7 - Math.abs(2 * f - 7);

    let pMg = r * 6 + fCenter * 3;
    if (r >= 3 && f >= 2 && f <= 5) pMg += 14;
    if (r === 2 && (f === 3 || f === 4)) pMg += 10;
    if (r === 1 && (f === 3 || f === 4)) pMg -= 14;
    if (r >= 3 && (f === 0 || f === 7)) pMg -= 8;
    i32[mgBase + 64 + sq] = pMg;
    i32[egBase + 64 + sq] = r * r * 2 + fCenter;

    let nMg = Math.round(center * 4);
    if (r === 0) nMg -= 23;
    if (f === 0 || f === 7) nMg -= 16;
    if (r === 1 && (f === 3 || f === 4)) nMg -= 12;
    if (r >= 2 && r <= 5 && f >= 2 && f <= 5) nMg += 12;
    if (r === 4 && (f === 2 || f === 3 || f === 4 || f === 5)) nMg += 6;
    i32[mgBase + 2 * 64 + sq] = nMg;
    i32[egBase + 2 * 64 + sq] = Math.round(cScore * 6) - (f === 0 || f === 7 ? 10 : 0);

    let bMg = Math.round(center * 4) + r * 2;
    if (r === 0) bMg -= 22;
    if ((f === 1 || f === 6) && r === 1) bMg += 12;
    if ((f === 2 || f === 5) && r === 3) bMg += 12;
    if ((f === 1 || f === 6) && r === 4) bMg += 10;
    i32[mgBase + 3 * 64 + sq] = bMg;
    i32[egBase + 3 * 64 + sq] = Math.round(cScore * 4);

    let rMg = r === 6 ? 28 : r * 2;
    if (r === 0 && (f === 3 || f === 4 || f === 2 || f === 5)) rMg += 8;
    if (r === 0 && (f === 0 || f === 7)) rMg -= 6;
    i32[mgBase + 4 * 64 + sq] = rMg;
    i32[egBase + 4 * 64 + sq] = (r === 6 ? 20 : 0) + Math.round(cScore * 2);

    let qMg = Math.round(center * 2);
    if (r > 2) qMg -= 10;
    if (r === 0 && f === 3) qMg += 6;
    if (r === 1 && (f === 3 || f === 4 || f === 2)) qMg += 5;
    i32[mgBase + 5 * 64 + sq] = qMg;
    i32[egBase + 5 * 64 + sq] = Math.round(cScore * 4);

    let kMg = -Math.round(center * 5) - r * 14;
    if (r === 0 && (f === 6 || f === 2 || f === 1)) kMg += 46;
    else if (r === 0 && f === 7) kMg += 24;
    else if (r === 0 && (f === 3 || f === 5)) kMg -= 12;
    i32[mgBase + 6 * 64 + sq] = kMg;
    i32[egBase + 6 * 64 + sq] = Math.round(cScore * 13);
  }

  for (let d = 1; d < 32; d += 1) {
    for (let m = 1; m < 64; m += 1) {
      u8[M.LMR_TABLE + ((d << 6) | m)] = (0.80 + (Math.log(d) * Math.log(m)) / 1.80) | 0;
    }
  }

  const correction = [0,0,0,0,-17,-2,-22,-22,-22,-22,-22,-22,-12,-22,-22,-22,-20,-22,-18,-9,-22,-8,-5,-17,0,4,-4,-3,0,0,0,0,2,22,-14,0,15,10,9,4,12,13,22,0,22,-2,-22,-17,1,22,11,22,14,8,6,-2,8,4,6,4,-13,1,0,-1,1,4,22,6,22,22,-15,22,22,22,-3,1,1,2,-22,7,-3,13,5,12,-7,5,2,-4,5,0,-5,-3,0,0,0,-1,7,15,-7,-9,-2,1,-1,1,10,-2,5,-3,-5,2,5,8,-3,14,4,-1,-4,1,21,3,-22,-7,-4,-9,3,0,-2,-1,-6,6,12,5,-3,-9,12,11,-22,7,6,-12,-3,5,7,1,-4,-5,5,-9,-4,-5,2,-2,3,1,-8,-2,-2,2,0,1,-18,-22,-9,22,0,11,-1,22,2,8,5,-2,-8,3,-2,0,0,-3,-4,-3,1,-1,2,0,1,1,1,-1,0,1,0,0,0,0,0,0,-12,-7,-1,-22,-22,-22,-22,2,-19,-22,-22,-22,3,-22,-22,-22,-22,-3,-11,-4,5,17,-10,-3,0,0,0,0,1,-10,-12,1,3,11,12,6,3,11,-22,-1,16,-11,-11,5,1,-4,3,-22,4,-4,4,2,3,8,2,1,8,5,1,-3,1,3,-15,15,-2,22,8,-22,22,22,0,18,-4,-2,21,7,-5,2,1,-6,1,11,-2,4,10,-3,-2,-3,0,1,0,-2,17,16,22,-6,7,-6,-12,-17,9,5,4,-11,1,-2,-1,9,8,22,5,2,-7,4,12,9,-11,-3,-13,-22,9,3,-8,1,-2,-9,9,-1,-5,-1,-3,-1,-2,-6,-6,1,-1,0,2,2,-6,1,2,-1,2,-3,3,1,1,2,-7,-2,-5,0,-1,0,3,-5,-20,12,22,14,11,-6,6,15,22,-4,-22,3,-15,1,-6,-9,-15,-7,3,-1,5,1,3,5,3,-6,0,3,-1,-1];
  for (let t = 1; t <= 6; t += 1) {
    for (let sq = 0; sq < 64; sq += 1) {
      const j = (t - 1) * 32 + (sq >> 3) * 4 + Math.min(sq & 7, 7 - (sq & 7));
      i32[mgBase + 64 * t + sq] += correction[j];
      i32[egBase + 64 * t + sq] += correction[j + 192];
    }
  }

  for (let i = 0; i < 7 * 64; i += 1) {
    const mg = i32[mgBase + i];
    const eg = i32[egBase + i];
    i32[(M.PACKED_PST >>> 2) + i] = (mg & 65535) | (eg << 16);
  }

  for (const [offset, arr] of MOB_TABLES) {
    const base = offset >>> 2;
    const tail = arr[arr.length - 1];
    for (let i = 0; i < 32; i += 1) {
      i32[base + i] = i < arr.length ? arr[i] : tail;
    }
  }
}

function verifyV67Wasm(bytes) {
  if (!WebAssembly.validate(bytes)) {
    throw new Error('WebAssembly.validate failed for Stonefish v6.7 WASM module');
  }
  const mod = new WebAssembly.Module(bytes);
  const inst = new WebAssembly.Instance(mod, {});
  const w = inst.exports;
  initV67TablesInWasmMemory(w.memory.buffer);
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

  const loadWasmPos = (game, forceCache = 0, target = w) => {
    const mI8 = new Int8Array(target.memory.buffer);
    const mI32 = new Int32Array(target.memory.buffer);
    mI8.set(game.boardState, M.board);
    const pBase = M.params >>> 2;
    mI32[pBase + 0] = game.side;
    mI32[pBase + 1] = game.castling;
    mI32[pBase + 2] = game.ep;
    mI32[pBase + 3] = game.halfmove;
    mI32[pBase + 4] = game.kingSq[1];
    mI32[pBase + 5] = game.kingSq[-1];
    mI32[pBase + 7] = 115;
    mI32[pBase + 8] = 0;
    mI32[pBase + 9] = 1;
    mI32[pBase + 10] = 1;
    mI32[pBase + 11] = 1;
    mI32[pBase + 12] = 2;
    mI32[pBase + 13] = 2;
    mI32[pBase + 14] = 4;
    return target.preparePosition(0, forceCache);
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
    '4k3/8/8/3Pp3/8/8/8/4K3 w - e6 0 1',
    'r3k2r/8/8/8/8/8/8/R3K2R w Q - 0 1',
    'r3k2r/8/8/8/8/8/8/R3K2R b kq - 0 1',
    '4r2k/8/8/8/1b6/8/3B4/4K3 w - - 0 1',
    '4r2k/8/8/8/1b6/8/8/4K3 w - - 0 1',
    '7k/8/8/3pP3/4K3/8/8/8 w - d6 0 1',
    'k7/8/8/8/8/5n2/3P4/4K3 w - - 0 1'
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
    const wp3 = Number(w.perft(3));
    const jp3 = jsPerft(game, 3);
    if (wp3 !== jp3) {
      throw new Error(`Perft(3) mismatch on ${fen}: wasm=${wp3}, js=${jp3}`);
    }
  }

  const reference = new WebAssembly.Instance(mod, {}).exports;
  initV67TablesInWasmMemory(reference.memory.buffer);
  let checkedMoves = 0;
  let checkedEvals = 0;
  const checkPositions = testFens.map(fen => new ctx.Chess(fen));
  for (let seed of [0x1234abcd, 0x9e3779b9, 0x4c957f2d, 0xdeadbeef]) {
    const sample = new ctx.Chess();
    for (let ply = 0; ply < 100 && !sample.game_over(); ply += 1) {
      if (ply % 2 === 0 || sample.in_check()) checkPositions.push(new ctx.Chess(sample.fen()));
      const moves = sample.fastMoves();
      if (!moves.length) break;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      sample._applyRaw(moves[seed % moves.length], false);
    }
  }
  const stateNames = [
    'side', 'castling', 'ep', 'halfmove', 'wk', 'bk',
    'incMg', 'incEg', 'incPhase', 'incWPhase', 'incBPhase', 'incWRawMat', 'incBRawMat',
    'hash', 'pawnHash', 'wOcc', 'bOcc', 'wPawns', 'bPawns', 'wNonPawn', 'bNonPawn',
    'wKnights', 'wBishops', 'wRooks', 'wQueens', 'bKnights', 'bBishops', 'bRooks', 'bQueens',
    'wNonPawnHash', 'bNonPawnHash'
  ];

  for (const game of checkPositions) {
    loadWasmPos(game, 1);
    const n = w.prepareSearch();
    const rootMoves = new Int32Array(w.memory.buffer, M.rootMoveBuf, n);
    const legal = game.fastMoves();
    const checked = Number(game.in_check());
    if (w.cachedCheckState(0) !== checked) throw new Error('Cached root check mismatch: ' + game.fen());
    const rootState = Array.from({ length: stateNames.length }, (_, i) => w.debugState(i));
    const rootBoard = Array.from(new Int8Array(w.memory.buffer, M.board, 80));
    if (n !== legal.length) throw new Error('Legal move count mismatch in check-detector probe: ' + game.fen());
    for (let i = 0; i < n; i += 1) {
      const m = rootMoves[i];
      const raw = legal.find(r => r.from === (m & 63) && r.to === ((m >>> 6) & 63) && (r.promotion || 0) === ((m >>> 18) & 7));
      if (!raw) throw new Error('Native root move missing from JS: ' + game.fen() + ' move=' + m);
      if (!w.makeMove(m, 0, checked)) throw new Error('Native root move rejected on replay');
      game._applyRaw(raw, false);
      const expected = Number(game.in_check());
      const actual = w.givesCheckAfterMake(m);
      const first = i % 2 ? w.cachedCheckState(1) : w.cacheCheckAfterMake(m, 1);
      const second = i % 2 ? w.cacheCheckAfterMake(m, 1) : w.cachedCheckState(1);
      if (first !== expected || second !== expected) throw new Error('Cached child check mismatch: ' + game.fen());
      if (actual !== expected) throw new Error('Check detector mismatch: ' + game.fen() + ' native=' + actual + ' js=' + expected);

      w.clearEvalCache();
      reference.clearEvalCache();
      loadWasmPos(game, 1, reference);
      const incremental = w.evaluate();
      const rebuilt = reference.evaluate();
      const differences = stateNames.flatMap((name, idx) => {
        const a = w.debugState(idx);
        const b = reference.debugState(idx);
        return a === b ? [] : [name + ':' + a + '/' + b];
      });
      const boardA = new Int8Array(w.memory.buffer, M.board, 80);
      const boardB = new Int8Array(reference.memory.buffer, M.board, 80);
      for (let j = 0; j < 80; j += 1) {
        if (boardA[j] !== boardB[j]) differences.push('board/count[' + j + ']:' + boardA[j] + '/' + boardB[j]);
      }
      if (differences.length || incremental !== rebuilt) {
        throw new Error('Incremental state mismatch: ' + game.fen() + ' move=' + raw.from + '-' + raw.to + ' native=' + incremental + ' rebuilt=' + rebuilt + ' state=' + differences.join(','));
      }
      checkedEvals += 1;
      game._undoRaw();
      w.unmakeMove(m, 0);
      if (w.cachedCheckState(0) !== checked) throw new Error('Cached parent check lost on unmake: ' + game.fen());
      for (let idx = 0; idx < rootState.length; idx += 1) {
        if (w.debugState(idx) !== rootState[idx]) throw new Error('Unmake state mismatch: ' + game.fen() + ' global=' + stateNames[idx]);
      }
      const unmadeBoard = new Int8Array(w.memory.buffer, M.board, 80);
      for (let idx = 0; idx < rootBoard.length; idx += 1) {
        if (unmadeBoard[idx] !== rootBoard[idx]) throw new Error('Unmake board mismatch: ' + game.fen() + ' index=' + idx);
      }
      checkedMoves += 1;
    }
  }
  console.log('Check detector parity: ' + checkedMoves + ' legal moves, zero mismatches.');
  console.log('Incremental eval parity: ' + checkedEvals + ' legal child positions, zero mismatches.');

  w.clearSearchTables();
  w.clearEvalCache();
  const openGame = new ctx.Chess();
  loadWasmPos(openGame, 1);
  const rLen = w.prepareSearch();
  w.orderRootMoves(24);
  const t0 = performance.now();
  for (let d = 1; d <= 10; d += 1) {
    if (w.searchDepth(d, -32000, 32000, 4000000)) throw new Error('Opening search aborted at depth ' + d);
    if (memI32[(M.rootMoveBuf >>> 2)] !== memI32[M.out >>> 2]) throw new Error('Root leader not promoted at depth ' + d);
    const scores = new Int32Array(w.memory.buffer, M.rootScoreBuf, rLen);
    for (let i = 2; i < rLen; i += 1) {
      if (scores[i - 1] < scores[i]) throw new Error('Root ordering regression at depth ' + d + ', index ' + i);
    }
  }
  const t1 = performance.now();
  const outBase = M.out >>> 2;
  const bestM = memI32[outBase + 0];
  const bestSc = memI32[outBase + 1];
  const nodes = w.getNodeCount();

  console.log(`Validated Stonefish v6.7 WASM (${testFens.length} perft2+perft3+eval positions, 0 mismatches).`);
  console.log(`WASM size: ${bytes.length} bytes (${(bytes.length / 1024).toFixed(1)} KB), b64=${Buffer.from(bytes).toString('base64').length} chars`);
  console.log(`Opening depth 10 smoke: ${(t1 - t0).toFixed(2)} ms, nodes=${nodes}, bestMove=0x${bestM.toString(16)}, score=${bestSc}, rootLen=${rLen}`);
}

if (require.main === module) {
  if (['--reserve', '--vanguard', '--forge', '--compass'].some(flag => process.argv.includes(flag))) {
    throw new Error('Use the corresponding experiment branch to regenerate earlier trials.');
  }
  const bytes = buildV67WasmBytes();
  const b64 = Buffer.from(bytes).toString('base64');
  if (process.argv.includes('--inject-model')) {
    const modelPath = path.resolve(__dirname, '..', 'models', 'v6_7.js');
    const src = fs.readFileSync(modelPath, 'utf8');
    const marker = /(\/\* __WASM_B64_START__ \*\/\s*')[^']*('\s*\/\* __WASM_B64_END__ \*\/)/;
    if (!marker.test(src)) {
      throw new Error('Could not find __WASM_B64_START__/__WASM_B64_END__ markers in models/v6_7.js');
    }
    const updated = src.replace(marker, (_, p1, p2) => `${p1}${b64}${p2}`);
    fs.writeFileSync(modelPath, updated);
    console.log(`Injected ${b64.length}-char WASM binary into ${modelPath}`);
  }
  verifyV67Wasm(bytes);
}

module.exports = { buildV67WasmBytes, initV67TablesInWasmMemory };
