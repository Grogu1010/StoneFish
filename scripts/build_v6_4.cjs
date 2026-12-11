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
  if(process.env.STONEFISH_NEURAL_MODE==='probe')require('./wasm_v65_neural.cjs').addNeuralFuncs(b);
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
  if(process.env.STONEFISH_V65_RULE50==='1'){
    for(const [score,clock,expected] of [[240,0,240],[240,40,240],[240,41,236],[240,70,120],[240,99,4],[240,100,0],[-240,70,-120],[-240,99,-4],[29000,99,29000],[-29999,99,-29999]]){
      if(w.rule50Scale(score,clock)!==expected)throw Error('Rule50 scale mismatch '+JSON.stringify({score,clock,expected}));
    }
    console.log('Rule50 scaling checks passed (10 cases).');
  }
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
    if(w.evaluateClassicalRoot){w.evaluateClassicalRoot();if(w.evaluate()!==ev)throw Error('Classical root probe polluted neural cache');}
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

  // Direct cache tests deliberately inject entries; never run inside games.
  if(process.env.STONEFISH_V65_CACHE_TEST==='1'){
    if(process.env.STONEFISH_V65_EVAL_2WAY!=='1')throw Error('Cache tests require 2Way');
    const v=new DataView(w.memory.buffer);
    const equal=(actual,expected,label)=>{if(actual!==expected)throw Error(label+': '+String(actual)+' != '+String(expected));};
    const entry=(ptr,key,score,epoch)=>{v.setBigUint64(ptr,key,true);v.setInt32(ptr+8,score,true);v.setUint32(ptr+12,epoch,true);};
    let cases=0;
    for(const fen of testFens){
      w.clearEvalCache();loadWasmPos(new ctx.Chess(fen),1);
      const score=w.evaluate();
      const key=BigInt.asUintN(64,w.debugState(13));
      const index=Number((key^(key>>32n))&BigInt(M.EVAL_CACHE_MASK));
      const primary=M.evalCache+16*index,secondary=M.evalCache+16*(index^1);
      const real=v.getBigUint64(primary,true)===key?primary:secondary;
      equal(v.getBigUint64(real,true),key,'Initial entry key');
      const epoch=v.getUint32(real+12,true);
      if(!epoch)throw Error('Unexpected zero eval epoch');
      const stale=(epoch+65534)%65535+1; // overwritten below if equal
      const oldEpoch=stale===epoch?(epoch===1?2:1):stale;
      // Both slots carry matching low bucket bits but unequal full hashes.
      const fakeA=key^(1n<<50n),fakeB=key^(1n<<51n);
      entry(primary,fakeA,score+97,epoch);entry(secondary,key,score,epoch);
      let hits=w.getEvalHits(),misses=w.getEvalMisses();
      equal(w.evaluate(),score,'Secondary exact hit');equal(w.getEvalHits(),hits+1,'Secondary hit count');equal(w.getEvalMisses(),misses,'Secondary miss count');cases++;
      entry(primary,fakeA,score+97,epoch);entry(secondary,fakeB,score-97,oldEpoch);
      hits=w.getEvalHits();misses=w.getEvalMisses();
      equal(w.evaluate(),score,'Fill stale secondary');equal(w.getEvalHits(),hits,'Collision hit count');equal(w.getEvalMisses(),misses+1,'Collision miss count');
      equal(v.getBigUint64(primary,true),fakeA,'Preserve active primary');equal(v.getBigUint64(secondary,true),key,'Write secondary key');equal(v.getUint32(secondary+12,true),epoch,'Write secondary epoch');cases++;
      entry(primary,fakeA,score+97,epoch);entry(secondary,fakeB,score-97,epoch);
      misses=w.getEvalMisses();equal(w.evaluate(),score,'Reject two full collisions');equal(w.getEvalMisses(),misses+1,'Two collisions miss');equal(v.getBigUint64(primary,true),key,'Evict direct slot on full bucket');cases++;
      entry(primary,key,score+97,oldEpoch);entry(secondary,key,score-97,oldEpoch);
      misses=w.getEvalMisses();equal(w.evaluate(),score,'Reject stale matching keys');equal(w.getEvalMisses(),misses+1,'Stale key miss');cases++;
    }
    console.log('2Way cache collision/epoch checks passed: '+cases+' cases.');
    if(process.env.STONEFISH_V65_RULE50==='1'){
      if(!w.debugTTKey)throw Error('Missing TT key test export');
      const fenParts=testFens[2].split(' ');
      let rawHash,rawEval,normalKey;
      const lateKeys=new Set();
      for(const clock of [0,10,39,40,41,55,70,85,99]){
        fenParts[4]=String(clock);w.clearEvalCache();loadWasmPos(new ctx.Chess(fenParts.join(' ')),1);
        const hash=w.debugState(13),score=w.evaluate(),ttKey=w.debugTTKey();
        if(clock===0){rawHash=hash;rawEval=score;normalKey=ttKey;}
        equal(hash,rawHash,'Board hash unchanged');equal(score,rawEval,'Raw evaluation unchanged');
        if(clock<=40)equal(ttKey,normalKey,'Normal TT key');
        else{if(ttKey===normalKey||lateKeys.has(ttKey))throw Error('Missing distinct clock salt');lateKeys.add(ttKey);}
      }
      console.log('Rule50 raw-cache invariance and clock-key checks passed.');
    }
    w.clearEvalCache();
  }

  // Differential check detection over every legal move of fixture positions
  // and a deterministic sample of ordinary game positions.
  const reference = new WebAssembly.Instance(mod, {}).exports;
  initV64TablesInWasmMemory(reference.memory.buffer);
  const comparison = comparisonBytes
    ? new WebAssembly.Instance(new WebAssembly.Module(comparisonBytes),{}).exports : null;
  if(comparison) initV64TablesInWasmMemory(comparison.memory.buffer);
  if(process.env.STONEFISH_V65_PICKER_TEST==='1'){
    if(!comparison||!w.pickNextMove||!comparison.pickNextMove)throw Error('Missing picker test exports');
    const sizes=[1,2,3,4,7,8,15,16,17,18,19,20,23,31,32,33,63,64,65,127,128,129,255,256];
    let calls=0,seed=0x31415926;
    const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
    for(const size of sizes)for(let trial=0;trial<16;trial++){
      const base=(trial%2?63:0)*256;
      const original=Array.from({length:size},(_,i)=>trial===0?-7:trial===1?i:trial===2?-i:trial===3?((i%3===0)?2147483647:-2147483648):trial===4?-(i%3):trial===5?((i===size-1)?100:0):trial===6?((i===1||i===4)?100:-1):trial===7?(rng()|0):((rng()%17)-8));
      const expectedMoves=Array.from({length:size},(_,i)=>i+1),expectedScores=[...original];
      const buffers=[w,comparison].map(x=>({moves:new Int32Array(x.memory.buffer,M.moveBuf+base*4,size),scores:new Int32Array(x.memory.buffer,M.scoreBuf+base*4,size)}));
      for(const p of buffers){p.moves.set(expectedMoves);p.scores.set(expectedScores);}
      for(let start=0;start<size;start++){
        let best=start;for(let i=start+1;i<size;i++)if(expectedScores[i]>expectedScores[best])best=i;
        const expected=expectedMoves[best];
        [expectedMoves[start],expectedMoves[best]]=[expectedMoves[best],expectedMoves[start]];
        [expectedScores[start],expectedScores[best]]=[expectedScores[best],expectedScores[start]];
        for(const [idx,kernel] of [w,comparison].entries()){
          const selected=kernel.pickNextMove(base/256,start,size);
          const p=buffers[idx];
          if(selected!==expected||p.moves.some((m,i)=>m!==expectedMoves[i])||p.scores.some((score,i)=>score!==expectedScores[i]))
            throw Error('Picker differential mismatch: size='+size+' trial='+trial+' start='+start+' kernel='+idx);
        }
        calls++;
      }
    }
    console.log('Picker differential parity: '+calls+' selections, exact move/score swaps including ties and signed extremes.');
  }

  const neuralProbe=process.env.STONEFISH_NEURAL_MODE==='probe';
  const neural=neuralProbe?require('./wasm_v65_neural.cjs'):null;
  const nq=neural?neural.weights():null, H=neural?neural.H:32, B=768*H,O=B+H,E=O+H,T=E+H;
  let neuralChecks=0;
  function checkNeural(game,kernel){
    if(!neuralProbe)return;
    const aw=Int32Array.from(nq.slice(B,O)),ab=Int32Array.from(aw);
    let mat=0,phase=0;
    for(let sq=0;sq<64;sq++){
      const p=game.boardState[sq];if(!p)continue;const kind=Math.abs(p)-1;
      const w=((p>0?0:6)+kind)*64+sq,b=((p>0?6:0)+kind)*64+(sq^56);
      for(let i=0;i<H;i++){aw[i]+=nq[w*H+i];ab[i]+=nq[b*H+i];}
      mat+=Math.sign(p)*[100,320,330,500,900,0][kind];phase+=[0,1,1,2,4,0][kind];
    }
    const actualNeural=kernel.neuralEvaluate();
    const Acc=process.env.STONEFISH_NEURAL_PACKED16==='1'?Int16Array:Int32Array;
    const wa=new Acc(kernel.memory.buffer,M.neuralWhite,H),ba=new Acc(kernel.memory.buffer,M.neuralBlack,H);
    for(let i=0;i<H;i++)if(wa[i]!==aw[i]||ba[i]!==ab[i])throw Error('Neural accumulator mismatch '+game.fen()+' lane='+i);
    let mg=0,eg=0;phase=Math.min(24,phase);
    for(let i=0;i<H;i++){const d=Math.max(0,Math.min(512,aw[i]))-Math.max(0,Math.min(512,ab[i]));mg+=d*nq[O+i];eg+=d*nq[E+i];}
    const linear=game.side*Math.trunc(Math.trunc((phase*mg+(24-phase)*eg)/24)*100/65536)+Math.trunc(nq[T]*100/256);
    const residual=process.env.STONEFISH_NEURAL_RESIDUAL==='1';
    const expected=residual?Math.sign(linear)*Math.round(150*Math.tanh(Math.min(1200,Math.abs(linear))/150)):game.side*mat+linear;
    if(residual){const real=150*Math.tanh((game.side*(phase*mg+(24-phase)*eg)/24/65536+nq[T]/256)/1.5);if(Math.abs(actualNeural-real)>2.1)throw Error('Residual quantized inference approximation exceeded 2.1cp');}
    if(actualNeural!==expected)throw Error('Neural output mismatch '+game.fen()+' '+actualNeural+' != '+expected);
    neuralChecks++;
  }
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
    checkNeural(game,w);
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
      if (!w.makeMove(m, 0, checked)) throw new Error('Native root move rejected on replay');
      game._applyRaw(raw, false);
      checkNeural(game,w);
      const expected = Number(game.in_check());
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
      checkNeural(game,w);
      if(w.cachedCheckState(0)!==checked)throw new Error('Cached parent check lost on unmake: '+game.fen());
      for(let i=0;i<rootState.length;i++) if(w.debugState(i)!==rootState[i]) throw new Error('Unmake state mismatch: '+game.fen()+' global='+i);
      const unmadeBoard = new Int8Array(w.memory.buffer,M.board,80);
      for(let i=0;i<rootBoard.length;i++) if(unmadeBoard[i]!==rootBoard[i]) throw new Error('Unmake board mismatch: '+game.fen()+' index='+i);
      checkedMoves += 1;
    }
  }
  if(neuralProbe)console.log('Native neural accumulator and output parity: '+neuralChecks+' independent board comparisons.');
  console.log('Check detector parity: ' + checkedMoves + ' legal moves, zero mismatches.');
  console.log('Incremental eval parity: ' + checkedEvals + ' legal child positions, zero mismatches.');
  if(comparison)console.log('Cross-kernel evaluation parity: '+checkedEvals+' positions, zero mismatches.');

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
    const keys=['STONEFISH_V64_CHECK_CACHE','STONEFISH_V64_TYPED_PINS'];
    const saved=keys.map(k=>process.env[k]);
    try {for(const k of keys)process.env[k]='0';controlBytes=buildV64WasmBytes(true);}
    finally{keys.forEach((k,i)=>{if(saved[i]===undefined)delete process.env[k];else process.env[k]=saved[i];});}
  }
  if(process.argv.includes('--verify-picker-parity')){
    const key='STONEFISH_V65_PICK_ONEPASS',saved=process.env[key];
    try {process.env[key]='0';controlBytes=buildV64WasmBytes(true);}
    finally {if(saved===undefined)delete process.env[key];else process.env[key]=saved;}
  }
  verifyV64Wasm(bytes,controlBytes);
}

module.exports = { buildV64WasmBytes, initV64TablesInWasmMemory };
