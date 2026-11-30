'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { WasmModuleBuilder } = require('./wasm_dsl.cjs');
const { MEM_PAGES, M, addGlobals } = require('./wasm_v61_layout.cjs');
const { addMovegenFuncs } = require('./wasm_v61_movegen.cjs');
const { addEvalFuncs } = require('./wasm_v61_eval.cjs');
const { addSearchFuncs } = require('./wasm_v61_search.cjs');

function buildV61WasmBytes() {
  const b = new WasmModuleBuilder(MEM_PAGES);
  addGlobals(b);
  addMovegenFuncs(b);
  addEvalFuncs(b);
  addSearchFuncs(b);
  return b.build();
}

function initStaticTablesInWasmMemory(memBuffer) {
  const i32 = new Int32Array(memBuffer);
  const u8 = new Uint8Array(memBuffer);
  const i64 = new BigInt64Array(memBuffer);

  const writeI32 = (byteOff, arr) => {
    const base = byteOff >>> 2;
    for (let i = 0; i < arr.length; i += 1) i32[base + i] = arr[i];
  };
  const pack64 = (lo, hi) => (BigInt(hi >>> 0) << 32n) | BigInt(lo >>> 0);

  const KNIGHT_DF = [1, 2, 2, 1, -1, -2, -2, -1];
  const KNIGHT_DR = [2, 1, -1, -2, -2, -1, 1, 2];
  const ALL_DF = [1, 1, -1, -1, 1, -1, 0, 0];
  const ALL_DR = [1, -1, 1, -1, 0, 0, 1, -1];

  writeI32(M.MG_VAL, [0, 100, 320, 335, 505, 975, 20000]);
  writeI32(M.EG_VAL, [0, 110, 310, 335, 525, 985, 20000]);
  writeI32(M.SEE_VAL, [0, 100, 320, 335, 505, 975, 20000]);
  writeI32(M.PHASE_INC, [0, 0, 1, 1, 2, 4, 0]);
  writeI32(M.PASSED_MG, [0, 0, 10, 18, 36, 68, 115, 0]);
  writeI32(M.PASSED_EG, [0, 0, 16, 34, 68, 125, 215, 0]);
  writeI32(M.KNIGHT_DF, KNIGHT_DF);
  writeI32(M.KNIGHT_DR, KNIGHT_DR);
  writeI32(M.ALL_DF, ALL_DF);
  writeI32(M.ALL_DR, ALL_DR);

  let seed = 0x9E3779B9;
  const nextI32 = () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) | 0;
  };
  const zpBase = M.Z_PIECE >>> 3;
  for (let i = 0; i < 13 * 64; i += 1) {
    const hi = nextI32();
    const lo = nextI32();
    i64[zpBase + i] = pack64(lo, hi);
  }
  const zcBase = M.Z_CASTLE >>> 3;
  for (let i = 0; i < 16; i += 1) {
    const hi = nextI32();
    const lo = nextI32();
    i64[zcBase + i] = pack64(lo, hi);
  }
  const zeBase = M.Z_EP >>> 3;
  for (let i = 0; i < 65; i += 1) {
    const hi = nextI32();
    const lo = nextI32();
    i64[zeBase + i] = pack64(lo, hi);
  }
  {
    const hi = nextI32();
    const lo = nextI32();
    i64[M.Z_SIDE >>> 3] = pack64(lo, hi);
  }

  const fileArr = new BigInt64Array(8);
  for (let f = 0; f < 8; f += 1) {
    let bb = 0n;
    for (let r = 0; r < 8; r += 1) bb |= 1n << BigInt((r << 3) | f);
    fileArr[f] = bb;
    i64[(M.FILE_BB >>> 3) + f] = bb;
  }
  for (let f = 0; f < 8; f += 1) {
    let adj = 0n;
    if (f > 0) adj |= fileArr[f - 1];
    if (f < 7) adj |= fileArr[f + 1];
    i64[(M.ADJ_FILE >>> 3) + f] = adj;
  }

  const mgBase = M.MG_PST >>> 2;
  const egBase = M.EG_PST >>> 2;
  for (let sq = 0; sq < 64; sq += 1) {
    const f = sq & 7;
    const r = sq >> 3;
    let pw = 0n;
    for (let rr = r + 1; rr < 8; rr += 1) {
      for (let ff = Math.max(0, f - 1); ff <= Math.min(7, f + 1); ff += 1) {
        pw |= 1n << BigInt((rr << 3) | ff);
      }
    }
    i64[(M.PASSED_W >>> 3) + sq] = pw;

    let pb = 0n;
    for (let rr = r - 1; rr >= 0; rr -= 1) {
      for (let ff = Math.max(0, f - 1); ff <= Math.min(7, f + 1); ff += 1) {
        pb |= 1n << BigInt((rr << 3) | ff);
      }
    }
    i64[(M.PASSED_B >>> 3) + sq] = pb;

    let na = 0n;
    let ka = 0n;
    for (let i = 0; i < 8; i += 1) {
      const nf = f + KNIGHT_DF[i];
      const nr = r + KNIGHT_DR[i];
      if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) na |= 1n << BigInt((nr << 3) | nf);
      const kf = f + ALL_DF[i];
      const kr = r + ALL_DR[i];
      if (kf >= 0 && kf < 8 && kr >= 0 && kr < 8) ka |= 1n << BigInt((kr << 3) | kf);
    }
    i64[(M.KNIGHT_ATK >>> 3) + sq] = na;
    i64[(M.KING_ATK >>> 3) + sq] = ka;

    let wpTo = 0n;
    if (r > 0) {
      if (f > 0) wpTo |= 1n << BigInt(((r - 1) << 3) | (f - 1));
      if (f < 7) wpTo |= 1n << BigInt(((r - 1) << 3) | (f + 1));
    }
    i64[(M.W_PAWN_ATK_TO >>> 3) + sq] = wpTo;

    let bpTo = 0n;
    if (r < 7) {
      if (f > 0) bpTo |= 1n << BigInt(((r + 1) << 3) | (f - 1));
      if (f < 7) bpTo |= 1n << BigInt(((r + 1) << 3) | (f + 1));
    }
    i64[(M.B_PAWN_ATK_TO >>> 3) + sq] = bpTo;

    const center = 7 - Math.abs(2 * f - 7) - Math.abs(2 * r - 7);
    const cScore = 6 - (Math.abs(2 * f - 7) + Math.abs(2 * r - 7)) * 0.5;
    const fCenter = 7 - Math.abs(2 * f - 7);

    let pMg = r * 6 + fCenter * 3;
    if (r >= 3 && f >= 2 && f <= 5) pMg += 14;
    if (r === 2 && (f === 3 || f === 4)) pMg += 10;
    if (r === 1 && (f === 3 || f === 4)) pMg -= 14;
    if (r >= 3 && (f === 0 || f === 7)) pMg -= 8;
    i32[mgBase + 1 * 64 + sq] = pMg;
    i32[egBase + 1 * 64 + sq] = r * r * 5 + fCenter;

    let nMg = Math.round(center * 4);
    if (r === 0) nMg -= 16;
    if (f === 0 || f === 7) nMg -= 16;
    if (r === 1 && (f === 3 || f === 4)) nMg -= 12;
    if (r >= 2 && r <= 5 && f >= 2 && f <= 5) nMg += 12;
    if (r === 4 && (f === 2 || f === 3 || f === 4 || f === 5)) nMg += 6;
    i32[mgBase + 2 * 64 + sq] = nMg;
    i32[egBase + 2 * 64 + sq] = Math.round(cScore * 6) - (f === 0 || f === 7 ? 10 : 0);

    let bMg = Math.round(center * 4) + r * 2;
    if (r === 0) bMg -= 16;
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
    i32[egBase + 6 * 64 + sq] = Math.round(cScore * 10);
  }

  for (let s1 = 0; s1 < 64; s1 += 1) {
    const f1 = s1 & 7;
    const r1 = s1 >> 3;
    let diagMask = 0n;
    let orthMask = 0n;
    for (let d = 0; d < 8; d += 1) {
      const df = ALL_DF[d];
      const dr = ALL_DR[d];
      let f = f1 + df;
      let r = r1 + dr;
      let ray = 0n;
      while (f >= 0 && f < 8 && r >= 0 && r < 8) {
        ray |= 1n << BigInt((r << 3) | f);
        f += df;
        r += dr;
      }
      i64[(M.RAY_BB >>> 3) + d * 64 + s1] = ray;
      if (d < 4) diagMask |= ray;
      else orthMask |= ray;
    }
    i64[(M.DIAG_MASK >>> 3) + s1] = diagMask;
    i64[(M.ORTH_MASK >>> 3) + s1] = orthMask;
    i64[(M.QUEEN_MASK >>> 3) + s1] = diagMask | orthMask;

    for (let s2 = 0; s2 < 64; s2 += 1) {
      if (s1 === s2) continue;
      const f2 = s2 & 7;
      const r2 = s2 >> 3;
      const df = f2 - f1;
      const dr = r2 - r1;
      const stepF = df === 0 ? 0 : df > 0 ? 1 : -1;
      const stepR = dr === 0 ? 0 : dr > 0 ? 1 : -1;
      const idx = (s1 << 6) | s2;
      if (df === 0 || dr === 0 || Math.abs(df) === Math.abs(dr)) {
        u8[M.LINE_TYPE + idx] = (df === 0 || dr === 0) ? 2 : 1;
        let f = f1 + stepF;
        let r = r1 + stepR;
        let btw = 0n;
        while (f !== f2 || r !== r2) {
          btw |= 1n << BigInt((r << 3) | f);
          f += stepF;
          r += stepR;
        }
        i64[(M.BETWEEN_BB >>> 3) + idx] = btw;
      }
    }
  }

  for (let d = 1; d < 32; d += 1) {
    for (let m = 1; m < 64; m += 1) {
      u8[M.LMR_TABLE + ((d << 6) | m)] = (0.85 + (Math.log(d) * Math.log(m)) / 1.95) | 0;
    }
  }
}

