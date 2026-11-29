const fs = require('node:fs');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const files = [
  'StonefishChess.js','models/v1.js','models/v2.js','models/v3.js','models/v4.js',
  'models/v4_5.js','models/v5.js','models/v5_pro.js','models/v5_5.js',
  'models/v6.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js'
];
vm.runInThisContext(files.map(file => fs.readFileSync(file, 'utf8')).join('\n\n'));

let code = fs.readFileSync('models/v6_1.js', 'utf8');

// 1. TT size: 1 << 19 (524,288 entries)
code = code.replace('const TT_SIZE = 1 << 16;', 'const TT_SIZE = 1 << 19;');

// 2. Precomputed BETWEEN tables for fast pin detection
const tableDecl = `
  const BETWEEN_LO = new Int32Array(4096);
  const BETWEEN_HI = new Int32Array(4096);
  const LINE_TYPE = new Int8Array(4096);
`;
code = code.replace('const PASSED_W_LO = new Int32Array(64);', tableDecl + 'const PASSED_W_LO = new Int32Array(64);');

const tablePop = `
    for (let s1 = 0; s1 < 64; s1 += 1) {
      const f1 = s1 & 7, r1 = s1 >> 3;
      for (let s2 = 0; s2 < 64; s2 += 1) {
        if (s1 === s2) continue;
        const f2 = s2 & 7, r2 = s2 >> 3;
        const df = f2 - f1, dr = r2 - r1;
        const stepF = df === 0 ? 0 : df > 0 ? 1 : -1;
        const stepR = dr === 0 ? 0 : dr > 0 ? 1 : -1;
        const idx = (s1 << 6) | s2;
        if (df === 0 || dr === 0) {
          LINE_TYPE[idx] = 2;
          let f = f1 + stepF, r = r1 + stepR;
          let lo = 0, hi = 0;
          while (f !== f2 || r !== r2) {
            const sq = (r << 3) | f;
            if (sq < 32) lo |= (1 << sq); else hi |= (1 << (sq - 32));
            f += stepF; r += stepR;
          }
          BETWEEN_LO[idx] = lo; BETWEEN_HI[idx] = hi;
        } else if (Math.abs(df) === Math.abs(dr)) {
          LINE_TYPE[idx] = 1;
          let f = f1 + stepF, r = r1 + stepR;
          let lo = 0, hi = 0;
          while (f !== f2 || r !== r2) {
            const sq = (r << 3) | f;
            if (sq < 32) lo |= (1 << sq); else hi |= (1 << (sq - 32));
            f += stepF; r += stepR;
          }
          BETWEEN_LO[idx] = lo; BETWEEN_HI[idx] = hi;
        }
      }
    }
`;
code = code.replace('for (let d = 1; d < 32; d += 1) {', tablePop + 'for (let d = 1; d < 32; d += 1) {');

// 3. Fast Bitwise Pin Detection
const oldPinSection = code.substring(
  code.indexOf('evalPinned.fill(0);\n    const wkf0 = wk & 7;'),
  code.indexOf('// 5. Piece Mobility, Outposts, Rook Files & Trapped Bishop Detection')
);

