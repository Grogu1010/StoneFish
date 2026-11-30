// ARMX 1.5 lite — Advanced opponent-adaptive search controller & finalist verifier
// Upgrades over ARMX 1.1:
// 1. Deeper base, middlegame, and endgame target depths (+1 ply across search phases).
// 2. Expanded time and node budgets for critical tactical nodes.
// 3. Proactive active-initiative bonuses against passive opponents and solid defensive validation against aggressive opponents.
// 4. Enhanced Multi-PV finalist scoring with tighter tactical weighting.

(function initARMX15Lite(globalScope) {
  'use strict';

  const ARMX_1_5_LITE = Object.freeze({
    name: 'ARMX',
    version: '1.5-lite',
    kind: 'adaptive-search-and-finalist-verifier',
    reset: 'per-game',
    baseTargetDepthMG: 9,
    lateMGTargetDepth: 10,
    endgameTargetDepth: 12,
    baseMaxTimeMs: 110,
    criticalMaxTimeMs: 155,
    endgameMaxTimeMs: 125,
    baseSoftNodes: 125000,
    criticalSoftNodes: 170000,
    hardNodes: 300000,
    finalistWindowCp: 34,
    maxFinalists: 3,
    contemptBase: 22
  });

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function analyzeOpponentState(game, perspective) {
    let profile = null;
    if (typeof armxPreviewSyncProfile === 'function') {
      profile = armxPreviewSyncProfile(game, perspective);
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

    let causalSignals = null;
    if (typeof armxCausalSync === 'function') {
      try {
        causalSignals = armxCausalSync(game, perspective);
      } catch (_err) {
        causalSignals = null;
      }
    }

    return {
      profile,
      causalSignals,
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

  function armx15PlanSearch(game, phaseInfo) {
    const perspective = game.side;
    const opp = analyzeOpponentState(game, perspective);
    const phase = phaseInfo ? phaseInfo.phase : 16;
    const pieces = phaseInfo ? phaseInfo.pieces : 20;

    const inCheck = typeof game.in_check === 'function' ? game.in_check() : false;
    const surpriseBoost = opp.surprise > 0.15 || opp.forcingRate > 0.3;
    const sharpContext = inCheck || surpriseBoost || opp.aggression > 0.2;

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

    const contempt = Math.round(
      ARMX_1_5_LITE.contemptBase
      + clamp(opp.passivity, 0, 1) * 12
      - clamp(opp.aggression, 0, 1) * 6
    );

    return {
      version: '1.5-lite',
      targetDepth,
      maxTimeMs,
      softNodes,
      hardNodes,
      contempt,
      sharpContext,
      opp
    };
  }

  function armx15SelectFinalist(game, candidates, plan) {
    if (!candidates || candidates.length <= 1) return candidates ? candidates[0] : null;
    const best = candidates[0];
    const opp = plan && plan.opp ? plan.opp : analyzeOpponentState(game, game.side);

    if (Math.abs(best.score) >= 20000) return best;
    if ((best.score - candidates[1].score) > ARMX_1_5_LITE.finalistWindowCp) return best;

    let armxReview = null;
    if (typeof armxFullReview === 'function' && opp.oppMoves >= 3) {
      try {
        armxReview = armxFullReview(game, candidates, 'artemis', game.side);
      } catch (_err) {
        armxReview = null;
      }
    }

    let bestCandidate = best;
    let bestComposite = best.score;

    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i];
      if (!c) continue;
      const gap = best.score - c.score;
      if (gap > ARMX_1_5_LITE.finalistWindowCp) continue;

      let bonus = 0;
      const raw = c.raw;
      const isCapture = !!(raw && raw.captured);
      const isPromo = !!(raw && raw.promotion);
      const isCastle = !!(raw && (raw.flags & 12));

      // Proactive initiative when opponent is passive
      if (Math.abs(best.score) < 120 && opp.passivity > 0.1) {
        if (!isCapture && !isPromo) bonus += 6;
        if (isCastle) bonus += 8;
      }

      // Solid defense when opponent is aggressive
      if (opp.aggression > 0.2 && isCastle) {
        bonus += 10;
      }

      if (armxReview && Array.isArray(armxReview.reports)) {
        const rep = armxReview.reports.find(r => r && r.raw === raw);
        if (rep && rep.objectiveEligible) {
          const causalAdj = clamp(Number(rep.noteAdjustment) || 0, -18, 18);
          const previewAdj = clamp(Number(rep.adjustment) || 0, -12, 12);
          bonus += causalAdj * 0.7 + previewAdj * 0.3;
        }
      }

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
