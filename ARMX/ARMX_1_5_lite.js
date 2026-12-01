// ARMX 1.5 lite — High-performance opponent-adaptive controller
// Pairs upgraded WASM eval/search with fast profile adaptation, dynamic score-aware contempt,
// adaptive eval parameters (kingAtkScale & tradeBias), and strict search-integrity selection.

(function initARMX15Lite(globalScope) {
  'use strict';

  const ARMX_1_5_LITE = Object.freeze({
    name: 'ARMX',
    version: '1.5-lite',
    kind: 'adaptive-search-and-eval-controller',
    reset: 'per-game',
    baseTargetDepthMG: 11,
    lateMGTargetDepth: 12,
    endgameTargetDepth: 14,
    baseMaxTimeMs: 125,
    criticalMaxTimeMs: 165,
    endgameMaxTimeMs: 135,
    baseSoftNodes: 165000,
    criticalSoftNodes: 250000,
    hardNodes: 580000,
    finalistWindowCp: 10,
    maxFinalists: 2,
    contemptBase: 14
  });

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function analyzeOpponentState(game, perspective) {
    let profile = null;
    if (typeof armxPreviewSyncProfile === 'function') {
      try {
        profile = armxPreviewSyncProfile(game, perspective);
      } catch (_err) {
        profile = null;
      }
    }

    const oppMoves = profile ? (Number(profile.opponentMoves) || 0) : 0;
    const choices = profile && profile.opponentChoices ? profile.opponentChoices : {};
    const opps = profile && profile.opponentOpportunities ? profile.opponentOpportunities : {};
    const rate = feat => {
      const o = opps[feat] || 0;
      return o > 0 ? (choices[feat] || 0) / o : 0;
    };

    const quietCount = profile && profile.quietPolicy ? (Number(profile.quietPolicy.count) || 0) : 0;
    const quietRate = oppMoves > 0 ? clamp(quietCount / oppMoves, 0, 1) : 0.5;
    const captureRate = rate('capture');
    const tradeRate = rate('trade');
    const kingAttackRate = rate('kingAttack');
    const forcingRate = rate('forcing');
    const surprise = profile && profile.quietPolicy && profile.quietPolicy.qualityWeight
      ? Math.max(0, -profile.quietPolicy.qualitySum / profile.quietPolicy.qualityWeight)
      : 0;

    const confidence = clamp(oppMoves / 8, 0, 1);
    const aggression = clamp((captureRate * 0.65 + tradeRate * 0.35 + kingAttackRate * 0.55 - quietRate * 0.5) * confidence, -1, 1);
    const passivity = clamp((quietRate * 0.9 - captureRate * 0.45 - tradeRate * 0.3) * confidence, -1, 1);

    return {
      profile,
      oppMoves,
      confidence,
      quietRate,
      captureRate,
      tradeRate,
      kingAttackRate,
      forcingRate,
      surprise,
      aggression,
      passivity
    };
  }

  function armx15PlanSearch(game, phaseInfo, lastScore) {
    const perspective = game.side;
    const opp = analyzeOpponentState(game, perspective);
    const phase = phaseInfo ? phaseInfo.phase : 16;
    const pieces = phaseInfo ? phaseInfo.pieces : 20;
    const prevScore = typeof lastScore === 'number' && Number.isFinite(lastScore) ? lastScore : 0;

    const inCheck = typeof game.in_check === 'function' ? game.in_check() : false;
    const surpriseBoost = opp.surprise > 0.16 || opp.forcingRate > 0.32;
    const closeBattle = Math.abs(prevScore) < 120;
    const sharpContext = inCheck || surpriseBoost || opp.aggression > 0.22 || (closeBattle && opp.kingAttackRate > 0.22);

    let targetDepth = (phase <= 4 || pieces <= 5)
      ? ARMX_1_5_LITE.endgameTargetDepth
      : (phase <= 10 ? ARMX_1_5_LITE.lateMGTargetDepth : ARMX_1_5_LITE.baseTargetDepthMG);

    if (sharpContext && phase > 4) {
      targetDepth += 1;
    }

    const maxTimeMs = (phase <= 4 || pieces <= 5)
      ? ARMX_1_5_LITE.endgameMaxTimeMs
      : (sharpContext ? ARMX_1_5_LITE.criticalMaxTimeMs : ARMX_1_5_LITE.baseMaxTimeMs);

    const softNodes = sharpContext ? ARMX_1_5_LITE.criticalSoftNodes : ARMX_1_5_LITE.baseSoftNodes;
    const hardNodes = ARMX_1_5_LITE.hardNodes;

    // Score-aware dynamic contempt: protect draws when clearly worse, avoid cheap draws when >= -30
    let contempt = 0;
    if (prevScore <= -30) {
      contempt = -10;
    } else if (prevScore < 15) {
      contempt = Math.round(ARMX_1_5_LITE.contemptBase + clamp(opp.passivity, 0, 1) * 5);
    } else {
      const oppAdj = clamp(opp.passivity, 0, 1) * 6 - clamp(opp.aggression, 0, 1) * 4;
      contempt = Math.round(ARMX_1_5_LITE.contemptBase + 6 + oppAdj);
    }

    const kingAtkScale = 100;
    const tradeBias = 0;

    return {
      version: '1.5-lite',
      targetDepth,
      maxTimeMs,
      softNodes,
      hardNodes,
      contempt,
      kingAtkScale,
      tradeBias,
      sharpContext,
      opp
    };
  }

  // Strict search-integrity selector: only breaks near-ties (<= finalistWindowCp)
  // among full-depth verified candidates.
  function armx15SelectFinalist(_game, candidates) {
    if (!candidates || candidates.length <= 1) return candidates ? candidates[0] : null;
    const best = candidates[0];
    if (Math.abs(best.score) >= 20000) return best;
    if ((best.score - candidates[1].score) > ARMX_1_5_LITE.finalistWindowCp) return best;

    let bestCandidate = best;
    let bestComposite = best.score;

    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i];
      if (!c) continue;
      if ((best.score - c.score) > ARMX_1_5_LITE.finalistWindowCp) continue;
      let bonus = 0;
      if (c.raw && (c.raw.flags & 12)) bonus += 4;
      const composite = c.score + bonus;
      if (composite > bestComposite) {
        bestComposite = composite;
        bestCandidate = c;
      }
    }
    return bestCandidate;
  }

  globalScope.ARMX_1_5_LITE = ARMX_1_5_LITE;
  globalScope.armx15PlanSearch = armx15PlanSearch;
  globalScope.armx15SelectFinalist = armx15SelectFinalist;
})(typeof globalThis !== 'undefined' ? globalThis : self);
