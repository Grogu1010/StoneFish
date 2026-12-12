'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const vm = require('node:vm');
const os = require('node:os');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { games: developmentGames } = require('./v6_2_zero_100.cjs');
const { games: holdoutGames, bookHash: holdoutBookHash } = require('./v6_5_holdout.cjs');

const root = path.resolve(__dirname, '..');
const frozenControls = Object.freeze({
  CaptureHint: '552593975ee5b8dcce0689223f9643e80e7f7f2a23f7cbd3c59eaa2f26e632ac',
  QDeltaNear: 'de4039f3ee9200cab6c7e1f2739ac949e911bdf806b5fe227c83c106b4e96d3f',
  CloseProof: '9c67f1c1439fc077a2325a834e0363e0f4a8d786c8b215aefbfb6150fc6e8fa4',
  StaticContext: 'd441059836c6671f49fbe4b95ca037e009318ad46f244af1491ba8593dd4d60c',
  PawnGeometry: '816377aecac4b88f71a5bd57a87ae80810602778630016a5a1b518af8d01b30e',
  ExposedDefensive: '24a851fea0a314f42500a34e50c63fa8abe0067cb04ff4bcf158da65cedac039',
  ExposedLead: 'e99d9d46e296e6c703927878df6d6ff22b93ecf1a1695676368f46ceb7685584'
});
const commonFiles = [
  'StonefishChess.js',
  'ARMX/ARMX-preview.js',
  'ARMX/ARMX.js',
  'ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js',
  'ARMX/ARMX_1_5_Ultra.js',
  'models/v6_2.js',
  'models/v6_2_zero.js',
  'models/v6_4.js',
  'models/v6_5.js'
];

function readBundle(candidateFile = path.join(root,'models/v6_5.js')) {
  return commonFiles.map(file => fs.readFileSync(file==='models/v6_5.js'?candidateFile:path.join(root,file), 'utf8')).join('\n\n');
}

function loadContext(source) {
  const context = vm.createContext({ performance, console });
  vm.runInContext(source, context, { filename: 'stonefish-v65-benchmark.js' });
  return context;
}

function opening(context, line) {
  const game = vm.runInContext('new Chess()', context);
  for (const move of line.split(' ')) {
    assert.ok(game.move({ from: move.slice(0, 2), to: move.slice(2) }));
  }
  game.armxObservationStartPly = game.historyStack.length;
  return game;
}

function measure(game, getMove, stats) {
  const fen = game.fen();
  const start = performance.now();
  const move = getMove(game);
  const elapsed = performance.now() - start;
  assert.equal(game.fen(), fen, 'search mutated the position');
  assert.ok(move && game.fastMoves().some(raw =>
    game._alg(raw.from) === move.from
    && game._alg(raw.to) === move.to
    && (raw.promotion ? game._typeChar(raw.promotion) : undefined) === move.promotion
  ), `Illegal move returned: ${JSON.stringify(move)}`);
  const s = stats() || {};
  return { move, ms: elapsed, depth: s.depth || 0, fullRootDepth: s.fullRootDepth ?? s.depth ?? 0, nodes: s.nodes || 0, evalHits: s.evalCacheHits || 0, evalMisses: s.evalCacheMisses || 0, ttEvalHits:s.ttEvalHits || 0, stats:s };
}

