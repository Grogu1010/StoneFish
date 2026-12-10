'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const os = require('node:os');
const { WasmModuleBuilder } = require('./wasm_dsl.cjs');
const { MEM_PAGES, M, addGlobals } = require('./wasm_v64_layout.cjs');
const { addMovegenFuncs } = require('./wasm_v64_movegen.cjs');
const { addEvalFuncs } = require('./wasm_v64_eval.cjs');
const { addSearchFuncs } = require('./wasm_v64_search.cjs');
const { initStaticTablesInWasmMemory } = require('./build_v6_1_wasm.cjs');

function buildV64WasmBytes(vectorPicker = true) {
  const b = new WasmModuleBuilder(MEM_PAGES);
  addGlobals(b);
  const variant = process.env.STONEFISH_V64_ABLATION || 'baseline';
  if (!['baseline', 'no-correction', 'no-singular', 'no-space', 'scalar-picker'].includes(variant)) {
    throw new Error('Unknown v6.4 ablation: ' + variant);
  }
  const experiments = { correction: variant !== 'no-correction', singular: variant !== 'no-singular', space: variant !== 'no-space' };
  console.log('v6.4 build variant: ' + variant);
  addMovegenFuncs(b);
  addEvalFuncs(b, experiments);
  addSearchFuncs(b, vectorPicker && variant !== 'scalar-picker', experiments);
  let bytes = b.build();
  if (process.env.WASM_OPT) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stonefish-v64-'));
    try {
      const input = path.join(tmp, 'in.wasm');
      const output = path.join(tmp, 'out.wasm');
      fs.writeFileSync(input, bytes);
      const level = process.env.STONEFISH_WASM_OPT_LEVEL || '-O2';
      if (!['-O2', '-O3', '-O4'].includes(level)) throw new Error('Invalid WASM optimization level: ' + level);
      execFileSync(process.env.WASM_OPT, ['--enable-simd', '--enable-bulk-memory', level, input, '-o', output]);
      bytes = fs.readFileSync(output);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  return bytes;
}

function initV64TablesInWasmMemory(memBuffer) {
  initStaticTablesInWasmMemory(memBuffer);
  const i32 = new Int32Array(memBuffer);
  for (let i = 0; i < 7 * 64; i++) {
    const mg = i32[(M.MG_PST >>> 2) + i], eg = i32[(M.EG_PST >>> 2) + i];
    i32[(0xF800 >>> 2) + i] = (mg & 65535) | (eg << 16);
  }
  const u8 = new Uint8Array(memBuffer);
  for (let d = 1; d < 32; d += 1) {
    for (let m = 1; m < 64; m += 1) {
      u8[M.LMR_TABLE + ((d << 6) | m)] = (0.85 + (Math.log(d) * Math.log(m)) / 1.92) | 0;
    }
  }
}

function verifyV64Wasm(bytes, comparisonBytes = null) {
  if (!WebAssembly.validate(bytes)) {
    throw new Error('WebAssembly.validate failed for Stonefish v6.4 WASM module');
  }
  const mod = new WebAssembly.Module(bytes);
  const inst = new WebAssembly.Instance(mod, {});
  const w = inst.exports;
  initV64TablesInWasmMemory(w.memory.buffer);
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

  const loadWasmPos = (game, forceCache = 0, target = w) => {
    const memI8 = new Int8Array(target.memory.buffer);
    const memI32 = new Int32Array(target.memory.buffer);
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
    memI32[pBase + 9] = 1;
    memI32[pBase + 10] = 1;
    memI32[pBase + 11] = 1;
    memI32[pBase + 12] = 2;
    memI32[pBase + 13] = 2;
    memI32[pBase + 14] = 5;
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
    'k7/8/8/8/8/5n2/3P4/4K3 w - - 0 1',
    '4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1',
    '4k3/8/8/8/4N3/8/8/4B1K1 w - - 0 1',
    '4k3/8/8/4R3/8/8/8/K7 b - - 0 1'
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
    if(w.debugInsufficientMaterial()!==Number(game._insufficientMaterial()))throw new Error('Dead material mismatch: '+fen);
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

  // Differential check detection over every legal move of fixture positions
  // and a deterministic sample of ordinary game positions.
  const reference = new WebAssembly.Instance(mod, {}).exports;
  initV64TablesInWasmMemory(reference.memory.buffer);
  const comparison = comparisonBytes
    ? new WebAssembly.Instance(new WebAssembly.Module(comparisonBytes),{}).exports : null;
  if(comparison) initV64TablesInWasmMemory(comparison.memory.buffer);
  let checkedMoves = 0;
  let checkedEvals = 0;
  const checkPositions = testFens.map(fen => new ctx.Chess(fen));
  for (let seed of [0x1234abcd,0x9e3779b9,0x4c957f2d,0xdeadbeef]) {
    const sample = new ctx.Chess();
    for (let ply = 0; ply < 100 && !sample.game_over(); ply += 1) {
      if (ply % 2 === 0 || sample.in_check()) checkPositions.push(new ctx.Chess(sample.fen()));
      const moves = sample.fastMoves();
      if (!moves.length) break;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      sample._applyRaw(moves[seed % moves.length], false);
    }
  }
  for (const game of checkPositions) {
    loadWasmPos(game, 1);
    const n = w.prepareSearch();
    const rootMoves = new Int32Array(w.memory.buffer, M.rootMoveBuf, n);
    const legal = game.fastMoves();
    const checked = Number(game.in_check());
    if(w.cachedCheckState(0)!==checked)throw new Error('Cached root check mismatch: '+game.fen());
    const rootState = Array.from({length:29},(_,i)=>w.debugState(i));
    const rootBoard = Array.from(new Int8Array(w.memory.buffer,M.board,80));
    if (n !== legal.length) throw new Error('Legal move count mismatch in check-detector probe: ' + game.fen());
    for (let i = 0; i < n; i += 1) {
      const m = rootMoves[i];
      const raw = legal.find(r => r.from === (m & 63) && r.to === ((m >>> 6) & 63) && (r.promotion || 0) === ((m >>> 18) & 7));
      if (!raw) throw new Error('Native root move missing from JS: ' + game.fen() + ' move=' + m);
      const quietPrediction=!(raw.captured||raw.promotion||((m>>>21)&14))
        ? w.quietGivesCheckBeforeMake(m) : null;
      if (!w.makeMove(m, 0, checked)) throw new Error('Native root move rejected on replay');
      game._applyRaw(raw, false);
      const expected = Number(game.in_check());
      if(quietPrediction!==null&&quietPrediction!==expected)throw new Error('Pre-move quiet check mismatch: '+game.fen()+' move='+m+' prediction='+quietPrediction+' expected='+expected);
      const actual = w.givesCheckAfterMake(m);
      // Alternate which exact detector populates the child slot first.
      // Check both paths and repeated reads before moving to the next sibling.
      const first = i % 2 ? w.cachedCheckState(1) : w.cacheCheckAfterMake(m,1);
      const second = i % 2 ? w.cacheCheckAfterMake(m,1) : w.cachedCheckState(1);
      if(first!==expected||second!==expected)throw new Error('Cached child check mismatch: '+game.fen());
      if (actual !== expected) throw new Error('Check detector mismatch: ' + game.fen() + ' native=' + actual + ' js=' + expected);
      // Compare incremental child evaluation with a full rebuild from the
      // same board, using an independent WASM instance and no stale cache.
      w.clearEvalCache();
      reference.clearEvalCache();
      loadWasmPos(game, 1, reference);
      const incremental = w.evaluate();
      const rebuilt = reference.evaluate();
      if(comparison){comparison.clearEvalCache();loadWasmPos(game,1,comparison);const control=comparison.evaluate();if(incremental!==control)throw new Error('Cross-kernel evaluation mismatch: '+game.fen()+' candidate='+incremental+' control='+control);}
      const stateNames = ['side','castling','ep','halfmove','wk','bk','incMg','incEg','incPhase','incWPhase','incBPhase','incWRawMat','incBRawMat','hash','pawnHash','wOcc','bOcc','wPawns','bPawns','wNonPawn','bNonPawn','wKnights','wBishops','wRooks','wQueens','bKnights','bBishops','bRooks','bQueens'];
      const differences = stateNames.flatMap((name,i) => {
        const a=w.debugState(i), b=reference.debugState(i);
        return a === b ? [] : [name + ':' + a + '/' + b];
      });
      const boardA = new Int8Array(w.memory.buffer,M.board,80);
      const boardB = new Int8Array(reference.memory.buffer,M.board,80);
      for(let j=0;j<80;j++) if(boardA[j]!==boardB[j]) differences.push('board/count['+j+']:'+boardA[j]+'/'+boardB[j]);
      if (differences.length || incremental !== rebuilt) throw new Error('Incremental state mismatch: ' + game.fen() + ' move=' + raw.from + '-' + raw.to + ' native=' + incremental + ' rebuilt=' + rebuilt + ' state=' + differences.join(','));
      checkedEvals += 1;
      game._undoRaw();
      w.unmakeMove(m, 0);
      if(w.cachedCheckState(0)!==checked)throw new Error('Cached parent check lost on unmake: '+game.fen());
      for(let i=0;i<rootState.length;i++) if(w.debugState(i)!==rootState[i]) throw new Error('Unmake state mismatch: '+game.fen()+' global='+i);
      const unmadeBoard = new Int8Array(w.memory.buffer,M.board,80);
      for(let i=0;i<rootBoard.length;i++) if(unmadeBoard[i]!==rootBoard[i]) throw new Error('Unmake board mismatch: '+game.fen()+' index='+i);
      checkedMoves += 1;
    }
  }
  console.log('Check detector parity: ' + checkedMoves + ' legal moves, zero mismatches.');
  console.log('Incremental eval parity: ' + checkedEvals + ' legal child positions, zero mismatches.');
  if(comparison)console.log('Cross-kernel evaluation parity: '+checkedEvals+' positions, zero mismatches.');

  // Exact repetition: one complete reversible cycle is not a draw; two
  // cycles from the same root are. The root occurrence is in game history.
  for(const target of [w,...(comparison?[comparison]:[])]){
    for(const fen of ['8/8/8/4k3/8/8/8/4K3 w - - 0 1',
      '8/8/8/4k3/8/8/2B5/4K3 w - - 0 1',
      '8/8/8/4k3/8/4b3/2B5/4K3 w - - 0 1',
      '8/8/8/4k3/8/5b2/2B5/4K3 w - - 0 1',
      '8/8/8/4k3/8/5n2/2N5/4K3 w - - 0 1']){
      const g=new ctx.Chess(fen);loadWasmPos(g,1,target);
      if(target.debugInsufficientMaterial()!==Number(g._insufficientMaterial()))throw new Error('Dead material fixture mismatch: '+fen);
    }
    const g=new ctx.Chess();
    loadWasmPos(g,1,target);
    new BigInt64Array(target.memory.buffer,M.rootHistHash,1)[0]=target.debugState(13);
    new Uint8Array(target.memory.buffer,M.rootHistCounts,1)[0]=1;
    target.preparePosition(1,1);
    const sequence=['g1f3','g8f6','f3g1','f6g8','g1f3','g8f6','f3g1','f6g8'];
    for(let ply=0;ply<sequence.length;ply++){
      const uci=sequence[ply];
      const legal=g.fastMoves().find(r=>g._alg(r.from)+g._alg(r.to)===uci);
      if(!legal)throw new Error('Repetition fixture illegal move');
      const n=target.prepareSearch();
      const m=Array.from(new Int32Array(target.memory.buffer,M.rootMoveBuf,n)).find(m=>(m&63)===legal.from&&((m>>>6)&63)===legal.to);
      new BigInt64Array(target.memory.buffer,M.repPathHash,72)[ply]=target.debugState(13);
      if(!m||!target.makeMove(m,ply,Number(g.in_check())))throw new Error('Repetition fixture native move rejected');
      g._applyRaw(legal,true);
      if(target.debugExactDraw(ply+1)!==Number(ply===7))throw new Error('Exact repetition mismatch at ply '+(ply+1));
    }
  }
  console.log('Exact repetition and dead-material fixtures passed.');
  // A singular verification that excludes the only legal move has an
  // empty alternative set. Even a very low beta must not permit a
  // static-evaluation fail-high from the unrestricted position.
  for(const target of [w,...(comparison?[comparison]:[])]){
    for(const fen of [
      '7k/8/5K2/8/8/8/8/7R b - - 0 1',
      '7k/8/5K2/6Q1/8/8/8/8 b - - 0 1'
    ]){
      const g=new ctx.Chess(fen);
      target.clearSearchTables();target.clearEvalCache();
      loadWasmPos(g,1,target);
      if(g.fastMoves().length!==1||target.prepareSearch()!==1)throw Error('Excluded-move fixture must contain exactly one legal move: '+fen);
      const m=new Int32Array(target.memory.buffer,M.rootMoveBuf,1)[0];
      const state=Array.from({length:29},(_,i)=>target.debugState(i));
      const score=target.debugExcludedSearch(m,4,-20000,-19999);
      if(score!==-32000)throw Error('Excluded-move verification returned unrestricted bound: '+fen+' score='+score);
      for(let i=0;i<state.length;i++)if(target.debugState(i)!==state[i])throw Error('Excluded-move search changed board state');
    }
  }
  console.log('Excluded-move verification fixtures passed.');
  // Verify terminal outcomes by generating legal moves, not consulting
  // pre-solved positions. Sparse pawn stalemates must be recognised at
  // quiescence horizons as well as at ordinary search nodes.
  for(const target of [w,...(comparison?[comparison]:[])]){
    for(const fen of [
      'k7/p1K5/P7/8/8/8/8/8 b - - 0 1',
      '8/8/8/8/8/p7/P1k5/K7 w - - 0 1',
      '7k/5K1p/7P/8/8/8/8/8 b - - 0 1'
    ]){
      const g=new ctx.Chess(fen);
      if(g.in_check()||g.fastMoves().length!==0)throw Error('Invalid pawn stalemate fixture: '+fen);
      target.clearSearchTables();target.clearEvalCache();loadWasmPos(g,1,target);
      target.prepareSearch();
      const state=Array.from({length:29},(_,i)=>target.debugState(i));
      if(target.debugQsearch()!==0)throw Error('Quiescence missed pawn stalemate: '+fen);
      for(let i=0;i<state.length;i++)if(target.debugState(i)!==state[i])throw Error('Stalemate check changed board state');
    }
    // The same king geometry with an unblocked pawn is NOT stalemate.
    for(const fen of ['k7/p1K5/8/8/8/8/8/8 b - - 0 1',
      '8/8/8/8/8/8/P1k5/K7 w - - 0 1']){
      const g=new ctx.Chess(fen);
      if(g.in_check()||!g.fastMoves().length)throw Error('Invalid movable pawn fixture: '+fen);
      target.clearSearchTables();target.clearEvalCache();loadWasmPos(g,1,target);
      target.prepareSearch();
      const score=target.debugQsearch();
      if(!Number.isFinite(score)||score===0)throw Error('Unexpected pawn stand-pat score: '+fen);
    }
  }
  console.log('Live sparse-pawn stalemate fixtures passed.');
  // Test the replacement policy on the current runtime position only.
  // Synthetic entries are never included in a production match.
  for(const target of [w,...(comparison?[comparison]:[])]){
    target.clearSearchTables();target.clearEvalCache();
    loadWasmPos(new ctx.Chess(),1,target);
    target.prepareSearch();
    target.debugStoreTT(14,56,1,32767);
    target.debugStoreTT(-2,19,1,23);
    const read=()=>[0,1,2,3].map(i=>target.debugReadTT(i)).join(',');
    if(read()!=='14,56,23,1')throw Error('Shallow exact TT entry evicted deeper search: '+read());
    target.debugStoreTT(12,200,2,25);
    if(read()!=='14,56,23,1')throw Error('Shallow lower bound evicted deeper exact TT result: '+read());
    target.debugStoreTT(15,60,1,32767);
    if(read()!=='15,60,23,1')throw Error('Deeper TT replacement or static eval preservation failed: '+read());
    target.clearSearchTables();
  }
  console.log('Runtime TT replacement fixtures passed.');
  // Identical nominal-depth TT entries are valid in quiet nodes, but
  // check nodes require the full extension horizon. Synthetic values
  // are injected only into disposable regression instances.
  for(const target of [w,...(comparison?[comparison]:[])]){
    for(const [fen,inCheck,depth,accept] of [
      ['7k/8/5K2/8/8/8/8/7R b - - 0 1',true,1,false],
      ['7k/8/5K2/8/8/8/8/7R b - - 0 1',true,2,true],
      ['7k/8/5K2/8/8/8/8/R7 b - - 0 1',false,1,true]
    ]){
      const g=new ctx.Chess(fen);
      if(g.in_check()!==inCheck||!g.fastMoves().length)throw Error('Invalid TT depth fixture: '+fen);
      target.clearSearchTables();target.clearEvalCache();loadWasmPos(g,1,target);
      target.prepareSearch();target.debugStoreTT(depth,12345,1,32767);
      const before=target.getNodeCount();
      const value=target.debugSearchWindow(1,-100,-99);
      if(accept ? value!==12345||target.getNodeCount()-before!==1 : value===12345||target.getNodeCount()-before<=1)
        throw Error('Effective check-extension TT depth mismatch: '+fen+' depth='+depth+' value='+value);
    }
    target.clearSearchTables();
  }
  console.log('Effective TT check-extension depth fixtures passed.');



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
    for (let i = 2; i < rLen; i++) {
      if (scores[i-1] < scores[i]) throw new Error('Root ordering regression at depth ' + d + ', index ' + i);
    }
  }
  const t1 = performance.now();
  const outBase = M.out >>> 2;
  const bestM = memI32[outBase + 0];
  const bestSc = memI32[outBase + 1];
  const nodes = w.getNodeCount();
  if(comparison){
    comparison.clearSearchTables();comparison.clearEvalCache();
    loadWasmPos(openGame,1,comparison);comparison.prepareSearch();comparison.orderRootMoves(24);
    for(let depth=1;depth<=10;depth++){
      if(comparison.searchDepth(depth,-32000,32000,4000000))throw new Error('Control search aborted');
    }
    const controlOut=new Int32Array(comparison.memory.buffer);
    if(controlOut[outBase]!==bestM||controlOut[outBase+1]!==bestSc||comparison.getNodeCount()!==nodes)
      throw new Error('Cross-kernel opening search changed move, score or node count: '+JSON.stringify({candidate:[bestM,bestSc,nodes],control:[controlOut[outBase],controlOut[outBase+1],comparison.getNodeCount()]}));
    console.log('Cross-kernel opening search parity: identical move, score and node count.');
  }

  // Exercise multiple real interruption/resumption boundaries. This is a
  // deterministic native correctness fixture, not a match time control.
  w.clearSearchTables();w.clearEvalCache();
  loadWasmPos(openGame,1);
  const resumeLen=w.prepareSearch();w.orderRootMoves(24);
  memI32[(M.params>>>2)+11]=0;
  const resumeRootState=Array.from({length:29},(_,i)=>w.debugState(i));
  const resumeRootBoard=Array.from(new Int8Array(w.memory.buffer,M.board,80));
  let resumeAborted=true, resumeCalls=0, resumedSiblings=0;
  let expectedResume=0;
  while(resumeAborted && resumeCalls<96){
    const before=w.getResumedRoots();
    resumeAborted=!!w.searchDepth(8,-32000,32000,
      Math.min(4000000,w.getNodeCount()+(resumeCalls<24?512:4096)),Number(resumeCalls>0));
    if(w.getResumedRoots()-before!==expectedResume)throw Error('Root checkpoint did not resume exact completed prefix');
    resumedSiblings+=expectedResume;
    expectedResume=resumeAborted?memI32[(M.out>>>2)+4]:0;
    for(let i=0;i<resumeRootState.length;i++)if(w.debugState(i)!==resumeRootState[i])throw Error('Root checkpoint corrupted board state '+i);
    for(let i=0;i<80;i++)if(new Int8Array(w.memory.buffer,M.board,80)[i]!==resumeRootBoard[i])throw Error('Root checkpoint corrupted board bytes '+i);
    resumeCalls++;
  }
  if(resumeAborted) {
    const before=w.getResumedRoots();
    if(w.searchDepth(8,-32000,32000,4000000,1))throw Error('Resumed root sweep failed to complete');
    if(w.getResumedRoots()-before!==expectedResume)throw Error('Final root checkpoint prefix mismatch');
    resumedSiblings+=expectedResume;
  }
  if(resumedSiblings===0||memI32[(M.out>>>2)+4]!==resumeLen||
      memI32[M.rootMoveBuf>>>2]!==memI32[M.out>>>2])
    throw Error('Root checkpoint did not complete all legal alternatives');
  console.log('Root checkpoint validation: '+resumeCalls+' calls, '+resumedSiblings+' completed sibling searches reused.');
  // A changed aspiration window must discard any saved checkpoint.
  loadWasmPos(openGame,1);w.prepareSearch();w.orderRootMoves(24);
  w.searchDepth(8,-32000,32000,512,0);
  const beforeChangedWindow=w.getResumedRoots();
  w.searchDepth(8,-80,80,4000000,1);
  if(w.getResumedRoots()!==beforeChangedWindow)throw Error('Root checkpoint reused across a different window');

  console.log(`Validated Stonefish v6.4 WASM (${testFens.length} perft2+perft3+eval positions, 0 mismatches).`);
  console.log(`WASM size: ${bytes.length} bytes (${(bytes.length / 1024).toFixed(1)} KB), b64=${Buffer.from(bytes).toString('base64').length} chars`);
  console.log(`Opening depth 10 smoke: ${(t1 - t0).toFixed(2)} ms, nodes=${nodes}, bestMove=0x${bestM.toString(16)}, score=${bestSc}, rootLen=${rLen}`);
}

if (require.main === module) {
  const bytes = buildV64WasmBytes(true);
  const b64 = Buffer.from(bytes).toString('base64');
  if (process.argv.includes('--inject-model')) {
    const modelPath = path.resolve(__dirname, '..', 'models', 'v6_4.js');
    const src = fs.readFileSync(modelPath, 'utf8');
    const marker = /(\/\* __WASM_B64_START__ \*\/\s*')[^']*('\s*\/\* __WASM_B64_END__ \*\/)/;
    if (!marker.test(src)) {
      throw new Error('Could not find __WASM_B64_START__/__WASM_B64_END__ markers in models/v6_4.js');
    }
    const updated = src.replace(marker, (_, p1, p2) => `${p1}${b64}${p2}`);
    fs.writeFileSync(modelPath, updated);
    console.log(`Injected ${b64.length}-char WASM binary into ${modelPath}`);
  }
  let controlBytes=null;
  if(process.argv.includes('--verify-kernel-parity')){
    const keys=['STONEFISH_V64_CHECK_CACHE','STONEFISH_V64_TYPED_PINS','STONEFISH_V64_FAST_DRAW'];
    const saved=keys.map(k=>process.env[k]);
    try {for(const k of keys)process.env[k]='0';controlBytes=buildV64WasmBytes(true);}
    finally{keys.forEach((k,i)=>{if(saved[i]===undefined)delete process.env[k];else process.env[k]=saved[i];});}
  }
  verifyV64Wasm(bytes,controlBytes);
}

module.exports = { buildV64WasmBytes, initV64TablesInWasmMemory };
