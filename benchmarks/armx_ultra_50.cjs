'use strict';
// Same native v6.3 engine, different ARMX controllers. No external chess engine.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { games } = require('./v6_2_zero_100.cjs');
const root = path.resolve(__dirname, '..');
const readSource = (root) => ['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_3.js']
  .map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n\n');
const source = readSource(root);
const referenceRoot = process.env.ARMX_REFERENCE_ROOT;
const referenceSource = referenceRoot ? readSource(path.resolve(referenceRoot)) : source;
const sourceHash = createHash('sha256').update(source).digest('hex');
const referenceHash = createHash('sha256').update(referenceSource).digest('hex');
const make = (code = source) => {
  const c = vm.createContext({ performance, console });
  vm.runInContext(code, c);
  return c;
};
// Production mode uses the actual released time, depth and node ceilings.
const options = {};
const maxPlies = Number(process.env.ARMX_MAX_GAME_PLIES || 500);
assert.ok(Number.isInteger(maxPlies) && maxPlies >= 1 && maxPlies <= 500);
const nodes = process.env.ARMX_NODES ? Number(process.env.ARMX_NODES) : undefined;
if (nodes !== undefined) options.nodes = nodes;
const depth = process.env.ARMX_DEPTH ? Number(process.env.ARMX_DEPTH) : undefined;
if (depth !== undefined) {
  assert.ok(Number.isInteger(depth) && depth >= 1 && depth <= 32);
  options.depth = depth;
}
const experiment = process.env.ARMX_EXPERIMENT ? JSON.parse(process.env.ARMX_EXPERIMENT) : null;
const referenceExperiment = process.env.ARMX_REFERENCE_EXPERIMENT ? JSON.parse(process.env.ARMX_REFERENCE_EXPERIMENT) : null;
assert.ok(!referenceExperiment || (experiment && referenceRoot), 'Direct Ultra A/B requires both configurations and the frozen reference checkout');
const sampled = process.env.ARMX_PHASE_SAMPLE === '1';
const liveOnly = process.env.ARMX_LIVE_ONLY === '1';
assert.ok(!sampled || !liveOnly, 'Cannot combine paired position samples with live-only matches');
const screen = depth !== undefined || nodes !== undefined || experiment !== null || maxPlies !== 500 || sampled;
if (depth !== undefined || nodes !== undefined) options.requireFullDepth = true;
const ids = process.argv.slice(2).map(Number);
const suite = games.filter(g => !ids.length || ids.includes(g.id));
assert.ok(suite.length && (!ids.length || new Set(ids).size === suite.length));
function move(engine, game, variant) {
  const fen = game.fen();
  const start = performance.now();
  const selectedExperiment = variant === '1.5-ultra' ? experiment : referenceExperiment;
  const actualVariant = selectedExperiment ? '1.5-ultra' : variant;
  const m = engine.getStonefishV63Move(game, { ...options, armxVariant: actualVariant, ...(selectedExperiment ? {ultraExperiment:selectedExperiment} : {}) });
  const ms = performance.now() - start;
  assert.equal(game.fen(), fen);
  assert.ok(m && game.fastMoves().some(raw => game._alg(raw.from) === m.from
    && game._alg(raw.to) === m.to
    && (raw.promotion ? game._typeChar(raw.promotion) : undefined) === m.promotion));
  const s = engine.SF63_LAST_SEARCH;
  return { m, ms, depth: s?.depth || 0, fullRootDepth: s?.fullRootDepth || 0,
    targetDepth: s?.targetDepth ?? null, nodes: s?.nodes || 0,
    budgetLimitedIterations: s?.budgetLimitedIterations || 0, budgetExit: s?.budgetExit || false,
    effectiveDeadlineFraction: s?.effectiveDeadlineFraction ?? 1 };
}
const totals = { win:0, draw:0, loss:0, unfinished:0, candidateMs:0, baselineMs:0,
  positions:0, candidatePly:0, baselinePly:0, candidateFullRootPly:0, baselineFullRootPly:0,
  shortfalls:0, matchedMsCandidate:0, matchedMsBaseline:0, matched:0,
  candidateNodes:0, baselineNodes:0, sameMove:0, budgetUsed:0, budgetExit:0, budgetEndedShort:0,
  candidateTurns:0, baselineTurns:0, liveCandidateMs:0, liveBaselineMs:0, liveCandidatePly:0, liveBaselinePly:0 };
