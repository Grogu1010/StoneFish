(function initArmx15(globalScope) {
  'use strict';

  const ARMX_1_5 = Object.freeze({
    baseTargetDepthMG: 12,
    lateMGTargetDepth: 13,
    endgameTargetDepth: 15,
    baseMaxTimeMs: 165,
    criticalMaxTimeMs: 215,
    endgameMaxTimeMs: 175,
    baseSoftNodes: 265000,
    criticalSoftNodes: 390000,
    hardNodes: 850000,
    finalistWindowCp: 4,
    sharpFinalistWindowCp: 2,
    maxFinalists: 3,
    contemptBase: 18,
    deceptionFactor: 0.24,
    antiTrackingWeight: 1.35,
    antiSurpriseFloor: -0.10,
    qualityDecay: 0.9
  });
  const ARMX_1_5_FULL = ARMX_1_5;

  const PIECE_VALUES = Object.freeze([0, 100, 320, 335, 510, 930, 0]);

  // Exact quiet-feature geometry (self-contained so ARMX 1.5 mirrors any ARMX/pattern tracker safely)
  const QUIET_MG = Array.from({ length: 7 }, () => new Int16Array(64));
  const QUIET_EG = Array.from({ length: 7 }, () => new Int16Array(64));
  for (let sq = 0; sq < 64; sq += 1) {
    const file = sq & 7;
    const rank = sq >> 3;
    const center = 7 - Math.abs(2 * file - 7) - Math.abs(2 * rank - 7);
    const fileCenter = 7 - Math.abs(2 * file - 7);
    QUIET_MG[1][sq] = rank * 7 + fileCenter * 3 + (rank >= 3 && file >= 2 && file <= 5 ? 14 : 0);
    QUIET_EG[1][sq] = rank * rank * 5 + fileCenter;
    QUIET_MG[2][sq] = center * 7 - (rank === 0 ? 15 : 0);
    QUIET_EG[2][sq] = center * 5;
    QUIET_MG[3][sq] = center * 4 + rank * 3;
    QUIET_EG[3][sq] = center * 3;
    QUIET_MG[4][sq] = rank === 6 ? 30 : rank * 2;
    QUIET_EG[4][sq] = center * 2;
    QUIET_MG[5][sq] = center * 2 - (rank > 2 ? 8 : 0);
    QUIET_EG[5][sq] = center * 3;
    QUIET_MG[6][sq] = -center * 5 - rank * 12 + (rank === 0 && (file === 6 || file === 2) ? 45 : 0);
    QUIET_EG[6][sq] = center * 8;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function chebyshevDist(a, b) {
    if (a < 0 || b < 0) return 8;
    return Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
  }

  function quietFeatures(move, side) {
    const f = new Float64Array(13);
    if (!move) return f;
    const piece = move.piece || 1;
    const from = side === 1 ? move.from : move.from ^ 56;
    const to = side === 1 ? move.to : move.to ^ 56;
    if (piece >= 1 && piece <= 6) f[piece - 1] = 1;
    f[6] = (QUIET_MG[piece][to] - QUIET_MG[piece][from]) / 100;
    f[7] = (QUIET_EG[piece][to] - QUIET_EG[piece][from]) / 100;
    f[8] = clamp(((to >> 3) - (from >> 3)) / 3, -1, 1);
    f[9] = (move.flags & 12) ? 1 : 0;
    f[10] = (piece === 2 || piece === 3) && (from >> 3) === 0 ? 1 : 0;
    f[11] = (Math.abs((from & 7) - 3.5) - Math.abs((to & 7) - 3.5)) / 4;
    f[12] = piece === 1 && (to >> 3) >= 4 ? 1 : 0;
    return f;
  }

  function dotWeights(features, weights) {
    let s = 0;
    for (let i = 0; i < 13; i += 1) s += features[i] * (weights[i] || 0);
    return s;
  }

  function summarizeMoveHistory(game, perspective) {
    const history = (game && Array.isArray(game.historyStack)) ? game.historyStack : [];
    const startPly = Math.max(0, Math.trunc(Number(game && game.armxObservationStartPly) || 0));

    let oppMoves = 0;
    let oppCaptures = 0;
    let oppTrades = 0;
    let oppKingAttacks = 0;
    let oppForcing = 0;
    let oppQuiet = 0;
    let oppPieceMask = 0;

    let selfMoves = 0;
    let selfCaptures = 0;
    let selfTrades = 0;
    let selfKingAttacks = 0;
    let selfForcing = 0;
    let selfQuiet = 0;
    let lastSelfPiece = 0;
    let prevSelfPiece = 0;
    let lastSelfWing = 0;
    let prevSelfWing = 0;
    let lastSelfWasTrade = false;
    let lastSelfWasQuiet = false;
    let selfTradeStreak = 0;
    let selfQuietStreak = 0;

    for (let i = startPly; i < history.length; i += 1) {
      const st = history[i];
      const m = st && st.move;
      if (!m) continue;
      const actor = st.side;
      const piece = m.piece || 1;
      const cap = m.captured || 0;
      const pVal = PIECE_VALUES[piece] || 0;
      const cVal = PIECE_VALUES[cap] || 0;
      const isTrade = !!(cap && piece > 1 && cap > 1 && Math.abs(pVal - cVal) <= 180);
      const isPromo = !!m.promotion;
      const isCastle = !!(m.flags & 12);
      const isQuiet = !cap && !isPromo && !isCastle;

      if (actor === -perspective) {
        oppMoves += 1;
        oppPieceMask |= (1 << piece);
        const targetKing = perspective === 1 ? st.kingW : st.kingB;
        const nearKing = piece !== 6 && chebyshevDist(m.to, targetKing) <= 2;
        if (cap) oppCaptures += 1;
        if (isTrade) oppTrades += 1;
        if (nearKing) oppKingAttacks += 1;
        if (cap || isPromo || nearKing) oppForcing += 1;
        if (isQuiet) oppQuiet += 1;
      } else if (actor === perspective) {
        selfMoves += 1;
        const oppKing = perspective === 1 ? st.kingB : st.kingW;
        const nearKing = piece !== 6 && chebyshevDist(m.to, oppKing) <= 2;
        if (cap) selfCaptures += 1;
        if (isTrade) selfTrades += 1;
        if (nearKing) selfKingAttacks += 1;
        if (cap || isPromo || nearKing) selfForcing += 1;
        if (isQuiet) selfQuiet += 1;

        selfTradeStreak = isTrade ? selfTradeStreak + 1 : 0;
        selfQuietStreak = isQuiet ? selfQuietStreak + 1 : 0;
        prevSelfPiece = lastSelfPiece;
        lastSelfPiece = piece;
        prevSelfWing = squareWing(m.to);
        lastSelfWing = squareWing(m.to);
        lastSelfWasTrade = isTrade;
        lastSelfWasQuiet = isQuiet;
      }
    }

    let oppPieceVariety = 0;
    for (let t = 1; t <= 6; t += 1) {
      if (oppPieceMask & (1 << t)) oppPieceVariety += 1;
    }

    return {
      oppMoves,
      oppCaptureRate: oppMoves > 0 ? oppCaptures / oppMoves : 0.25,
      oppTradeRate: oppMoves > 0 ? oppTrades / oppMoves : 0.15,
      oppKingAttackRate: oppMoves > 0 ? oppKingAttacks / oppMoves : 0.10,
      oppForcingRate: oppMoves > 0 ? oppForcing / oppMoves : 0.25,
      oppQuietRate: oppMoves > 0 ? oppQuiet / oppMoves : 0.55,
      oppPieceVariety,
      selfMoves,
      selfCaptureRate: selfMoves > 0 ? selfCaptures / selfMoves : 0.25,
      selfTradeRate: selfMoves > 0 ? selfTrades / selfMoves : 0.15,
      selfKingAttackRate: selfMoves > 0 ? selfKingAttacks / selfMoves : 0.10,
      selfForcingRate: selfMoves > 0 ? selfForcing / selfMoves : 0.22,
      selfQuietRate: selfMoves > 0 ? selfQuiet / selfMoves : 0.55,
      lastSelfPiece,
      prevSelfPiece,
      lastSelfWing,
      prevSelfWing,
      lastSelfWasTrade,
      lastSelfWasQuiet,
      selfTradeStreak,
      selfQuietStreak
    };
  }

  function squareWing(sq) {
    const file = sq & 7;
    if (file <= 2) return -1;
    if (file >= 5) return 1;
    return 0;
  }

  function analyzeOpponentState(game, perspective, histSummary) {
    const hs = histSummary || summarizeMoveHistory(game, perspective);
    let profile = null;
    if (typeof armxPreviewSyncProfile === 'function') {
      try {
        profile = armxPreviewSyncProfile(game, perspective);
      } catch (_err) {
        profile = null;
      }
    }

    const qp = profile && profile.quietPolicy ? profile.quietPolicy : null;
    const qpCount = qp ? (Number(qp.count) || 0) : 0;
    const oppMoves = Math.max(hs.oppMoves, profile ? (Number(profile.opponentMoves) || 0) : 0);

    const choices = profile && profile.opponentChoices ? profile.opponentChoices : {};
    const opps = profile && profile.opponentOpportunities ? profile.opponentOpportunities : {};
    const oppTradeOpp = opps.trade || 0;
    const oppCapOpp = opps.capture || 0;
    const oppSimplifyOpp = opps.simplify || 0;

    const captureRate = oppCapOpp > 0 ? (choices.capture || 0) / oppCapOpp : hs.oppCaptureRate;
    const tradeRate = oppTradeOpp > 0 ? (choices.trade || 0) / oppTradeOpp : hs.oppTradeRate;
    const simplifyRate = oppSimplifyOpp > 0 ? (choices.simplify || 0) / oppSimplifyOpp : hs.oppTradeRate;
    const kingAttackRate = hs.oppKingAttackRate;
    const forcingRate = hs.oppForcingRate;
    const quietRate = oppMoves > 0 ? clamp(qpCount > 0 ? Math.max(qpCount / oppMoves, hs.oppQuietRate * 0.8) : hs.oppQuietRate, 0, 1) : 0.5;

    const surprise = qp && qp.qualityWeight
      ? Math.max(0, -qp.qualitySum / qp.qualityWeight)
      : 0;

    let oppWeightNorm = 0;
    if (qp && qp.weights) {
      let sq = 0;
      for (let i = 0; i < 13; i += 1) sq += qp.weights[i] * qp.weights[i];
      oppWeightNorm = Math.sqrt(sq);
    }

    const confidence = clamp(oppMoves / 7, 0, 1);
    const aggression = clamp(
      (captureRate * 0.55 + forcingRate * 0.35 + kingAttackRate * 0.65 - quietRate * 0.45) * confidence,
      -1, 1
    );
    const passivity = clamp(
      (quietRate * 0.85 - captureRate * 0.40 - forcingRate * 0.35 - kingAttackRate * 0.30) * confidence,
      -1, 1
    );

    return {
      profile,
      oppMoves,
      confidence,
      quietRate,
      captureRate,
      tradeRate,
      simplifyRate,
      kingAttackRate,
      forcingRate,
      surprise,
      oppWeightNorm,
      aggression,
      passivity
    };
  }

  function analyzeSelfExposure(game, perspective, histSummary) {
    const hs = histSummary || summarizeMoveHistory(game, perspective);
    let mirror = null;
    if (typeof armxPreviewSyncProfile === 'function') {
      try {
        mirror = armxPreviewSyncProfile(game, -perspective);
      } catch (_err) {
        mirror = null;
      }
    }

    const qp = mirror && mirror.quietPolicy ? mirror.quietPolicy : null;
    const weights = new Float64Array(13);
    let weightSq = 0;
    if (qp && qp.weights) {
      for (let i = 0; i < 13; i += 1) {
        const w = Number(qp.weights[i]) || 0;
        weights[i] = w;
        weightSq += w * w;
      }
    }

    const quietCount = qp ? (Number(qp.count) || 0) : 0;
    const qualitySum = qp ? (Number(qp.qualitySum) || 0) : 0;
    const qualityWeight = qp ? (Number(qp.qualityWeight) || 0) : 0;
    const qualityAvg = qualityWeight > 0 ? qualitySum / qualityWeight : 0;

    return {
      mirror,
      weights,
      weightNorm: Math.sqrt(weightSq),
      quietCount,
      qualitySum,
      qualityWeight,
      qualityAvg,
      selfSurprise: Math.max(0, -qualityAvg),
      selfPredictability: Math.max(0, qualityAvg),
      selfMoves: hs.selfMoves,
      selfCaptureRate: hs.selfCaptureRate,
      selfTradeRate: hs.selfTradeRate,
      selfKingAttackRate: hs.selfKingAttackRate,
      selfQuietRate: hs.selfQuietRate,
      lastSelfPiece: hs.lastSelfPiece,
      prevSelfPiece: hs.prevSelfPiece,
      lastSelfWing: hs.lastSelfWing,
      prevSelfWing: hs.prevSelfWing,
      lastSelfWasTrade: hs.lastSelfWasTrade,
      lastSelfWasQuiet: hs.lastSelfWasQuiet,
      selfTradeStreak: hs.selfTradeStreak,
      selfQuietStreak: hs.selfQuietStreak
    };
  }

  function armx15FullPlanSearch(game, phaseInfo, lastScore) {
    const perspective = game.side;
    const hs = summarizeMoveHistory(game, perspective);
    const opp = analyzeOpponentState(game, perspective, hs);
    const selfExposure = analyzeSelfExposure(game, perspective, hs);

    const phase = phaseInfo ? phaseInfo.phase : 16;
    const pieces = phaseInfo ? phaseInfo.pieces : 20;
    const prevScore = typeof lastScore === 'number' && Number.isFinite(lastScore) ? lastScore : 0;

    const inCheck = typeof game.in_check === 'function' ? game.in_check() : false;
    const closeBattle = Math.abs(prevScore) < 130;
    const surpriseBoost = opp.surprise > 0.14 || opp.forcingRate > 0.28;
    const contestedPattern = closeBattle && phase >= 8 && (selfExposure.weightNorm > 1.7 || opp.oppWeightNorm > 1.7);
    const sharpContext = inCheck
      || surpriseBoost
      || opp.aggression > 0.18
      || (closeBattle && opp.kingAttackRate > 0.18)
      || contestedPattern;

    let targetDepth = (phase <= 4 || pieces <= 5)
      ? ARMX_1_5.endgameTargetDepth
      : (phase <= 10 ? ARMX_1_5.lateMGTargetDepth : ARMX_1_5.baseTargetDepthMG);

    if (sharpContext && phase > 4) {
      targetDepth += 1;
    }

    const maxTimeMs = (phase <= 4 || pieces <= 5)
      ? ARMX_1_5.endgameMaxTimeMs
      : (sharpContext ? ARMX_1_5.criticalMaxTimeMs : ARMX_1_5.baseMaxTimeMs);

    const softNodes = sharpContext ? ARMX_1_5.criticalSoftNodes : ARMX_1_5.baseSoftNodes;
    const hardNodes = ARMX_1_5.hardNodes;

    let contempt = 0;
    if (prevScore <= -30) {
      contempt = -12;
    } else if (prevScore < 20) {
      contempt = Math.round(
        ARMX_1_5.contemptBase
        + clamp(opp.passivity, 0, 1) * 7
        - clamp(opp.aggression, 0, 1) * 4
      );
    } else {
      const oppAdj = clamp(opp.passivity, 0, 1) * 8 - clamp(opp.aggression, 0, 1) * 4;
      contempt = Math.round(ARMX_1_5.contemptBase + 5 + oppAdj);
    }

    let kingAtkScale = 104;
    if (opp.aggression > 0.18 || opp.kingAttackRate > 0.22) {
      kingAtkScale = 110;
    } else if (opp.passivity > 0.15 && prevScore >= -20) {
      kingAtkScale = 108;
    }
    kingAtkScale = clamp(Math.round(kingAtkScale), 94, 118);

    let tradeBias = 0;
    if (phase >= 8 && Math.abs(prevScore) < 85) {
      tradeBias = 6;
      if (opp.oppMoves >= 3) {
        if (opp.passivity > 0.15 || opp.simplifyRate > 0.45) tradeBias += 4;
        if (selfExposure.weightNorm > 1.8) tradeBias += 2;
      }
      tradeBias = clamp(Math.round(tradeBias), -12, 14);
    } else if (prevScore >= 100 && phase >= 6) {
      tradeBias = -10;
    }

    return {
      version: '1.5-deception',
      targetDepth,
      maxTimeMs,
      softNodes,
      hardNodes,
      contempt,
      kingAtkScale,
      tradeBias,
      phase,
      prevScore,
      sharpContext,
      opp,
      selfExposure
    };
  }

  function computeQuietPolicyMetrics(legalMoves, side, selfExposure) {
    const quietMoves = [];
    for (let i = 0; i < legalMoves.length; i += 1) {
      const m = legalMoves[i];
      if (!m.captured && !m.promotion) quietMoves.push(m);
    }
    if (quietMoves.length < 2) return null;

    const weights = selfExposure.weights;
    const logits = new Float64Array(quietMoves.length);
    let maxLogit = -Infinity;
    for (let i = 0; i < quietMoves.length; i += 1) {
      const l = dotWeights(quietFeatures(quietMoves[i], side), weights);
      logits[i] = l;
      if (l > maxLogit) maxLogit = l;
    }

    const probs = new Float64Array(quietMoves.length);
    let sum = 0;
    for (let i = 0; i < quietMoves.length; i += 1) {
      const p = Math.exp(logits[i] - maxLogit);
      probs[i] = p;
      sum += p;
    }

    let expectedLogit = 0;
    const map = new Map();
    for (let i = 0; i < quietMoves.length; i += 1) {
      const p = probs[i] / sum;
      expectedLogit += p * logits[i];
      const m = quietMoves[i];
      const key = m.from | (m.to << 6) | ((m.piece || 0) << 12);
      map.set(key, { prob: p, logit: logits[i] });
    }

    return { count: quietMoves.length, expectedLogit, map };
  }

  function armx15FullSelectFinalist(game, candidates, plan) {
    if (!candidates || candidates.length <= 1) return candidates ? candidates[0] : null;
    const best = candidates[0];
    if (Math.abs(best.score) >= 20000) return best;

    const inCheck = typeof game.in_check === 'function' ? game.in_check() : false;
    const phase = plan && Number.isFinite(plan.phase) ? plan.phase : 16;
    const selfExposure = (plan && plan.selfExposure) ? plan.selfExposure : analyzeSelfExposure(game, game.side);
    const opp = (plan && plan.opp) ? plan.opp : analyzeOpponentState(game, game.side);

    const tightContext = inCheck || phase <= 5 || Math.abs(best.score) > 120;
    const maxGapCp = tightContext ? ARMX_1_5.sharpFinalistWindowCp : ARMX_1_5.finalistWindowCp;

    if ((best.score - candidates[1].score) > maxGapCp) return best;

    let quietModel = null;
    if (!inCheck && typeof game.fastMoves === 'function') {
      try {
        quietModel = computeQuietPolicyMetrics(game.fastMoves(), game.side, selfExposure);
      } catch (_err) {
        quietModel = null;
      }
    }

    let bestCandidate = best;
    let bestComposite = -Infinity;

    const exposurePressure = clamp((selfExposure.weightNorm - 0.6) / 2.2, 0, 1);

    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i];
      if (!c) continue;
      if ((best.score - c.score) > maxGapCp) continue;

      let deceptionBonus = 0;
      const raw = c.raw;
      const isCapture = !!(raw && raw.captured);
      const isPromo = !!(raw && raw.promotion);
      const isCastle = !!(raw && (raw.flags & 12));
      const piece = raw ? (raw.piece || 0) : 0;

      if (isCastle) {
        deceptionBonus += (opp.aggression > 0.20 ? 5 : 3);
      }

      if (!tightContext && raw) {
        if (!isCapture && !isPromo && quietModel) {
          const key = raw.from | (raw.to << 6) | (piece << 12);
          const qInfo = quietModel.map.get(key);
          if (qInfo) {
            const surpriseGain = Math.log(Math.max(1e-6, quietModel.count * qInfo.prob));
            const nextQualityAvg = (selfExposure.qualitySum * ARMX_1_5.qualityDecay + surpriseGain)
              / (selfExposure.qualityWeight * ARMX_1_5.qualityDecay + 1);

            if (selfExposure.quietCount >= 1 && nextQualityAvg < ARMX_1_5.antiSurpriseFloor) {
              deceptionBonus -= 10;
            } else if (selfExposure.quietCount >= 2 && selfExposure.weightNorm > 0.75) {
              const neutralShift = clamp(quietModel.expectedLogit - qInfo.logit, -1.5, 1.5);
              deceptionBonus += neutralShift * (2.6 + 2.4 * exposurePressure) * ARMX_1_5.antiTrackingWeight;
              if (selfExposure.qualityAvg > 0.22 && surpriseGain < 0.15 && nextQualityAvg >= -0.04) {
                deceptionBonus += 2.2;
              }
            }
          }
        }

        if (selfExposure.selfMoves >= 3) {
          if (piece && piece === selfExposure.lastSelfPiece && piece === selfExposure.prevSelfPiece && !isCapture) {
            deceptionBonus -= 1.8;
          } else if (piece && piece !== selfExposure.lastSelfPiece && selfExposure.selfQuietStreak >= 2) {
            deceptionBonus += 1.6;
          }
          const isTrade = isCapture && piece > 1 && raw.captured > 1
            && Math.abs((PIECE_VALUES[piece] || 0) - (PIECE_VALUES[raw.captured] || 0)) <= 180;
          if (isTrade && (selfExposure.selfTradeStreak >= 1 || (plan && plan.tradeBias > 8))) {
            deceptionBonus -= 2.4;
          }
        }

        if (opp.confidence >= 0.4) {
          if (opp.passivity > 0.18 && !isCapture && !isPromo) {
            deceptionBonus += 1.8;
          } else if (opp.aggression > 0.25 && piece === 1 && !isCapture) {
            deceptionBonus -= 1.0;
          }
        }
      }

      const composite = c.score + deceptionBonus;
      if (composite > bestComposite) {
        bestComposite = composite;
        bestCandidate = c;
      }
    }

    return bestCandidate;
  }

  globalScope.ARMX_1_5 = ARMX_1_5;
  globalScope.ARMX_1_5_FULL = ARMX_1_5;
  globalScope.armx15PlanSearch = armx15FullPlanSearch;
  globalScope.armx15SelectFinalist = armx15FullSelectFinalist;
  globalScope.armx15AnalyzeOpponent = analyzeOpponentState;
  globalScope.armx15AnalyzeSelfExposure = analyzeSelfExposure;
  globalScope.armx15FullPlanSearch = armx15FullPlanSearch;
  globalScope.armx15FullSelectFinalist = armx15FullSelectFinalist;
  globalScope.armx15FullAnalyzeOpponent = analyzeOpponentState;
  globalScope.armx15FullAnalyzeSelfExposure = analyzeSelfExposure;
})(typeof globalThis !== 'undefined' ? globalThis : self);