function playMatch({ id, opening: line, zeroSide: v65Side, mode, timeMs, depth, handicap, nodes }, source, controlSource = null, controlName = 'CloseProof') {
  const v64Ctx = loadContext(controlSource || source);
  const v65Ctx = loadContext(source);
  const game = opening(v64Ctx, line);

  assert.equal(mode,'default','Only natural default matches are permitted');
  // Deliberately use each engine's actual production entrypoint with no
  // injected timing, depth, node, clock, reset or warm-up overrides.
  // Each engine chooses its own search effort; measure real elapsed time.
  let v65Ms = 0, v64Ms = 0, v65Nodes = 0, v64Nodes = 0, v65Depth = 0, v64Depth = 0, v65Moves = 0, v64Moves = 0;
  let plies = 0;
  const decisions={convergence:0,warmStarts:0,proofAttempts:0,proofConfirmed:0,boundedRegretExits:0,proofNodes:0,learnedAttempts:0,learnedConfirmed:0,switchAttempts:0,switchConfirmed:0,challengerAttempts:0,challengerConfirmed:0,leaderProbes:0,rivalProbes:0,recovered:0,fullRootDepth:0,verifiedRootDepth:0,ordinaryMoves:0,sharpMoves:0,checkedMoves:0};
  const times={v65:[],v64:[]};
  const trace=[];
  let v65EvalHits=0,v65EvalMisses=0,v64EvalHits=0,v64EvalMisses=0,v65TTEvalHits=0;

  while (!game.game_over()) {
    const isV65 = game.side === v65Side;
    const res = isV65
      ? measure(game, g => v65Ctx.getStonefishV65Move(g), () => v65Ctx.SF65_LAST_SEARCH)
      : controlSource ? measure(game, g => v64Ctx.getStonefishV65Move(g), () => v64Ctx.SF65_LAST_SEARCH) : measure(game, g => v64Ctx.getStonefishV64Move(g), () => v64Ctx.SF64_LAST_SEARCH);

    if (isV65) {
      times.v65.push(res.ms);
      const s=res.stats;
      if(res.nodes>1){decisions.ordinaryMoves++;decisions.sharpMoves+=Number(!!s.sharpContext);decisions.checkedMoves+=Number(!!s.rootInCheck);decisions.convergence+=Number(!!s.convergenceExit);decisions.warmStarts+=Number(s.startingDepth>1);decisions.proofAttempts+=s.allRivalAttempts||0;decisions.proofConfirmed+=s.allRivalConfirmed||0;decisions.boundedRegretExits+=s.boundedRegretExits||0;decisions.proofNodes+=s.allRivalNodes||0;decisions.learnedAttempts+=s.learnedProofAttempts||0;decisions.learnedConfirmed+=s.learnedProofConfirmed||0;decisions.switchAttempts+=s.switchProofAttempts||0;decisions.switchConfirmed+=s.switchProofConfirmed||0;decisions.challengerAttempts+=s.challengerAttempts||0;decisions.challengerConfirmed+=s.challengerConfirmed||0;decisions.leaderProbes+=s.leaderProbes||0;decisions.rivalProbes+=s.rivalProbes||0;decisions.recovered+=Number(s.recoveredDepth>0);decisions.fullRootDepth+=res.fullRootDepth;decisions.verifiedRootDepth+=s.verifiedRootDepth||0;}
      v65Ms += res.ms; v65Nodes += res.nodes; v65Depth += res.depth; v65Moves += 1; v65EvalHits+=res.evalHits; v65EvalMisses+=res.evalMisses; v65TTEvalHits+=res.ttEvalHits;
    } else {
      times.v64.push(res.ms);
      v64Ms += res.ms; v64Nodes += res.nodes; v64Depth += res.depth; v64Moves += 1; v64EvalHits+=res.evalHits; v64EvalMisses+=res.evalMisses;
    }
    trace.push({move:res.move.from+res.move.to+(res.move.promotion||''),side:isV65?'v65':'v64',score:Number.isFinite(res.stats.score)?res.stats.score:null,scoreKind:res.depth===1&&res.fullRootDepth===1&&res.nodes===1?'forced-static':'search',forcedMove:res.depth===1&&res.fullRootDepth===1&&res.nodes===1,ms:Math.round(res.ms*100)/100,depth:res.depth,fullRootDepth:res.fullRootDepth,nodes:res.nodes,convergence:!!res.stats.convergenceExit,sharp:!!res.stats.sharpContext,proofAttempts:res.stats.allRivalAttempts||0,proofConfirmed:res.stats.allRivalConfirmed||0,proofDepth:res.stats.verifiedRootDepth||0,proofNodes:res.stats.allRivalNodes||0,tightCloseAttempts:res.stats.tightCloseAttempts||0,learnedAttempts:res.stats.learnedProofAttempts||0,learnedConfirmed:res.stats.learnedProofConfirmed||0,switchAttempts:res.stats.switchProofAttempts||0,switchConfirmed:res.stats.switchProofConfirmed||0,challengerAttempts:res.stats.challengerAttempts||0,challengerConfirmed:res.stats.challengerConfirmed||0,cycleRiskCount:res.stats.cycleRiskCount??null,cycleReplyThreats:res.stats.cycleReplyThreats??null,cycleLongThreats:res.stats.cycleLongThreats??null,cycleRiskMax:res.stats.cycleRiskMax??null,cycleRiskMs:res.stats.cycleRiskMs??null,contextGuideCount:res.stats.contextGuideCount??null,contextGuideChanged:res.stats.contextGuideChanged??null,contextGuideMs:res.stats.contextGuideMs??null,escape:res.stats.escape??null,reserveAttempted:res.stats.reserveAttempted??null,reserveNodes:res.stats.reserveNodes??null,reserveEscape:res.stats.reserveEscape??null,defensiveProofAttempts:res.stats.defensiveProofAttempts??null,defensiveProofConfirmed:res.stats.defensiveProofConfirmed??null,strictProofAttempts:res.stats.strictProofAttempts??null,strictProofPassed:res.stats.strictProofPassed??null,strictProofNodes:res.stats.strictProofNodes??null,forkVetoes:res.stats.forkVetoes??null});
    assert.ok(game.move(res.move));
    plies += 1;
  }

  const outcome = game.in_checkmate()
    ? (game.side === v65Side ? 'loss' : 'win')
    : 'draw';

  const termination=outcome!=='draw'?'checkmate':game.halfmove>=100?'fifty-move':game._insufficientMaterial()?'insufficient-material':(game.positionCounts.get(game.fastPositionKey())||0)>=3?'repetition':'stalemate';
  return {
    type: 'game',
    baseline:controlSource?controlName:'v6.4',
    termination,finalFen:game.fen(),trace,
    id,
    opening: line,
    v65Side,
    outcome,
    truncated: !game.game_over(),
    plies,
    v65Ms,
    v64Ms,
    v65Nodes,
    v64Nodes,
    v65Depth,
    v64Depth,
    v65Moves,
    v64Moves,
    v65EvalHits,v65EvalMisses,v64EvalHits,v64EvalMisses,v65TTEvalHits,
    decisions,times
  };
}