for (const spec of suite) {
  const baseline = make(referenceSource), ultra = make();
  const g = vm.runInContext('new Chess()', baseline);
  for (const m of spec.opening.split(' ')) {
    assert.ok(g.move({ from:m.slice(0,2), to:m.slice(2) }));
  }
  g.armxObservationStartPly = g.historyStack.length;
  let plies = 0;
  const trace = [];
  const setup = sampled ? make() : null;
  // Build phase-diverse positions using the frozen standard controller, not
  // candidate moves. Setup work is excluded entirely from measured results.
  const checkpoints = sampled ? [0, 14, 36, 64, 92, 124].slice(0, maxPlies) : null;
  let setupPlies = 0;
  while (!g.game_over() && plies < (sampled ? checkpoints.length : maxPlies)) {
    if (sampled) {
      while (!g.game_over() && setupPlies < checkpoints[plies]) {
        const m = setup.getStonefishV63Move(g,{armxVariant:'1.5',depth:5,nodes:8192,requireFullDepth:true});
        assert.ok(g.move(m));
        setupPlies++;
      }
      if (g.game_over()) break;
    }
    if (liveOnly) {
      const isUltra = g.side === spec.zeroSide;
      const a = isUltra ? move(ultra,g,'1.5-ultra') : move(baseline,g,'1.5');
      if (isUltra) {
        totals.candidateTurns++; totals.liveCandidateMs += a.ms; totals.liveCandidatePly += a.depth;
        totals.budgetUsed += Number(a.budgetLimitedIterations > 0);
        totals.budgetExit += Number(a.budgetExit);
      } else {
        totals.baselineTurns++; totals.liveBaselineMs += a.ms; totals.liveBaselinePly += a.depth;
      }
      trace.push({played:a.m.from+a.m.to+(a.m.promotion||''),side:isUltra?'ultra':'standard',depth:a.depth,ms:a.ms});
      assert.ok(g.move(a.m));
      plies++;
      continue;
    }
    // Evaluate both on exactly the same position; alternate timing order.
    let a, b;
    if ((plies + spec.id) & 1) {
      a = move(ultra,g,'1.5-ultra'); b = move(baseline,g,'1.5');
    } else {
      b = move(baseline,g,'1.5'); a = move(ultra,g,'1.5-ultra');
    }
    if (a.targetDepth !== null && b.targetDepth !== null) assert.equal(a.targetDepth,b.targetDepth);
    totals.candidateMs += a.ms;
    totals.baselineMs += b.ms;
    totals.positions++;
    totals.candidatePly += a.depth;
    totals.candidateNodes += a.nodes;
    totals.baselineNodes += b.nodes;
    totals.sameMove += Number(a.m.from === b.m.from && a.m.to === b.m.to && a.m.promotion === b.m.promotion);
    totals.budgetUsed += Number(a.budgetLimitedIterations > 0);
    totals.budgetExit += Number(a.budgetExit);
    totals.budgetEndedShort += Number(a.effectiveDeadlineFraction < 0.999);
    totals.baselinePly += b.depth;
    totals.candidateFullRootPly += a.fullRootDepth;
    totals.baselineFullRootPly += b.fullRootDepth;
    totals.shortfalls += Number(a.depth < b.depth);
    if (a.depth === b.depth && a.depth > 0) {
      totals.matched++;
      totals.matchedMsCandidate += a.ms;
      totals.matchedMsBaseline += b.ms;
    }
    const picked = g.side === spec.zeroSide ? a.m : b.m;
    trace.push({played:picked.from+picked.to+(picked.promotion||''),ultra:a,standard:b});
    if (!sampled) assert.ok(g.move(picked));
    plies++;
  }
  const outcome = sampled ? 'unfinished' : g.in_checkmate() ? (g.side === spec.zeroSide ? 'loss' : 'win')
    : g.in_draw() ? 'draw' : 'unfinished';
  totals[outcome]++;
  console.log(JSON.stringify({type:'game',id:spec.id,outcome,plies,...(process.env.ARMX_TRACE === '1' ? {trace} : {})}));
}
const speedup = totals.baselineMs / totals.candidateMs;
const matchedSpeedup = totals.matchedMsBaseline / totals.matchedMsCandidate;
const score = totals.unfinished === 0 ? (totals.win + totals.draw/2) / suite.length : null;
const qualified = !liveOnly && !screen && suite.length === 100 && totals.unfinished === 0
  && score > 0.5 && speedup >= 1.5 && matchedSpeedup >= 1.5
  && totals.candidatePly >= totals.baselinePly && totals.matched >= Math.ceil(totals.positions / 4);
console.log(JSON.stringify({type:'summary',games:suite.length,ids:suite.map(g=>g.id),sourceHash,referenceHash,screen,liveOnly,productionSettings:depth === undefined && nodes === undefined,maxPlies,sampled,experiment,referenceExperiment,...totals,speedup,matchedSpeedup,score,qualified}));
if (!qualified && !screen && suite.length === 100 && !liveOnly) process.exitCode = 1;
