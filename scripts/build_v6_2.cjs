'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { buildArmx15WasmBytes } = require('./build_v6_1_armx15_wasm.cjs');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'models', 'v6_1.js'), 'utf8');
const wasmBytes = buildArmx15WasmBytes();
const wasmB64 = Buffer.from(wasmBytes).toString('base64');

let code = source.replace(
  /const WASM_B64 = \/\* __WASM_B64_START__ \*\/ '[^']*'/,
  "const WASM_B64 = /* __WASM_B64_START__ */ '" + wasmB64 + "' /* __WASM_B64_END__ */"
);
if (code === source) throw new Error('Could not inject the generated ARMX 1.5 WASM module.');

const origPlan = [
  '    let armx11Plan = null;',
  "    if (typeof armx11PlanSearch === 'function') {",
  '      armx11Plan = armx11PlanSearch(game, phaseInfo);',
  '      targetDepth = armx11Plan.targetDepth;',
  '      maxTimeMs = armx11Plan.maxTimeMs;',
  '      softNodeLimit = armx11Plan.softNodes;',
  '      hardNodeLimit = armx11Plan.hardNodes;',
  '      armx11Contempt = armx11Plan.contempt || 0;',
  '    }'
].join('\n');

const fullPlan = [
  '    let armxPlan = null;',
  "    if (typeof armx15FullPlanSearch === 'function') {",
  '      // Zero can supply the current static evaluation so ARMX can distinguish',
  '      // "press for a win" from "preserve a draw while under pressure".',
  '      const planScore = options && options.useStaticEvalForPlan ? W.evaluate() : undefined;',
  '      armxPlan = armx15FullPlanSearch(game, phaseInfo, planScore);',
  '      targetDepth = armxPlan.targetDepth;',
  '      maxTimeMs = armxPlan.maxTimeMs;',
  '      softNodeLimit = armxPlan.softNodes;',
  '      hardNodeLimit = armxPlan.hardNodes;',
  '      armx11Contempt = armxPlan.contempt || 0;',
  '    }'
].join('\n');

const origFinalist = [
  '    // ARMX 1.1 deep finalist integration',
  '    if (!options && rootLen > 1 && Math.abs(prevScore) < MATE_BOUND) {',
  "      if (typeof armx11SelectFinalist === 'function' && completedDepth >= 5) {",
  '        const legalList = game.fastMoves();',
  '        const candCount = Math.min(3, rootLen);',
  '        const reviewDepth = Math.max(1, completedDepth - 1);',
  '        const windowPad = 36;',
  '        const candidates = [];',
  '        const bestRaw = matchRawMove(legalList, bestMove);',
  '        if (bestRaw) {',
  '          candidates.push({ raw: bestRaw, score: prevScore, deep: prevScore, packed: bestMove });',
  '        }',
  '',
  '        const candBudgetNodes = Math.max(2048, Math.floor(8 * estNodesPerMs));',
  '        for (let i = 1; i < candCount; i += 1) {',
  '          const cm = memI32[rootMoveBase + i];',
  '          const raw = matchRawMove(legalList, cm);',
  '          if (!raw) continue;',
  '          const sc = W.evalCandidate(',
  '            i,',
  '            reviewDepth,',
  '            -(prevScore + 15),',
  '            -(prevScore - windowPad),',
  '            W.getNodeCount() + candBudgetNodes',
  '          );',
  '          if (sc > -INF && sc >= prevScore - windowPad) {',
  '            candidates.push({ raw, score: sc, deep: sc, packed: cm });',
  '          }',
  '        }',
  '',
  '        if (candidates.length > 1) {',
  '          candidates.sort((a, b) => b.score - a.score);',
  '          const picked = armx11SelectFinalist(game, candidates, armx11Plan);',
  '          if (picked && picked.packed) chosenMove = picked.packed;',
  '        }',
  '      }',
  '    }'
].join('\n');

const fullFinalist = [
  '    // ARMX 1.5 Full finalist verification and deception layer',
  '    if ((!options || options.verifyFinalists === true) && rootLen > 1 && Math.abs(prevScore) < MATE_BOUND) {',
  "      if (typeof armx15FullSelectFinalist === 'function' && completedDepth >= 5) {",
  '        const legalList = game.fastMoves();',
  '        const candCount = Math.min(3, rootLen);',
  '        const reviewDepth = Math.max(1, completedDepth - 1);',
  '        const windowPad = 36;',
  '        const candidates = [];',
  '        const bestRaw = matchRawMove(legalList, bestMove);',
  '        if (bestRaw) {',
  '          candidates.push({ raw: bestRaw, score: prevScore, deep: prevScore, packed: bestMove });',
  '        }',
  '',
  '        const candBudgetNodes = Math.max(2048, Math.floor(8 * estNodesPerMs));',
  '        for (let i = 1; i < candCount; i += 1) {',
  '          const cm = memI32[rootMoveBase + i];',
  '          const raw = matchRawMove(legalList, cm);',
  '          if (!raw) continue;',
  '          const sc = W.evalCandidate(',
  '            i,',
  '            reviewDepth,',
  '            -(prevScore + 15),',
  '            -(prevScore - windowPad),',
  '            W.getNodeCount() + candBudgetNodes',
  '          );',
  '          if (sc > -INF && sc >= prevScore - windowPad) {',
  '            candidates.push({ raw, score: sc, deep: sc, packed: cm });',
  '          }',
  '        }',
  '',
  '        if (candidates.length > 1) {',
  '          candidates.sort((a, b) => b.score - a.score);',
  '          const picked = armx15FullSelectFinalist(game, candidates, armxPlan);',
  '          if (picked && picked.packed) chosenMove = picked.packed;',
  '        }',
  '      }',
  '    }'
].join('\n');