function runFixedDepthSpeedProbe(source) {
  const ctx = loadContext(source);
  const fens = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQ1RK1 w kq - 2 6',
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
    '4k3/5pp1/8/3R4/8/4K3/5PP1/3r4 w - - 0 1',
    '8/2P2pk1/6p1/3R4/8/4K3/5PP1/8 w - - 0 1'
  ];
  const depth = 10;

  // Warmup
  ctx.getStonefishV64Move(vm.runInContext('new Chess()', ctx), { depth: 7, nodes: 12000000, requireFullDepth: true });
  ctx.getStonefishV65Move(vm.runInContext('new Chess()', ctx), { depth: 7, nodes: 12000000, requireFullDepth: true });

  let v64TotalMs = 0, v65TotalMs = 0, v64TotalNodes = 0, v65TotalNodes = 0, completedPairs = 0;
  for (const fen of fens) {
    // Fixed-node mode resets the actual private engine in both versions.
    // A very high node ceiling makes the requested depth the real limit.
    const g3 = vm.runInContext(`new Chess(${JSON.stringify(fen)})`, ctx);
    const t3 = performance.now();
    ctx.getStonefishV64Move(g3, { depth, nodes: 12000000, requireFullDepth: true, requireFullRootDepth: true, referenceClock: false });
    const dt3 = performance.now() - t3;
    const n3 = ctx.SF64_LAST_SEARCH?.nodes || 0;

    const g4 = vm.runInContext(`new Chess(${JSON.stringify(fen)})`, ctx);
    const t4 = performance.now();
    ctx.getStonefishV65Move(g4, { depth, nodes: 12000000, requireFullDepth: true, requireFullRootDepth: true });
    const dt4 = performance.now() - t4;
    const n4 = ctx.SF65_LAST_SEARCH?.nodes || 0;

    const d3 = ctx.SF64_LAST_SEARCH?.fullRootDepth ?? ctx.SF64_LAST_SEARCH?.depth ?? 0;
    const d4 = ctx.SF65_LAST_SEARCH?.fullRootDepth ?? ctx.SF65_LAST_SEARCH?.depth ?? 0;
    const completed = d3 >= depth && d4 >= depth;
    if (completed) {
      completedPairs++;
      v64TotalMs += dt3;
      v65TotalMs += dt4;
      v64TotalNodes += n3;
      v65TotalNodes += n4;
    }
    console.log(JSON.stringify({
      type: 'fixed-depth-fen',
      fen,
      completed,
      v64FullRootDepth: d3,
      v65FullRootDepth: d4,
      v64Ms: Number(dt3.toFixed(2)),
      v65Ms: Number(dt4.toFixed(2)),
      v64Nodes: n3,
      v65Nodes: n4,
      v64Nps: Math.round((n3 / Math.max(0.001, dt3)) * 1000),
      v65Nps: Math.round((n4 / Math.max(0.001, dt4)) * 1000)
    }));
  }

  console.log(JSON.stringify({
    type: 'fixed-depth-speed',
    depth,
    positions: fens.length,
    completedPairs,
    v64Ms: Number(v64TotalMs.toFixed(2)),
    v65Ms: Number(v65TotalMs.toFixed(2)),
    speedup: completedPairs === fens.length ? Number((v64TotalMs / Math.max(0.001, v65TotalMs)).toFixed(3)) : null,
    v64Nodes: v64TotalNodes,
    v65Nodes: v65TotalNodes,
    nodeRatio: Number((v64TotalNodes / Math.max(1, v65TotalNodes)).toFixed(3))
  }));
}