const newPinSection = `evalPinned.fill(0);
    const wkf0 = wk;
    const bkf0 = bk;
    const wqf0 = wQueenSq;
    const bqf0 = bQueenSq;
    const allOccLo = wOccLo | bOccLo;
    const allOccHi = wOccHi | bOccHi;

    for (let i = 0; i < bmc; i += 1) {
      const pt = evalBPieceTypes[i];
      if (pt < 3) continue;
      const psq = evalBPieceSqs[i];

      const kIdx = (psq << 6) | wkf0;
      const kLt = LINE_TYPE[kIdx];
      if ((pt === 5 && kLt) || (pt === 3 && kLt === 1) || (pt === 4 && kLt === 2)) {
        const bLo = allOccLo & BETWEEN_LO[kIdx];
        const bHi = allOccHi & BETWEEN_HI[kIdx];
        let blockerSq = -1;
        if (bLo && !bHi && !(bLo & (bLo - 1))) {
          blockerSq = 31 - Math.clz32(bLo);
        } else if (!bLo && bHi && !(bHi & (bHi - 1))) {
          blockerSq = 63 - Math.clz32(bHi);
        }
        if (blockerSq >= 0 && board[blockerSq] > 0) {
          evalPinned[blockerSq] = 1;
          const bpt = board[blockerSq];
          const absPen = bpt === 1 ? 14 : bpt === 2 ? 32 : bpt === 3 ? 30 : bpt === 4 ? 48 : 24;
          mg -= absPen;
          eg -= absPen;
          const pawnHit = blockerSq < 32
            ? (bPawnAttacksLo & (1 << blockerSq)) !== 0
            : (bPawnAttacksHi & (1 << (blockerSq - 32))) !== 0;
          if (pawnHit && bpt > 1) { mg -= 42; eg -= 38; }
        }
      }

      if (wqf0 >= 0) {
        const qIdx = (psq << 6) | wqf0;
        const qLt = LINE_TYPE[qIdx];
        if ((pt === 5 && qLt) || (pt === 3 && qLt === 1) || (pt === 4 && qLt === 2)) {
          const bLo = allOccLo & BETWEEN_LO[qIdx];
          const bHi = allOccHi & BETWEEN_HI[qIdx];
          let blockerSq = -1;
          if (bLo && !bHi && !(bLo & (bLo - 1))) {
            blockerSq = 31 - Math.clz32(bLo);
          } else if (!bLo && bHi && !(bHi & (bHi - 1))) {
            blockerSq = 63 - Math.clz32(bHi);
          }
          if (blockerSq >= 0 && board[blockerSq] > 0 && !evalPinned[blockerSq]) {
            evalPinned[blockerSq] = 2;
            mg -= 22;
            eg -= 18;
          }
        }
      }
    }

    for (let i = 0; i < wmc; i += 1) {
      const pt = evalWPieceTypes[i];
      if (pt < 3) continue;
      const psq = evalWPieceSqs[i];

      const kIdx = (psq << 6) | bkf0;
      const kLt = LINE_TYPE[kIdx];
      if ((pt === 5 && kLt) || (pt === 3 && kLt === 1) || (pt === 4 && kLt === 2)) {
        const bLo = allOccLo & BETWEEN_LO[kIdx];
        const bHi = allOccHi & BETWEEN_HI[kIdx];
        let blockerSq = -1;
        if (bLo && !bHi && !(bLo & (bLo - 1))) {
          blockerSq = 31 - Math.clz32(bLo);
        } else if (!bLo && bHi && !(bHi & (bHi - 1))) {
          blockerSq = 63 - Math.clz32(bHi);
        }
        if (blockerSq >= 0 && board[blockerSq] < 0) {
          evalPinned[blockerSq] = 1;
          const bpt = -board[blockerSq];
          const absPen = bpt === 1 ? 14 : bpt === 2 ? 32 : bpt === 3 ? 30 : bpt === 4 ? 48 : 24;
          mg += absPen;
          eg += absPen;
          const pawnHit = blockerSq < 32
            ? (wPawnAttacksLo & (1 << blockerSq)) !== 0
            : (wPawnAttacksHi & (1 << (blockerSq - 32))) !== 0;
          if (pawnHit && bpt > 1) { mg += 42; eg += 38; }
        }
      }

      if (bqf0 >= 0) {
        const qIdx = (psq << 6) | bqf0;
        const qLt = LINE_TYPE[qIdx];
        if ((pt === 5 && qLt) || (pt === 3 && qLt === 1) || (pt === 4 && qLt === 2)) {
          const bLo = allOccLo & BETWEEN_LO[qIdx];
          const bHi = allOccHi & BETWEEN_HI[qIdx];
          let blockerSq = -1;
          if (bLo && !bHi && !(bLo & (bLo - 1))) {
            blockerSq = 31 - Math.clz32(bLo);
          } else if (!bLo && bHi && !(bHi & (bHi - 1))) {
            blockerSq = 63 - Math.clz32(bHi);
          }
          if (blockerSq >= 0 && board[blockerSq] < 0 && !evalPinned[blockerSq]) {
            evalPinned[blockerSq] = 2;
            mg -= 22;
            eg -= 18;
          }
        }
      }
    }

    `;