function verifyDifferential(bytes) {
  const mod = new WebAssembly.Module(bytes);
  const inst = new WebAssembly.Instance(mod, {});
  const w = inst.exports;
  initStaticTablesInWasmMemory(w.memory.buffer);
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
  for (const rel of [
    'StonefishChess.js',
    'ARMX/ARMX-preview.js',
    'ARMX/ARMX.js',
    'ARMX/ARMX_1_1.js',
    'models/v6.js',
    'models/v6_1.js'
  ]) {
    let code = fs.readFileSync(path.join(root, rel), 'utf8');
    if (rel === 'StonefishChess.js') code += '\nglobalThis.Chess = Chess;\n';
    vm.runInContext(code, ctx, { filename: rel });
  }

  const loadWasmPos = (game, forceCache = 0) => {
    memI8.set(game.boardState, M.board);
    const pBase = M.params >>> 2;
    memI32[pBase + 0] = game.side;
    memI32[pBase + 1] = game.castling;
    memI32[pBase + 2] = game.ep;
    memI32[pBase + 3] = game.halfmove;
    memI32[pBase + 4] = game.kingSq[1];
    memI32[pBase + 5] = game.kingSq[-1];
    return w.preparePosition(0, forceCache);
  };

  // Seeded PRNG for deterministic position sampling
  let s = 1234567;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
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
    '8/8/8/8/3k4/8/3R4/3K4 w - - 0 1',
    '8/8/8/8/4k3/8/3BN3/4K3 w - - 0 1',
    'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
    'r2qk2r/pp1n1ppp/2pbpn2/3p4/2PP4/2N1PN2/PP3PPP/R1BQKB1R w KQkq - 0 7',
    '4k3/8/8/3Pp3/8/8/8/4K3 w - e6 0 1',
    'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2',
    '4k3/P7/8/8/8/8/7p/4K3 w - - 0 1'
  ];

  const baseCount = testFens.length;
  // Add 500 positions via random playouts
  for (let g = 0; g < 25; g += 1) {
    const startFen = testFens[g % baseCount];
    const game = new ctx.Chess(startFen);
    testFens.push(game.fen());
    for (let ply = 0; ply < 22; ply += 1) {
      const ms = game.fastMoves();
      if (!ms.length) break;
      const m = ms[Math.floor(rnd() * ms.length)];
      game._applyRaw(m, false);
      testFens.push(game.fen());
    }
  }

  let evalChecked = 0;
  let rootMovesChecked = 0;
  for (const fen of testFens) {
    const game = new ctx.Chess(fen);
    w.clearEvalCache();
    ctx.stonefishV61ClearEvalCache();
    loadWasmPos(game, 0);
    const we = w.evaluate();
    const je6 = ctx.stonefishV6EvaluateRaw(game);
    const je61 = ctx.stonefishV61EvaluateRaw(game);
    if (we !== je6 || we !== je61) {
      throw new Error(`Eval mismatch on FEN ${fen}: wasm=${we}, v6=${je6}, v61=${je61}`);
    }
    evalChecked += 1;

    const rLen = w.prepareSearch();
    const jsMoves = game.fastMoves();
    if (rLen !== jsMoves.length) {
      throw new Error(`Legal move count mismatch on FEN ${fen}: wasm=${rLen}, js=${jsMoves.length}`);
    }
    if (typeof w.givesCheckAfterMake === 'function' && typeof w.isSquareAttacked === 'function') {
      const rmBase = M.rootMoveBuf >>> 2;
      const rootInChk = w.isSquareAttacked(game.kingSq[game.side], -game.side);
      for (let mi = 0; mi < rLen; mi += 1) {
        const m = memI32[rmBase + mi];
        w.makeMove(m, 0, rootInChk);
        const fastChk = w.givesCheckAfterMake(m);
        const oppSide = -game.side;
        const oppKing = memI32[(M.params >>> 2) + 4]; // fallback below uses js game check
        game._applyRaw({
          from: m & 63,
          to: (m >>> 6) & 63,
          piece: (m >>> 12) & 7,
          captured: (m >>> 15) & 7,
          promotion: (m >>> 18) & 7,
          flags: (m >>> 21) & 15
        }, false);
        const exactChk = w.isSquareAttacked(game.kingSq[game.side], -game.side);
        if (fastChk !== exactChk) {
          throw new Error(`givesCheckAfterMake mismatch on FEN ${fen} move=0x${m.toString(16)}: fast=${fastChk}, exact=${exactChk}`);
        }
        game._undoRaw();
        w.unmakeMove(m, 0);
      }
    }
    rootMovesChecked += 1;
  }

  // Perft depth 2 differential verification on diverse test FENs (incl. promotions, EP, castling)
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
  if (typeof w.perft === 'function') {
    for (let i = 0; i < baseCount; i += 1) {
      const fen = testFens[i];
      const game = new ctx.Chess(fen);
      loadWasmPos(game, 0);
      const wp2 = Number(w.perft(2));
      const jp2 = jsPerft(game, 2);
      if (wp2 !== jp2) {
        throw new Error(`Perft(2) mismatch on FEN ${fen}: wasm=${wp2}, js=${jp2}`);
      }
    }
  }

  // Test Search smoke on opening + tactical positions
  w.clearSearchTables();
  w.clearEvalCache();
  const openGame = new ctx.Chess();
  loadWasmPos(openGame, 1);
  const rLen = w.prepareSearch();
  w.orderRootMoves(24);
  const t0 = performance.now();
  for (let d = 1; d <= 7; d += 1) {
    w.searchDepth(d, -32000, 32000, 2000000);
  }
  const t1 = performance.now();
  const outBase = M.out >>> 2;
  const bestM = memI32[outBase + 0];
  const bestSc = memI32[outBase + 1];
  const nodes = w.getNodeCount();

  console.log(`Validated ${evalChecked} evals & ${rootMovesChecked} movegen positions (0 mismatches).`);
  console.log(`WASM size: ${bytes.length} bytes (${(bytes.length / 1024).toFixed(1)} KB), b64=${Buffer.from(bytes).toString('base64').length} chars`);
  console.log(`Opening depth 7 smoke: ${(t1 - t0).toFixed(2)} ms, nodes=${nodes}, bestMove=0x${bestM.toString(16)}, score=${bestSc}, rootLen=${rLen}`);
}

if (require.main === module) {
  const bytes = buildV61WasmBytes();
  const b64 = Buffer.from(bytes).toString('base64');
  if (process.argv.includes('--write-bin')) {
    const outPath = path.join(__dirname, 'v6_1_wasm.base64.txt');
    fs.writeFileSync(outPath, b64);
    console.log(`Wrote base64 WASM to ${outPath}`);
  }
  if (process.argv.includes('--inject-model')) {
    const modelPath = path.resolve(__dirname, '..', 'models', 'v6_1.js');
    const src = fs.readFileSync(modelPath, 'utf8');
    const updated = src.replace(
      /(\/\* __WASM_B64_START__ \*\/\s*')[^']*('\s*\/\* __WASM_B64_END__ \*\/)/,
      (_, p1, p2) => `${p1}${b64}${p2}`
    );
    if (updated === src && !src.includes(b64)) {
      throw new Error('Could not find __WASM_B64_START__/__WASM_B64_END__ markers in models/v6_1.js');
    }
    fs.writeFileSync(modelPath, updated);
    console.log(`Injected ${b64.length}-char WASM binary into ${modelPath}`);
  }
  verifyDifferential(bytes);
}

module.exports = { buildV61WasmBytes, initStaticTablesInWasmMemory };