if (!code.includes(origPlan)) throw new Error('Could not locate the v6.1 ARMX search-planning hook.');
code = code.replace(origPlan, fullPlan);
if (!code.includes(origFinalist)) throw new Error('Could not locate the v6.1 finalist-verification hook.');
code = code.replace(origFinalist, fullFinalist);

const stableCutoff = 'if (depth >= 7 && completedDepth >= 6 && bestMove === prevBestMove';
if (!code.includes(stableCutoff)) throw new Error('Could not locate the v6.1 stable-search cutoff.');
code = code.replace(stableCutoff, [
  'if (depth >= 7 && completedDepth >= 6 && bestMove === prevBestMove',
  '        && (!options || !options.minimumStableDepth || completedDepth >= options.minimumStableDepth)'
].join('\n'));

code = code
  .replaceAll('initStonefishV61', 'initStonefishV62')
  .replaceAll('getStonefishV61', 'getStonefishV62')
  .replaceAll('stonefishV61', 'stonefishV62')
  .replaceAll('SF61', 'SF62')
  .replaceAll('Stonefish_v6.1', 'Stonefish_v6.2');

code = code.replace(
  '// Stonefish_v6.2 — Synchronous zero-dependency WebAssembly core + ARMX 1.1 controller.',
  '// Stonefish_v6.2 — Synchronous zero-dependency WebAssembly core + ARMX 1.5 Full controller.'
);

if (!code.includes('globalScope.getStonefishV62Move = getStonefishV62Move;')
    || !code.includes('globalScope.stonefishV62EvaluateRaw =')
    || !code.includes('armx15FullPlanSearch')
    || !code.includes('armx15FullSelectFinalist')) {
  throw new Error('Generated v6.2 engine is missing required exports or ARMX 1.5 Full integration.');
}

code = code
  .replace('initStonefishV62(globalScope)', 'initStonefishV62(globalScope, exposeFactory, wideSearch, exactRepetition, verifyLeadingMove, reduceRootMoves)')
  .replace('  globalScope.getStonefishV62Move =', [
    '  if (exposeFactory) {',
    '    globalScope.createStonefishV62Engine = ({ wideSearch = false, exactRepetition = false, verifyLeadingMove = false, reduceRootMoves = false } = {}) => initStonefishV62({}, false, wideSearch, exactRepetition, verifyLeadingMove, reduceRootMoves);',
    '  }',
    '  globalScope.getStonefishV62Move ='
  ].join('\n'))
  .replace("})(typeof globalThis !== 'undefined' ? globalThis : self);", [
    '  return globalScope;',
    "})(typeof globalThis !== 'undefined' ? globalThis : self, true);"
  ].join('\n'));

code = code
  .replace('(Math.log(d) * Math.log(m)) / 1.95', '(Math.log(d) * Math.log(m)) / (wideSearch ? 2.5 : 1.95)')
  .replace('function loadFromGame(game, forceEvalCache)', 'function loadFromGame(game, forceEvalCache, drawRecovery)')
  .replace('  const M_ROOT_HIST_HASH = 0x5D200;', '  const M_ROOT_HIST_HASH = 0x5D200;\n  const M_ROOT_HIST_COUNTS = 0x63000;')
  .replace('    memI32[paramsBase + 5] = game.kingSq[-1];', '    memI32[paramsBase + 5] = game.kingSq[-1];\n    memI32[paramsBase + 9] = Number(!!exactRepetition);\n    memI32[paramsBase + 10] = Number(wideSearch || verifyLeadingMove || reduceRootMoves);\n    memI32[paramsBase + 11] = Number(!!reduceRootMoves);')
  .replace('if (!cnt || rhLen >= ROOT_HIST_MAX) continue;', 'if (!cnt || (!exactRepetition && drawRecovery && cnt < 2) || rhLen >= ROOT_HIST_MAX) continue;')
  .replace('        rhLen += 1;', '        if (exactRepetition) memU8[M_ROOT_HIST_COUNTS + rhLen] = Math.min(2, cnt);\n        rhLen += 1;')
  .replace('    loadFromGame(game, 1);', '    loadFromGame(game, 1, options?.drawRecovery);')
  .replace('W.setContempt(armx11Contempt | 0);', 'W.setContempt((options?.drawRecovery ?? armx11Contempt) | 0);');