code = code.replace(oldPinSection, newPinSection);

// 4. Eval cache: 1 << 19 with multiplicative hash & epoch counter
code = code.replace('const EVAL_CACHE_SIZE = 1 << 15;', 'const EVAL_CACHE_SIZE = 1 << 19;');
code = code.replace(
  'const cacheIndex = (hashHi ^ hashLo) & EVAL_CACHE_MASK;',
  'const cacheIndex = ((Math.imul(hashHi, 0x9E3779B1) ^ hashLo) >>> 0) & EVAL_CACHE_MASK;'
);
code = code.replace('evalCacheEnabled = rootPieceTotal >= 12 && rootPieceTotal <= 30;', 'evalCacheEnabled = true;');

const epochDecl = `
  const evalCacheEpoch = new Uint16Array(EVAL_CACHE_SIZE);
  let evalCacheEpochCount = 1;
`;
code = code.replace('const evalCacheValid = new Uint8Array(EVAL_CACHE_SIZE);', epochDecl);
code = code.replaceAll(
  'if (evalCacheValid[cacheIndex]',
  'if (evalCacheEpoch[cacheIndex] === evalCacheEpochCount'
);
code = code.replaceAll(
  'evalCacheValid[cacheIndex] = 1;',
  'evalCacheEpoch[cacheIndex] = evalCacheEpochCount;'
);
code = code.replace(
  'globalScope.stonefishV61ClearEvalCache = function() {\n    evalCacheValid.fill(0);\n    evalCacheHits = 0;\n    evalCacheMisses = 0;\n  };',
  'globalScope.stonefishV61ClearEvalCache = function() {\n    evalCacheEpochCount = (evalCacheEpochCount + 1) & 0xFFFF;\n    if (evalCacheEpochCount === 0) { evalCacheEpoch.fill(0); evalCacheEpochCount = 1; }\n    evalCacheHits = 0;\n    evalCacheMisses = 0;\n  };'
);

// 5. Fast SEE in scoreMoves
code = code.replace(
  'const see = seeCapture(m);\n        if (see >= 0) {\n          scoreBuf[base + i] = 50000000 + see * 16 + (promo ? MG_VAL[promo] * 4 : 0) + cap * 128 - piece;\n        } else if (inQ) {\n          scoreBuf[base + i] = -1000000 + see;\n        } else {\n          scoreBuf[base + i] = -50000 + see;\n        }',
  'if (cap >= piece || promo) {\n          scoreBuf[base + i] = 50000000 + (cap * 10 - piece) * 1000 + (promo ? MG_VAL[promo] * 4 : 0);\n        } else {\n          const see = seeCapture(m);\n          if (see >= 0) {\n            scoreBuf[base + i] = 45000000 + see * 16 + cap * 128 - piece;\n          } else if (inQ) {\n            scoreBuf[base + i] = -1000000 + see;\n          } else {\n            scoreBuf[base + i] = -50000 + see;\n          }\n        }'
);

// 6. RFP at depth <= 5
code = code.replace(
  'if (depth <= 4 && Math.abs(beta) < MATE_BOUND) {\n        const margin = (armx11Mode && !improving ? 68 : 82) * depth;',
  'if (depth <= 5 && Math.abs(beta) < MATE_BOUND) {\n        const margin = (armx11Mode && !improving ? 70 : 85) * depth;'
);

// 7. NMP
code = code.replace(
  'const R = (depth >= 6 ? 3 : 2) + (armx11Mode && staticEval - beta >= 240 ? 1 : 0);',
  'const R = 3 + (depth >= 6 ? 1 : 0) + (armx11Mode && staticEval - beta >= 200 ? 1 : 0);'
);

// 8. PVS direct re-search
code = code.replace(
  'score = -alphaBeta(depth - 1 - reduction, -alpha - 1, -alpha, ply + 1, true, m);\n        if (reduction > 0 && score > alpha && !abortSearch) {\n          score = -alphaBeta(depth - 1, -alpha - 1, -alpha, ply + 1, true, m);\n        }\n        if (score > alpha && score < beta && !abortSearch) {\n          score = -alphaBeta(depth - 1, -beta, -alpha, ply + 1, true, m);\n        }',
  'score = -alphaBeta(depth - 1 - reduction, -alpha - 1, -alpha, ply + 1, true, m);\n        if (score > alpha && score < beta && !abortSearch) {\n          score = -alphaBeta(depth - 1, -beta, -alpha, ply + 1, true, m);\n        }'
);