async function run() {
  const args = process.argv.slice(2);
  let mode = 'default';
  let timeMs = 300;
  let depth = 9;
  let count = 24;
  let handicap = 3;
  let nodes = 200000;
  let skipSpeed = false;
  let shard = null;
  const ids = [];

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--mode') mode = args[++i];
    else if (args[i] === '--time') timeMs = Number(args[++i]);
    else if (args[i] === '--depth') depth = Number(args[++i]);
    else if (args[i] === '--count') count = Number(args[++i]);
    else if (args[i] === '--handicap') handicap = Number(args[++i]);
    else if (args[i] === '--nodes') nodes = Number(args[++i]);
    else if (args[i] === '--skip-speed') skipSpeed = true;
    else if (args[i] === '--shard') shard = args[++i].split('/').map(Number);
    else if (!Number.isNaN(Number(args[i]))) ids.push(Number(args[i]));
  }

  const controlFile = process.env.STONEFISH_V65_CONTROL || process.env.STONEFISH_CLOSEPROOF_CONTROL || null;
  const controlName = process.env.STONEFISH_V65_CONTROL_NAME || 'CloseProof';
  if(controlFile)assert.ok(Object.hasOwn(frozenControls,controlName),'Unknown frozen development control');
  else assert.ok(!process.env.STONEFISH_V65_CONTROL_NAME,'Control name requires a control file');
  const source = readBundle();
  const controlSource = controlFile ? readBundle(path.resolve(controlFile)) : null;
  if(controlSource){
    const split = process.env.STONEFISH_OPENING_SPLIT;
    const fullRoundRobin = process.env.STONEFISH_FULL_DEVELOPMENT_ROUND_ROBIN==='1' && split==='all' && count===developmentGames.length && !ids.length;
    assert.ok(mode==='default'&&(split==='development'||fullRoundRobin),'v6.5 control comparisons are development-only natural games');
  }
  assert.ok(['default','fixed-depth-speed'].includes(mode), 'v6.5 matches must use natural default play; artificial clocks and node/depth handicaps are retired');
  if(mode==='default') assert.ok(!args.some(arg=>['--time','--depth','--nodes','--handicap'].includes(arg)), 'Default matches cannot override engine search budgets');
  assert.ok(Number.isFinite(timeMs) && timeMs > 0 && Number.isFinite(handicap) && handicap >= 1, 'Invalid time or handicap');
  assert.ok(Number.isInteger(nodes) && nodes>=256 && nodes<=12000000,'Invalid fixed node budget');
  if ((mode !== 'default' && !skipSpeed) || mode === 'fixed-depth-speed') runFixedDepthSpeedProbe(source);
  if (mode === 'fixed-depth-speed') return;

  const split = process.env.STONEFISH_OPENING_SPLIT || 'all';
  assert.ok(['all','development','holdout'].includes(split),'Invalid opening split');
  const games = split==='holdout' ? holdoutGames : developmentGames;
  // Holdout is a separate frozen book, never used in development.
  // Sample across the whole 100-game opening book, not just its first family.
  // Every selected opening is played with both engines as White and Black.
  const pairs = [];
  const byOpening = new Map();
  for (const game of games) {
    if (!byOpening.has(game.opening)) {
      const pair = [];
      byOpening.set(game.opening, pair);
      pairs.push(pair);
    }
    byOpening.get(game.opening).push(game);
  }
  assert.ok(pairs.every(p => p.length === 2 && p[0].zeroSide === -p[1].zeroSide), 'Opening book must contain color pairs');
  if (!ids.length) assert.ok(Number.isInteger(count) && count >= 2 && count <= games.length && count % 2 === 0, 'Select an even game count within the opening book');
  const eligible = pairs.filter((_,i)=>split!=='development'||i%4!==3);
  if(split==='holdout') assert.ok(!ids.length && count===holdoutGames.length,'Final holdout requires the full frozen book, sharding allowed');
  const pairCount = count / 2;
  if(!ids.length) assert.ok(pairCount<=eligible.length,'Not enough opening pairs in split');
  let suite = ids.length
    ? games.filter(g => ids.includes(g.id))
    : Array.from({length: pairCount}, (_, i) => eligible[Math.floor((i + 0.5) * eligible.length / pairCount)]).flat();
  if (shard) {
    const [index,total] = shard;
    assert.ok(!ids.length && Number.isInteger(index) && Number.isInteger(total) && index>=0 && index<total && total<=pairCount, 'Invalid pair shard');
    suite = suite.filter((_,i)=>Math.floor(i/2)%total===index);
  }
  assert.ok(suite.length > 0, 'No games selected');
  const sha256 = x=>createHash('sha256').update(x).digest('hex');
  const candidateHash=sha256(fs.readFileSync(path.join(root,'models/v6_5.js')));
  const baselineHash=sha256(fs.readFileSync(controlFile?path.resolve(controlFile):path.join(root,'models/v6_4.js')));
  if(controlFile){assert.equal(baselineHash,frozenControls[controlName],'Wrong frozen '+controlName+' control');assert.notEqual(candidateHash,baselineHash,'Candidate and control identical');}
  const bundleHash=sha256(source);
  console.log(JSON.stringify({type:'suite', baseline:controlFile?controlName:'v6.4', candidateHash, baselineHash, bundleHash, controlBundleHash:controlSource?sha256(controlSource):null, bookHash:split==='holdout'?holdoutBookHash:null, split, mode, timeMs:mode==='equal-time'||mode==='handicap'?timeMs:null, handicap:mode==='handicap'?handicap:null, nodes:mode==='equal-nodes'?nodes:null, games:suite.length, ids:suite.map(g=>g.id), distinctOpenings:new Set(suite.map(g=>g.opening)).size}));

  const workers = Math.min(suite.length, Number(process.env.STONEFISH_WORKERS ?? 1));
  assert.ok(Number.isInteger(workers) && workers > 0, 'Invalid worker count');
  const results = [];
  let next = 0;

  await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { source, controlSource, controlName, mode, timeMs, depth, handicap, nodes } });
    function startNext() {
      if (next < suite.length) worker.postMessage(suite[next++]);
      else worker.terminate().then(resolve, reject);
    }
    worker.on('error', reject);
    worker.on('message', message => {
      if (message.type === 'game') {
        console.log(JSON.stringify(message));
        results.push(message);
        startNext();
      }
    });
    startNext();
  })));

  console.log(JSON.stringify({...summarize(results, mode, handicap, nodes),baseline:controlFile?controlName:'v6.4',candidateHash,baselineHash,metricNote:controlFile?'Legacy v64-prefixed fields refer to '+controlName+' control, not release v6.4.':undefined}));
}

