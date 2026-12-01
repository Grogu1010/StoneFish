// ARMX 1.5 — Full per-game causal & opponent-adaptive controller for Stonefish_v6.1
// Tracks incremental per-game/per-side opponent behavior, counterfactual move residuals,
// mistake/blunder rates, dynamic search budgets, score/phase-aware contempt, and
// strict search-integrity finalist tie-breaking.

(function initARMX15Full(globalScope) {
  'use strict';

  const ARMX_1_5 = Object.freeze({
    name: 'ARMX',
    version: '1.5',
    kind: 'full-causal-adaptive-controller',
    reset: 'per-game',
    baseTargetDepthMG: 12,
    lateMGTargetDepth: 13,
    endgameTargetDepth: 15,
    baseMaxTimeMs: 155,
    criticalMaxTimeMs: 195,
    endgameMaxTimeMs: 165,
    baseSoftNodes: 220000,
    criticalSoftNodes: 310000,
    hardNodes: 780000,
    finalistWindowCp: 12,
    maxFinalists: 3,
    contemptBase: 14,
    baselineSampleLimit: 6,
    maxEvalDropNorm: 240
  });

  const ARMX_1_5_FEATURES = Object.freeze([
    'capture', 'trade', 'simplify', 'check', 'kingAttack', 'pawnPush',
    'castle', 'quiet', 'advance', 'center', 'development', 'queenMove'
  ]);
  const PIECE_VALUES = Object.freeze([0, 100, 320, 335, 505, 975, 20000]);
  const ARMX_1_5_NOTEBOOKS = new WeakMap();

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function median(values) {
    if (!values.length) return 0;
    const sorted = values.slice().sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return (sorted.length & 1) ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
  }

  function sqDist(a, b) {
    return Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
  }

  function moveFeatures(game, move) {
    const mask = new Set();
    if (!move) return mask;
    const side = game.side;
    const piece = move.piece || Math.abs(game.boardState[move.from] || 0);
    const captured = move.captured || 0;
    const pVal = PIECE_VALUES[piece] || 0;
    const cVal = PIECE_VALUES[captured] || 0;

    if (captured) mask.add('capture');
    if (captured && piece > 1 && captured > 1 && Math.abs(pVal - cVal) <= 180) mask.add('trade');
    if (captured >= 2) mask.add('simplify');
    if (piece === 1) mask.add('pawnPush');
    if (piece === 5) mask.add('queenMove');
    if (move.flags & (4 | 8)) mask.add('castle');

    const givesCheck = typeof game.fastGivesCheck === 'function' ? game.fastGivesCheck(move) : false;
    if (givesCheck) mask.add('check');

    const enemyKing = game.kingSq ? game.kingSq[-side] : -1;
    if (givesCheck || (piece !== 6 && enemyKing >= 0 && sqDist(move.to, enemyKing) <= 2)) {
      mask.add('kingAttack');
    }

    const fromRank = move.from >> 3;
    const toRank = move.to >> 3;
    const forward = side === 1 ? (toRank - fromRank) : (fromRank - toRank);
    if (forward > 0) mask.add('advance');

    const toFile = move.to & 7;
    if (toFile >= 2 && toFile <= 5 && toRank >= 2 && toRank <= 5) mask.add('center');

    const homeRank = side === 1 ? fromRank : 7 - fromRank;
    if ((piece === 2 || piece === 3) && homeRank === 0) mask.add('development');

    if (!captured && !givesCheck && !move.promotion && !(move.flags & (4 | 8))) {
      mask.add('quiet');
    }
    return mask;
  }

  function sameMove(a, b) {
    return !!a && !!b && a.from === b.from && a.to === b.to && (a.promotion || 0) === (b.promotion || 0);
  }

  function sampleAlternatives(legal, chosen, limit) {
    if (legal.length <= limit) return legal.slice();
    const sorted = legal.slice().sort((a, b) =>
      ((a.from & 63) | ((a.to & 63) << 6)) - ((b.from & 63) | ((b.to & 63) << 6))
    );
    const out = [];
    const add = m => {
      if (m && !out.some(x => sameMove(x, m))) out.push(m);
    };
    const step = Math.max(1, limit - 1);
    for (let i = 0; i < step; i += 1) {
      const idx = Math.round((i * (sorted.length - 1)) / Math.max(1, step - 1));
      add(sorted[idx]);
    }
    add(sorted.find(m => sameMove(m, chosen)));
    for (let i = 0; i < sorted.length && out.length < limit; i += 1) {
      add(sorted[i]);
    }
    return out;
  }

  function freshFeatureMap() {
    const out = Object.create(null);
    for (let i = 0; i < ARMX_1_5_FEATURES.length; i += 1) {
      out[ARMX_1_5_FEATURES[i]] = {
        opportunities: 0,
        choices: 0,
        treatedWeight: 0,
        treatedResidualSum: 0,
        controlWeight: 0,
        controlResidualSum: 0
      };
    }
    return out;
  }

  function createReplayFromGameStart(game) {
    const replay = new Chess();
    if (game && game.boardState) {
      replay.boardState = new Int8Array(game.boardState);
      replay.side = game.side;
      replay.castling = game.castling;
      replay.ep = game.ep;
      replay.halfmove = game.halfmove;
      replay.fullmove = game.fullmove;
      replay.kingSq = { 1: game.kingSq[1], '-1': game.kingSq[-1] };
      replay.historyStack = (game.historyStack || []).slice();
      replay.positionCounts = new Map(game.positionCounts);
      replay._stonefishRuntimePositionKey = null;
      while (replay.historyStack.length) replay.fastUndo();
    }
    return replay;
  }

  function newNotebook(perspective, game, observationStartPly) {
    const replay = createReplayFromGameStart(game);
    return {
      perspective,
      observationStartPly,
      processedPlies: 0,
      lastHistoryState: null,
      initialPositionKey: replay.fastPositionKey(),
      replay,
      ourMoves: 0,
      oppMoves: 0,
      oppMistakes: 0,
      oppBlunders: 0,
      oppEvalDropSum: 0,
      oppChoices: Object.create(null),
      oppOpportunities: Object.create(null),
      ourEffects: freshFeatureMap(),
      pendingOur: []
    };
  }

  function povEval(replay, perspective, evalFn) {
    if (typeof evalFn === 'function') {
      const raw = evalFn(replay);
      if (Number.isFinite(raw)) {
        return replay.side === perspective ? raw : -raw;
      }
    }
    if (typeof armxPreviewStateSnapshot === 'function') {
      return armxPreviewStateSnapshot(replay, perspective).score;
    }
    return 0;
  }

  function armx15FullResetGame(game) {
    if (game) ARMX_1_5_NOTEBOOKS.delete(game);
  }

  function armx15FullSyncNotebook(game, perspective = game.side, evalFn = null) {
    if (!game) return null;
    let perSide = ARMX_1_5_NOTEBOOKS.get(game);
    if (!perSide) {
      perSide = new Map();
      ARMX_1_5_NOTEBOOKS.set(game, perSide);
    }

    const history = game.historyStack || [];
    const observationStartPly = Math.max(0, Math.trunc(Number(game.armxObservationStartPly) || 0));
    let book = perSide.get(perspective);

    const changedHistory = book && book.processedPlies > 0
      && history[book.processedPlies - 1] !== book.lastHistoryState;
    const changedEmpty = book && !history.length
      && game.fastPositionKey() !== book.initialPositionKey;

    if (!book || history.length < book.processedPlies || changedHistory
      || changedEmpty || book.observationStartPly !== observationStartPly) {
      book = newNotebook(perspective, game, observationStartPly);
      perSide.set(perspective, book);
    }

    while (book.processedPlies < history.length) {
      const index = book.processedPlies;
      const state = history[index];
      const move = state && state.move;
      if (!move) break;

      const actor = book.replay.side;
      if (index >= observationStartPly) {
        const legal = book.replay.fastMoves();
        const chosenFeats = moveFeatures(book.replay, move);

        // Resolve any delayed causal events before applying this move
        if (book.pendingOur.length) {
          const curScore = povEval(book.replay, perspective, evalFn);
          const keep = [];
          for (let i = 0; i < book.pendingOur.length; i += 1) {
            const ev = book.pendingOur[i];
            if (index < ev.resolveAt) {
              keep.push(ev);
              continue;
            }
            const delayedRes = clamp((curScore - ev.afterScore) / ARMX_1_5.maxEvalDropNorm, -1, 1) * 0.5;
            for (let f = 0; f < ARMX_1_5_FEATURES.length; f += 1) {
              const feat = ARMX_1_5_FEATURES[f];
              if (!ev.availMask.has(feat)) continue;
              const row = book.ourEffects[feat];
              if (ev.chosenMask.has(feat)) {
                row.treatedWeight += 0.5;
                row.treatedResidualSum += delayedRes;
              } else {
                row.controlWeight += 0.5;
                row.controlResidualSum += delayedRes;
              }
            }
          }
          book.pendingOur = keep;
        }

        if (actor === -perspective) {
          book.oppMoves += 1;
          const avail = new Set();
          for (let i = 0; i < legal.length; i += 1) {
            const mf = moveFeatures(book.replay, legal[i]);
            for (const f of mf) avail.add(f);
          }
          for (const f of avail) {
            book.oppOpportunities[f] = (book.oppOpportunities[f] || 0) + 1;
          }
          for (const f of chosenFeats) {
            book.oppChoices[f] = (book.oppChoices[f] || 0) + 1;
          }

          if (legal.length > 1) {
            const sample = sampleAlternatives(legal, move, ARMX_1_5.baselineSampleLimit);
            const depthBefore = book.replay.historyStack.length;
            let bestOppScore = -Infinity;
            let chosenOppScore = NaN;
            try {
              for (let i = 0; i < sample.length; i += 1) {
                const cand = sample[i];
                book.replay.fastApply(cand);
                const oppPovScore = -povEval(book.replay, perspective, evalFn);
                if (oppPovScore > bestOppScore) bestOppScore = oppPovScore;
                if (sameMove(cand, move)) chosenOppScore = oppPovScore;
                book.replay.fastUndo();
              }
            } finally {
              while (book.replay.historyStack.length > depthBefore) book.replay.fastUndo();
            }
            if (Number.isFinite(chosenOppScore) && Number.isFinite(bestOppScore)) {
              const drop = Math.max(0, bestOppScore - chosenOppScore);
              book.oppEvalDropSum += Math.min(400, drop);
              if (drop >= 35) book.oppMistakes += 1;
              if (drop >= 110) book.oppBlunders += 1;
            }
          }
        } else if (actor === perspective) {
          book.ourMoves += 1;
          if (legal.length > 1) {
            const avail = new Set();
            for (let i = 0; i < legal.length; i += 1) {
              const mf = moveFeatures(book.replay, legal[i]);
              for (const f of mf) avail.add(f);
            }
            const sample = sampleAlternatives(legal, move, ARMX_1_5.baselineSampleLimit);
            const afterScores = [];
            let chosenAfter = NaN;
            const depthBefore = book.replay.historyStack.length;
            try {
              for (let i = 0; i < sample.length; i += 1) {
                const cand = sample[i];
                book.replay.fastApply(cand);
                const sc = povEval(book.replay, perspective, evalFn);
                afterScores.push(sc);
                if (sameMove(cand, move)) chosenAfter = sc;
                book.replay.fastUndo();
              }
            } finally {
              while (book.replay.historyStack.length > depthBefore) book.replay.fastUndo();
            }
            if (Number.isFinite(chosenAfter) && afterScores.length) {
              const baseAfter = median(afterScores);
              const res = clamp((chosenAfter - baseAfter) / ARMX_1_5.maxEvalDropNorm, -1, 1);
              for (let f = 0; f < ARMX_1_5_FEATURES.length; f += 1) {
                const feat = ARMX_1_5_FEATURES[f];
                if (!avail.has(feat)) continue;
                const row = book.ourEffects[feat];
                row.opportunities += 1;
                if (chosenFeats.has(feat)) {
                  row.choices += 1;
                  row.treatedWeight += 1;
                  row.treatedResidualSum += res;
                } else {
                  row.controlWeight += 1;
                  row.controlResidualSum += res;
                }
              }
              book.pendingOur.push({
                availMask: avail,
                chosenMask: chosenFeats,
                afterScore: chosenAfter,
                resolveAt: index + 2
              });
            }
          }
        }
      }

      book.replay.fastApply(move);
      book.processedPlies += 1;
      book.lastHistoryState = state;
    }

    return book;
  }

  function armx15FullAnalyzeOpponent(game, perspective = game.side, evalFn = null) {
    const book = armx15FullSyncNotebook(game, perspective, evalFn);
    let previewProfile = null;
    if (typeof armxPreviewSyncProfile === 'function') {
      try {
        previewProfile = armxPreviewSyncProfile(game, perspective);
      } catch (_err) {
        previewProfile = null;
      }
    }

    const oppMoves = book ? book.oppMoves : 0;
    const rate = feat => {
      const o = book ? (book.oppOpportunities[feat] || 0) : 0;
      const c = book ? (book.oppChoices[feat] || 0) : 0;
      return o > 0 ? c / o : 0;
    };

    const quietRate = oppMoves > 0 ? clamp((book.oppChoices.quiet || 0) / oppMoves, 0, 1) : 0.5;
    const captureRate = rate('capture');
    const tradeRate = rate('trade');
    const kingAttackRate = rate('kingAttack');
    const checkRate = rate('check');
    const mistakeRate = oppMoves > 0 ? clamp(book.oppMistakes / oppMoves, 0, 1) : 0;
    const blunderRate = oppMoves > 0 ? clamp(book.oppBlunders / oppMoves, 0, 1) : 0;
    const avgEvalDropCp = oppMoves > 0 ? book.oppEvalDropSum / oppMoves : 0;

    const previewSurprise = previewProfile && previewProfile.quietPolicy && previewProfile.quietPolicy.qualityWeight
      ? Math.max(0, -previewProfile.quietPolicy.qualitySum / previewProfile.quietPolicy.qualityWeight)
      : 0;
    const previewReliability = previewProfile && previewProfile.quietPolicy && previewProfile.quietPolicy.qualityWeight >= 4
      ? clamp((previewProfile.quietPolicy.qualitySum / previewProfile.quietPolicy.qualityWeight + 0.05) / 0.65, 0, 1)
      : 0;

    const confidence = clamp(oppMoves / 8, 0, 1);
    const aggression = clamp(
      (captureRate * 0.55 + kingAttackRate * 0.55 + checkRate * 0.45 - quietRate * 0.45) * confidence,
      -1, 1
    );
    const passivity = clamp(
      (quietRate * 0.85 - captureRate * 0.45 - tradeRate * 0.30 - kingAttackRate * 0.30) * confidence,
      -1, 1
    );

    return {
      notebook: book,
      previewProfile,
      oppMoves,
      confidence,
      quietRate,
      captureRate,
      tradeRate,
      kingAttackRate,
      checkRate,
      mistakeRate,
      blunderRate,
      avgEvalDropCp,
      surprise: previewSurprise,
      reliability: Math.max(confidence * 0.5, previewReliability),
      aggression,
      passivity
    };
  }

  function armx15FullPlanSearch(game, phaseInfo, lastScore, evalFn = null) {
    const perspective = game.side;
    const opp = armx15FullAnalyzeOpponent(game, perspective, evalFn);
    const phase = phaseInfo ? phaseInfo.phase : 16;
    const pieces = phaseInfo ? phaseInfo.pieces : 20;
    const prevScore = typeof lastScore === 'number' && Number.isFinite(lastScore) ? lastScore : 0;

    const inCheck = typeof game.in_check === 'function' ? game.in_check() : false;
    const closeBattle = Math.abs(prevScore) < 140;
    const sharpContext = inCheck
      || opp.surprise > 0.16
      || opp.aggression > 0.24
      || (closeBattle && opp.kingAttackRate > 0.22)
      || (closeBattle && Math.abs(prevScore) >= 35 && phase >= 6);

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

    // Score-aware, phase-aware & opponent-aware dynamic contempt
    let contempt = 0;
    if (prevScore <= -35) {
      contempt = -14;
    } else if (phase <= 3 && Math.abs(prevScore) < 25) {
      contempt = 4;
    } else if (prevScore >= 120 && phase <= 6) {
      contempt = 16;
    } else if (prevScore < 15) {
      contempt = Math.round(
        ARMX_1_5.contemptBase
        + clamp(opp.passivity, 0, 1) * 6
        + clamp(opp.mistakeRate * 1.5, 0, 1) * 4
      );
    } else {
      const oppAdj = clamp(opp.passivity, 0, 1) * 6
        + clamp(opp.mistakeRate * 1.5, 0, 1) * 4
        - clamp(opp.aggression, 0, 1) * 4;
      contempt = Math.round(ARMX_1_5.contemptBase + 6 + oppAdj);
    }

    return {
      version: '1.5',
      targetDepth,
      maxTimeMs,
      softNodes,
      hardNodes,
      contempt,
      kingAtkScale: 100,
      tradeBias: 0,
      sharpContext,
      opp
    };
  }

  function armx15FullSelectFinalist(game, candidates, plan, notebook) {
    if (!candidates || candidates.length <= 1) return candidates ? candidates[0] : null;
    const best = candidates[0];
    if (Math.abs(best.score) >= 20000) return best;
    if ((best.score - candidates[1].score) > ARMX_1_5.finalistWindowCp) return best;

    const book = notebook || (plan && plan.opp ? plan.opp.notebook : null);
    const opp = plan && plan.opp ? plan.opp : null;
    let bestCandidate = best;
    let bestComposite = best.score;

    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i];
      if (!c || c.verified === false) continue;
      if ((best.score - c.score) > ARMX_1_5.finalistWindowCp) continue;

      let bonus = 0;
      const raw = c.raw;
      if (raw) {
        if (raw.flags & 12) bonus += 4;
        const feats = moveFeatures(game, raw);

        // Causal treatment residual adjustment (bounded within +/-4 cp)
        if (book && book.ourEffects) {
          let sumRes = 0;
          let sumW = 0;
          for (const f of feats) {
            const row = book.ourEffects[f];
            if (!row || row.treatedWeight < 2 || row.controlWeight < 2) continue;
            const diff = (row.treatedResidualSum / row.treatedWeight) - (row.controlResidualSum / row.controlWeight);
            const evW = Math.min(1, Math.min(row.treatedWeight, row.controlWeight) / 5);
            sumRes += diff * evW;
            sumW += evW;
          }
          if (sumW > 0) {
            bonus += clamp((sumRes / sumW) * 8, -4, 4);
          }
        }

        // Mild opponent-adaptive tie-breaker within +/-4 cp
        if (opp && opp.confidence >= 0.4) {
          if (opp.mistakeRate >= 0.25 && (feats.has('kingAttack') || feats.has('check'))) {
            bonus += 3;
          }
          if (best.score < -40 && feats.has('trade') && !feats.has('capture')) {
            bonus -= 2;
          }
        }
      }

      bonus = clamp(bonus, -8, 8);
      const composite = c.score + bonus;
      if (composite > bestComposite) {
        bestComposite = composite;
        bestCandidate = c;
      }
    }

    return bestCandidate;
  }

  globalScope.ARMX_1_5 = ARMX_1_5;
  globalScope.armx15FullSyncNotebook = armx15FullSyncNotebook;
  globalScope.armx15FullAnalyzeOpponent = armx15FullAnalyzeOpponent;
  globalScope.armx15FullPlanSearch = armx15FullPlanSearch;
  globalScope.armx15FullSelectFinalist = armx15FullSelectFinalist;
  globalScope.armx15FullResetGame = armx15FullResetGame;
})(typeof globalThis !== 'undefined' ? globalThis : self);