// 9. Root LMR
code = code.replace(
  'sc = -alphaBeta(depth - 1, -curAlpha - 1, -curAlpha, 1, true, m);\n            if (sc > curAlpha && sc < beta && !abortSearch) {\n              sc = -alphaBeta(depth - 1, -beta, -curAlpha, 1, true, m);\n            }',
  'const rRed = (depth >= 5 && i >= 5) ? 1 : 0;\n            sc = -alphaBeta(depth - 1 - rRed, -curAlpha - 1, -curAlpha, 1, true, m);\n            if (sc > curAlpha && !abortSearch) {\n              sc = -alphaBeta(depth - 1, -beta, -curAlpha, 1, true, m);\n            }'
);

vm.runInThisContext(code);

// Run benchmark logic exactly like benchmarks/v6_1_benchmark.cjs
const options = { maxDepth: 7, maxTimeMs: 20000, softNodes: 5000000, hardNodes: 8000000 };
function historicalMiddlegame() {
  const game = new Chess();
  for (let ply=0; ply<32; ply++) {
    const moves = game.fastMoves();
    const raw = moves[(ply * 29 + 5) % moves.length];
    game._applyRaw(raw, true);
  }
  return game;
}
const positions = [
  ['Opening', () => new Chess('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')],
  ['Middlegame', () => new Chess('r2q1rk1/pp2bppp/2n1pn2/2bp4/3P4/2NBPN2/PPP2PPP/R1BQ1RK1 w - - 0 9')],
  ['Tactical', () => new Chess('r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 2 8')],
  ['Endgame', () => new Chess('8/5pk1/6p1/3R4/8/4K3/5PP1/8 w - - 0 1')],
  ['Middlegame with 32-ply history', historicalMiddlegame]
];
function median(values) { const sorted=values.slice().sort((a,b)=>a-b); return sorted[Math.floor(sorted.length/2)]; }
function play(fn,key,makeGame,clearEvalCache=false) {
  const game=makeGame();
  if (clearEvalCache && key === 'SF61_LAST_SEARCH') stonefishV61ClearEvalCache();
  const start=performance.now(), move=fn(game,options), wallMs=performance.now()-start;
  const info=globalThis[key];
  return { move: move.from + move.to + (move.promotion||''), wallMs, ms:info.ms, nodes:info.nodes, depth:info.depth };
}

for(const [name,makeGame] of positions){
  for(let i=0;i<2;i++){
    play(getStonefishV6Move,'SF6_LAST_SEARCH',makeGame);
    play(getStonefishV61Move,'SF61_LAST_SEARCH',makeGame);
  }
  const a=[],b=[];
  for(let i=0;i<15;i++){
    if(i&1){
      b.push(play(getStonefishV61Move,'SF61_LAST_SEARCH',makeGame,true));
      a.push(play(getStonefishV6Move,'SF6_LAST_SEARCH',makeGame));
    } else {
      a.push(play(getStonefishV6Move,'SF6_LAST_SEARCH',makeGame));
      b.push(play(getStonefishV61Move,'SF61_LAST_SEARCH',makeGame,true));
    }
  }
  const v6Ms=median(a.map(x=>x.ms)),v61Ms=median(b.map(x=>x.ms));
  console.log(name, {
    depthV6: median(a.map(x=>x.depth)),
    depthV61: median(b.map(x=>x.depth)),
    v6Ms: Number(v6Ms.toFixed(2)),
    v61Ms: Number(v61Ms.toFixed(2)),
    speedRatio: Number((v6Ms/Math.max(.001,v61Ms)).toFixed(3)),
    v6Nodes: median(a.map(x=>x.nodes)),
    v61Nodes: median(b.map(x=>x.nodes)),
    sameMove: b.filter((x,i)=>x.move===a[i].move).length + '/' + b.length
  });
}