function summarize(results, mode = 'default', handicap = null, nodes = null) {
  const counts = { win: 0, draw: 0, loss: 0 };
  let v65Ms = 0, v64Ms = 0, v65Nodes = 0, v64Nodes = 0, v65Depth = 0, v64Depth = 0, v65Moves = 0, v64Moves = 0;
  for (const r of results) {
    counts[r.outcome] += 1;
    v65Ms += r.v65Ms; v64Ms += r.v64Ms;
    v65Nodes += r.v65Nodes; v64Nodes += r.v64Nodes;
    v65Depth += r.v65Depth; v64Depth += r.v64Depth;
    v65Moves += r.v65Moves; v64Moves += r.v64Moves;
  }

  const evalRate = prefix => {const hits=results.reduce((s,r)=>s+r[prefix+'EvalHits'],0);const misses=results.reduce((s,r)=>s+r[prefix+'EvalMisses'],0);return {hits,misses,hitPct:Number((100*hits/Math.max(1,hits+misses)).toFixed(2))};};
  const matchPoints = counts.win + counts.draw * 0.5;
  const pairedScores = new Map();
  for (const r of results) {
    const scores = pairedScores.get(r.opening) || [];
    scores.push(r.outcome === 'win' ? 1 : r.outcome === 'draw' ? 0.5 : 0);
    pairedScores.set(r.opening, scores);
  }
  const pairMeans = [...pairedScores.values()].filter(p=>p.length===2).map(p=>(p[0]+p[1])/2);
  const completePairs = pairMeans.length;
  const mean = matchPoints / results.length;
  const se = completePairs > 1 && completePairs * 2 === results.length ? Math.sqrt(pairMeans.reduce((s,p)=>s+(p-mean)**2,0)/(completePairs*(completePairs-1))) : null;
  const interval = se === null ? null : [Math.max(0,mean-2.2*se),Math.min(1,mean+2.2*se)].map(x=>Number((x*100).toFixed(1)));
  const allTimes = side => results.flatMap(r=>r.times?.[side]||[]).sort((a,b)=>a-b);
  const pct = (arr,p) => arr.length ? Number(arr[Math.min(arr.length-1,Math.floor(p*(arr.length-1)))].toFixed(2)) : null;
  const t4=allTimes('v65'),t3=allTimes('v64');
  const gameSpeedRatios=results.filter(r=>r.v65Moves>0&&r.v64Moves>0&&r.v65Ms>0).map(r=>(r.v64Ms/r.v64Moves)/(r.v65Ms/r.v65Moves)).sort((a,b)=>a-b);
  const decisions={};for(const r of results)for(const [k,v] of Object.entries(r.decisions||{}))decisions[k]=(decisions[k]||0)+v;
  const v65AvgMs = v65Ms / Math.max(1, v65Moves);
  const v64AvgMs = v64Ms / Math.max(1, v64Moves);
  return {
    type: 'summary',
    mode,
    games: results.length,
    completePairs,
    approximatePaired95PctInterval: interval,
    ...counts,
    matchPoints,
    truncatedGames: results.filter(r => r.truncated).length,
    timeHandicap: mode === 'handicap' ? handicap : null,
    nodeBudget: mode==='equal-nodes'?nodes:null,
    v65EvalCache: evalRate('v65'),
    v65TTEvalHits: results.reduce((s,r)=>s+r.v65TTEvalHits,0),
    v64EvalCache: evalRate('v64'),
    decisiveGames: counts.win + counts.loss,
    winLossRatio: counts.loss > 0 ? counts.win / counts.loss : null,
    pointRatio: matchPoints < results.length ? Number((matchPoints / (results.length - matchPoints)).toFixed(3)) : null,
    scorePct: Number(((matchPoints / Math.max(1, results.length)) * 100).toFixed(1)),
    decisions,
    medianGameSpeedRatio:pct(gameSpeedRatios,0.5),
    v65MedianMs:pct(t4,0.5),v64MedianMs:pct(t3,0.5),
    v65P90Ms:pct(t4,0.9),v64P90Ms:pct(t3,0.9),
    v65P95Ms:pct(t4,0.95),v64P95Ms:pct(t3,0.95),
    v65AvgMs: Number(v65AvgMs.toFixed(2)),
    v64AvgMs: Number(v64AvgMs.toFixed(2)),
    speedup: Number((v64AvgMs / Math.max(0.001, v65AvgMs)).toFixed(3)),
    v65AvgDepth: Number((v65Depth / Math.max(1, v65Moves)).toFixed(2)),
    v64AvgDepth: Number((v64Depth / Math.max(1, v64Moves)).toFixed(2)),
    v65Nps: Math.round((v65Nodes / Math.max(1, v65Ms)) * 1000),
    v64Nps: Math.round((v64Nodes / Math.max(1, v64Ms)) * 1000)
  };
}

module.exports = { summarize };

if (isMainThread && require.main === module) {
  run().catch(err => {
    console.error(err);
    process.exit(1);
  });
} else if (!isMainThread) {
  parentPort.on('message', game => {
    parentPort.postMessage(playMatch({ ...game, mode: workerData.mode, timeMs: workerData.timeMs, depth: workerData.depth, handicap: workerData.handicap, nodes: workerData.nodes }, workerData.source, workerData.controlSource, workerData.controlName));
  });
}