code = code.replace('    let completedDepth = 0;', '    let completedDepth = 0;\n    let scoreFloor = null;\n    let lastFullDepth = 0;')
  .replace('      let iterBestMove = bestMove;', [
  '      // Try to preserve the previous evaluation at the full new depth.',
  '      // A fail-low reopens the ordinary root search at that same depth.',
  '      const stableLeader = reduceRootMoves && bestMove === prevBestMove && prevScore >= -30',
  '        && Math.abs(prevScore - prevPrevScore) <= 22 && depth - lastFullDepth <= 4;',
  '      if ((verifyLeadingMove || stableLeader) && depth >= (stableLeader ? 9 : 12)',
  '        && Math.abs(prevScore) < MATE_BOUND && memI32[rootMoveBase] === bestMove) {',
  '        const margin = 20 + Math.min(18, Math.abs(prevScore - prevPrevScore));',
  '        const floor = prevScore - margin;',
  '        const probeDepth = Math.min(targetDepth, depth + 2);',
  '        const remainingNodes = Math.max(2048, Math.floor((searchDeadline - performance.now()) * estNodesPerMs));',
  '        const probeLimit = Math.min(hardNodeLimit, curNodes + Math.max(1024, remainingNodes >>> 2));',
  '        const bound = W.evalCandidate(0, probeDepth - 1, -floor, 1 - floor, probeLimit);',
  '        if (bound >= floor) {',
  '          completedDepth = probeDepth;',
  '          scoreFloor = floor;',
  '          depth = probeDepth;',
  '          continue;',
  '        }',
  '        // Try every root move at the current ply before opening a wider window.',
  '        if (verifyLeadingMove && bound > -INF && !W.searchDepth(depth, floor - 1, floor, probeLimit)',
  '          && memI32[outBase + 1] >= floor) {',
  '          const replacement = memI32[outBase];',
  '          const index = memI32.subarray(rootMoveBase, rootMoveBase + rootLen).indexOf(replacement);',
  '          memI32.copyWithin(rootMoveBase + 1, rootMoveBase, rootMoveBase + index);',
  '          memI32[rootMoveBase] = replacement;',
  '          prevBestMove = bestMove;',
  '          bestMove = replacement;',
  '          completedDepth = depth;',
  '          scoreFloor = floor;',
  '          continue;',
  '        }',
  '      }',
  '      let iterBestMove = bestMove;'
].join('\n'))
  .replace('      prevScore = iterBestScore;', '      prevScore = iterBestScore;\n      scoreFloor = null;\n      lastFullDepth = depth;')
  .replace('      score: prevScore,', '      score: scoreFloor === null ? prevScore : null,\n      ...(scoreFloor === null ? {} : { scoreFloor }),');

// v6.3 supplies its own depth, time, node limits and draw score. Its
// search does not use the finalist policy that consumes the ARMX plan.
code = code.replace(
  "    if (typeof armx15FullPlanSearch === 'function') {",
  "    if (!verifyLeadingMove && !reduceRootMoves && typeof armx15FullPlanSearch === 'function') {"
);

const recoveryProbe = `
  // Exact-window root scores at a fixed budget, for the recovery policy.
  globalScope.stonefishV62ScoreMoves = function(game, depth, perMoveNodes, selectedMoves) {
    loadFromGame(game, 1);
    const rootLen = W.prepareSearch();
    W.setContempt(0);
    W.orderRootMoves(W.getPhaseInfo() & 255);
    const legal = game.fastMoves();
    const results = [];
    for (let i = 0; i < rootLen; i += 1) {
      const raw = matchRawMove(legal, memI32[rootMoveBase + i]);
      if (!raw || (selectedMoves && !selectedMoves.some(move =>
        raw.from === move.from && raw.to === move.to && raw.promotion === move.promotion
      ))) continue;

      game.fastApply(raw);
      let score;
      let terminal = false;
      try {
        if (game.in_checkmate()) score = MATE_BOUND + 1;
        else if ((game.positionCounts.get(game.fastPositionKey()) || 0) >= 2 || game.in_draw()) score = 0;
        terminal = score !== undefined;
      } finally {
        game.fastUndo();
      }
      if (score === undefined) {
        score = W.evalCandidate(i, depth - 1, -INF, INF, W.getNodeCount() + perMoveNodes);
      }
      if (score > -INF) results.push({ raw, score, terminal });
    }
    return results.sort((a, b) => b.score - a.score);
  };
`;
code = code.replace('  return globalScope;', recoveryProbe + '  return globalScope;');

if (!code.includes('initStonefishV62(globalScope, exposeFactory, wideSearch, exactRepetition, verifyLeadingMove, reduceRootMoves)')
    || !code.includes('globalScope.createStonefishV62Engine =')
    || !code.includes('return globalScope;')) {
  throw new Error('Could not create the isolated v6.2 engine factory.');
}

fs.writeFileSync(path.join(root, 'models', 'v6_2.js'), code, 'utf8');
console.log('Generated standalone Stonefish_v6.2 engine (' + code.length + ' characters; WASM ' + wasmBytes.length + ' bytes).');
