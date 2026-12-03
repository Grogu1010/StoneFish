'use strict';

const fs = require('fs');
const path = require('path');
const { buildArmx15WasmBytes } = require('./build_v6_1_armx15_wasm.cjs');

function generateModels() {
  const root = path.resolve(__dirname, '..');
  const v61Source = fs.readFileSync(path.join(root, 'models', 'v6_1.js'), 'utf8');

  // Build the ARMX 1.5 WASM binary & base64
  const wasmBytes = buildArmx15WasmBytes();
  const wasmB64 = Buffer.from(wasmBytes).toString('base64');
  console.log(`Generated ARMX 1.5 WASM: ${wasmBytes.length} bytes, base64 length: ${wasmB64.length}`);

  // Replace WASM_B64 in v61 template
  const wasmReplaced = v61Source.replace(
    /const WASM_B64 = \/\* __WASM_B64_START__ \*\/ '[^']*'/,
    `const WASM_B64 = /* __WASM_B64_START__ */ '${wasmB64}' /* __WASM_B64_END__ */`
  );

  if (wasmReplaced === v61Source) {
    throw new Error('Failed to replace WASM_B64 in v6_1.js source');
  }

  // Generate models/v6_1_armx15.js (Lite)
  let liteCode = wasmReplaced;
  liteCode = liteCode.replace(
    '// Stonefish_v6.1 — Synchronous zero-dependency WebAssembly core + ARMX 1.1 controller.',
    '// Stonefish_v6.1 w/ ARMX 1.5 Lite — Synchronous zero-dependency WebAssembly core + ARMX 1.5 Lite controller.'
  );
  liteCode = liteCode.replace('function initStonefishV61(globalScope)', 'function initStonefishV61Armx15(globalScope)');
  liteCode = liteCode.replace('function getStonefishV61Move(game, options = null)', 'function getStonefishV61Armx15Move(game, options = null)');
  
  // ARMX plan search hook
  const origPlan = `    let armx11Plan = null;
    if (typeof armx11PlanSearch === 'function') {
      armx11Plan = armx11PlanSearch(game, phaseInfo);
      targetDepth = armx11Plan.targetDepth;
      maxTimeMs = armx11Plan.maxTimeMs;
      softNodeLimit = armx11Plan.softNodes;
      hardNodeLimit = armx11Plan.hardNodes;
      armx11Contempt = armx11Plan.contempt || 0;
    }`;

  const litePlan = `    let armxPlan = null;
    if (typeof armx15LitePlanSearch === 'function') {
      armxPlan = armx15LitePlanSearch(game, phaseInfo);
      targetDepth = armxPlan.targetDepth;
      maxTimeMs = armxPlan.maxTimeMs;
      softNodeLimit = armxPlan.softNodes;
      hardNodeLimit = armxPlan.hardNodes;
      armx11Contempt = armxPlan.contempt || 0;
    } else if (typeof armx11PlanSearch === 'function') {
      armxPlan = armx11PlanSearch(game, phaseInfo);
      targetDepth = armxPlan.targetDepth;
      maxTimeMs = armxPlan.maxTimeMs;
      softNodeLimit = armxPlan.softNodes;
      hardNodeLimit = armxPlan.hardNodes;
      armx11Contempt = armxPlan.contempt || 0;
    }`;

  liteCode = liteCode.replace(origPlan, litePlan);

  // ARMX finalist hook
  const origFinalist = `    // ARMX 1.1 deep finalist integration
    if (!options && rootLen > 1 && Math.abs(prevScore) < MATE_BOUND) {
      if (typeof armx11SelectFinalist === 'function' && completedDepth >= 5) {
        const legalList = game.fastMoves();
        const candCount = Math.min(3, rootLen);
        const reviewDepth = Math.max(1, completedDepth - 1);
        const windowPad = 36;
        const candidates = [];
        const bestRaw = matchRawMove(legalList, bestMove);
        if (bestRaw) {
          candidates.push({ raw: bestRaw, score: prevScore, deep: prevScore, packed: bestMove });
        }

        const candBudgetNodes = Math.max(2048, Math.floor(8 * estNodesPerMs));
        for (let i = 1; i < candCount; i += 1) {
          const cm = memI32[rootMoveBase + i];
          const raw = matchRawMove(legalList, cm);
          if (!raw) continue;
          const sc = W.evalCandidate(
            i,
            reviewDepth,
            -(prevScore + 15),
            -(prevScore - windowPad),
            W.getNodeCount() + candBudgetNodes
          );
          if (sc > -INF && sc >= prevScore - windowPad) {
            candidates.push({ raw, score: sc, deep: sc, packed: cm });
          }
        }

        if (candidates.length > 1) {
          candidates.sort((a, b) => b.score - a.score);
          const picked = armx11SelectFinalist(game, candidates, armx11Plan);
          if (picked && picked.packed) chosenMove = picked.packed;
        }
      }
    }`;

  const liteFinalist = `    // ARMX 1.5 Lite deep finalist integration
    if (!options && rootLen > 1 && Math.abs(prevScore) < MATE_BOUND) {
      const finalistFn = typeof armx15LiteSelectFinalist === 'function'
        ? armx15LiteSelectFinalist
        : (typeof armx11SelectFinalist === 'function' ? armx11SelectFinalist : null);
      if (finalistFn && completedDepth >= 5) {
        const legalList = game.fastMoves();
        const candCount = Math.min(3, rootLen);
        const reviewDepth = Math.max(1, completedDepth - 1);
        const windowPad = 36;
        const candidates = [];
        const bestRaw = matchRawMove(legalList, bestMove);
        if (bestRaw) {
          candidates.push({ raw: bestRaw, score: prevScore, deep: prevScore, packed: bestMove });
        }

        const candBudgetNodes = Math.max(2048, Math.floor(8 * estNodesPerMs));
        for (let i = 1; i < candCount; i += 1) {
          const cm = memI32[rootMoveBase + i];
          const raw = matchRawMove(legalList, cm);
          if (!raw) continue;
          const sc = W.evalCandidate(
            i,
            reviewDepth,
            -(prevScore + 15),
            -(prevScore - windowPad),
            W.getNodeCount() + candBudgetNodes
          );
          if (sc > -INF && sc >= prevScore - windowPad) {
            candidates.push({ raw, score: sc, deep: sc, packed: cm });
          }
        }

        if (candidates.length > 1) {
          candidates.sort((a, b) => b.score - a.score);
          const picked = finalistFn(game, candidates, armxPlan);
          if (picked && picked.packed) chosenMove = picked.packed;
        }
      }
    }`;

  liteCode = liteCode.replace(origFinalist, liteFinalist);

  // Telemetry & exports
  liteCode = liteCode.replace('globalScope.SF61_LAST_SEARCH = {', 'globalScope.SF61_ARMX15_LAST_SEARCH = {');
  liteCode = liteCode.replace('globalScope.getStonefishV61Move = getStonefishV61Move;', 'globalScope.getStonefishV61Armx15Move = getStonefishV61Armx15Move;');
  liteCode = liteCode.replace('globalScope.stonefishV61EvaluateRaw =', 'globalScope.stonefishV61Armx15EvaluateRaw =');
  liteCode = liteCode.replace('globalScope.stonefishV61LastDepth =', 'globalScope.stonefishV61Armx15LastDepth =');
  liteCode = liteCode.replace('globalScope.stonefishV61EvalCacheStats =', 'globalScope.stonefishV61Armx15EvalCacheStats =');
  liteCode = liteCode.replace('globalScope.stonefishV61ClearEvalCache =', 'globalScope.stonefishV61Armx15ClearEvalCache =');

  fs.writeFileSync(path.join(root, 'models', 'v6_1_armx15.js'), liteCode, 'utf8');
  console.log(`Wrote models/v6_1_armx15.js (${liteCode.length} chars)`);

  // Generate models/v6_1_armx15_full.js (Full with Deception Layer)
  let fullCode = wasmReplaced;
  fullCode = fullCode.replace(
    '// Stonefish_v6.1 — Synchronous zero-dependency WebAssembly core + ARMX 1.1 controller.',
    '// Stonefish_v6.1 w/ ARMX 1.5 Full (Deception Layer) — Synchronous zero-dependency WebAssembly core + ARMX 1.5 Full controller.'
  );
  fullCode = fullCode.replace('function initStonefishV61(globalScope)', 'function initStonefishV61Armx15Full(globalScope)');
  fullCode = fullCode.replace('function getStonefishV61Move(game, options = null)', 'function getStonefishV61Armx15FullMove(game, options = null)');

  const fullPlan = `    let armxPlan = null;
    if (typeof armx15FullPlanSearch === 'function') {
      armxPlan = armx15FullPlanSearch(game, phaseInfo);
      targetDepth = armxPlan.targetDepth;
      maxTimeMs = armxPlan.maxTimeMs;
      softNodeLimit = armxPlan.softNodes;
      hardNodeLimit = armxPlan.hardNodes;
      armx11Contempt = armxPlan.contempt || 0;
    } else if (typeof armx15LitePlanSearch === 'function') {
      armxPlan = armx15LitePlanSearch(game, phaseInfo);
      targetDepth = armxPlan.targetDepth;
      maxTimeMs = armxPlan.maxTimeMs;
      softNodeLimit = armxPlan.softNodes;
      hardNodeLimit = armxPlan.hardNodes;
      armx11Contempt = armxPlan.contempt || 0;
    }`;

  fullCode = fullCode.replace(origPlan, fullPlan);

  const fullFinalist = `    // ARMX 1.5 Full deep finalist integration (Deception Layer)
    if (!options && rootLen > 1 && Math.abs(prevScore) < MATE_BOUND) {
      const finalistFn = typeof armx15FullSelectFinalist === 'function'
        ? armx15FullSelectFinalist
        : (typeof armx15LiteSelectFinalist === 'function' ? armx15LiteSelectFinalist : null);
      if (finalistFn && completedDepth >= 5) {
        const legalList = game.fastMoves();
        const candCount = Math.min(3, rootLen);
        const reviewDepth = Math.max(1, completedDepth - 1);
        const windowPad = 36;
        const candidates = [];
        const bestRaw = matchRawMove(legalList, bestMove);
        if (bestRaw) {
          candidates.push({ raw: bestRaw, score: prevScore, deep: prevScore, packed: bestMove });
        }

        const candBudgetNodes = Math.max(2048, Math.floor(8 * estNodesPerMs));
        for (let i = 1; i < candCount; i += 1) {
          const cm = memI32[rootMoveBase + i];
          const raw = matchRawMove(legalList, cm);
          if (!raw) continue;
          const sc = W.evalCandidate(
            i,
            reviewDepth,
            -(prevScore + 15),
            -(prevScore - windowPad),
            W.getNodeCount() + candBudgetNodes
          );
          if (sc > -INF && sc >= prevScore - windowPad) {
            candidates.push({ raw, score: sc, deep: sc, packed: cm });
          }
        }

        if (candidates.length > 1) {
          candidates.sort((a, b) => b.score - a.score);
          const picked = finalistFn(game, candidates, armxPlan);
          if (picked && picked.packed) chosenMove = picked.packed;
        }
      }
    }`;

  fullCode = fullCode.replace(origFinalist, fullFinalist);

  // Telemetry & exports
  fullCode = fullCode.replace('globalScope.SF61_LAST_SEARCH = {', 'globalScope.SF61_ARMX15_FULL_LAST_SEARCH = {');
  fullCode = fullCode.replace('globalScope.getStonefishV61Move = getStonefishV61Move;', 'globalScope.getStonefishV61Armx15FullMove = getStonefishV61Armx15FullMove;');
  fullCode = fullCode.replace('globalScope.stonefishV61EvaluateRaw =', 'globalScope.stonefishV61Armx15FullEvaluateRaw =');
  fullCode = fullCode.replace('globalScope.stonefishV61LastDepth =', 'globalScope.stonefishV61Armx15FullLastDepth =');
  fullCode = fullCode.replace('globalScope.stonefishV61EvalCacheStats =', 'globalScope.stonefishV61Armx15FullEvalCacheStats =');
  fullCode = fullCode.replace('globalScope.stonefishV61ClearEvalCache =', 'globalScope.stonefishV61Armx15FullClearEvalCache =');

  fs.writeFileSync(path.join(root, 'models', 'v6_1_armx15_full.js'), fullCode, 'utf8');
  console.log(`Wrote models/v6_1_armx15_full.js (${fullCode.length} chars)`);
}

generateModels();
