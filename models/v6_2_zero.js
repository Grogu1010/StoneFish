// Stonefish_v6.2 Zero — development-only endgame specialist.
// Outside qualifying endgames it delegates directly to the unchanged v6.2 engine.
// In endgames it adds a bounded, repetition-aware search with king-activity and
// passed-pawn/promotion-race terms. This is a heuristic specialist, not a tablebase.

(function initStonefishV62Zero(globalScope) {
  'use strict';

  const INF = 32000;
  const MATE = 29000;

  function inspectMaterial(game) {
    let phase = 0;
    let nonKingPieces = 0;
    let nonPawnPieces = 0;
    let whiteNonKingPieces = 0;
    let blackNonKingPieces = 0;
    const board = game.boardState;

    for (let sq = 0; sq < 64; sq += 1) {
      const piece = board[sq];
      if (!piece) continue;
      const type = Math.abs(piece);
      if (type === 6) continue;

      nonKingPieces += 1;
      if (piece > 0) whiteNonKingPieces += 1;
      else blackNonKingPieces += 1;

      if (type !== 1) nonPawnPieces += 1;
      if (type === 2 || type === 3) phase += 1;
      else if (type === 4) phase += 2;
      else if (type === 5) phase += 4;
    }

    return {
      phase,
      nonKingPieces,
      nonPawnPieces,
      whiteNonKingPieces,
      blackNonKingPieces,
      endgame: phase <= 8 && nonKingPieces <= 12
    };
  }

  function chebyshev(a, b) {
    return Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
  }

  function isPassedPawn(board, square, side) {
    const file = square & 7;
    const rank = square >> 3;
    for (let df = -1; df <= 1; df += 1) {
      const f = file + df;
      if (f < 0 || f > 7) continue;
      for (let r = rank + side; r >= 0 && r < 8; r += side) {
        if (board[r * 8 + f] === -side) return false;
      }
    }
    return true;
  }

  function endgameWhiteBonus(game, material) {
    const board = game.boardState;
    const kings = game.kingSq;
    let score = 0;

    // In simplified positions, active kings are an asset rather than a liability.
    for (const side of [1, -1]) {
      const king = kings[side];
      const file = king & 7;
      const rank = king >> 3;
      const centre = 7 - Math.abs(2 * file - 7) - Math.abs(2 * rank - 7);
      score += side * centre * 3;
    }

    for (let square = 0; square < 64; square += 1) {
      const pawn = board[square];
      if (pawn !== 1 && pawn !== -1) continue;

      const side = pawn > 0 ? 1 : -1;
      if (!isPassedPawn(board, square, side)) continue;

      const file = square & 7;
      const rank = square >> 3;
      const advance = side === 1 ? rank : 7 - rank;
      const ownKingDistance = chebyshev(kings[side], square);
      const enemyKingDistance = chebyshev(kings[-side], square);

      // Passed-pawn urgency rises sharply as the pawn approaches promotion.
      let bonus = 12 + advance * advance * 4;
      if (ownKingDistance <= 1) bonus += 22;
      else if (ownKingDistance <= 2) bonus += 14;
      else if (ownKingDistance <= 3) bonus += 6;
      if (enemyKingDistance <= 1) bonus -= 24;
      else if (enemyKingDistance <= 2) bonus -= 12;

      const promotionRank = side === 1 ? 7 : 0;
      const promotionSquare = promotionRank * 8 + file;
      const movesToPromotion = 7 - advance;
      const enemyMovesBeforePromotion = Math.max(
        0,
        movesToPromotion - (game.side === side ? 1 : 0)
      );

      let pathClear = true;
      for (let r = rank + side; r >= 0 && r < 8; r += side) {
        if (board[r * 8 + file] !== 0) {
          pathClear = false;
          break;
        }
      }

      const enemyHasOtherPieces = side === 1
        ? material.blackNonKingPieces > 0
        : material.whiteNonKingPieces > 0;

      // Only award the large "unstoppable" bonus in a pure king-and-pawn
      // race where the opposing king cannot reach the promotion square in time.
      if (pathClear && !enemyHasOtherPieces
        && chebyshev(kings[-side], promotionSquare) > enemyMovesBeforePromotion) {
        bonus += 180;
      }

      score += side * bonus;
    }

    return score;
  }

  function isDrawnPosition(game) {
    if (game.halfmove >= 100) return true;
    if (typeof game._insufficientMaterial === 'function' && game._insufficientMaterial()) return true;
    if (game.positionCounts && game.positionCounts.get(game.fastPositionKey()) >= 3) return true;
    return false;
  }

  function scorePosition(game, moves, context) {
    const raw = typeof globalScope.stonefishV62EvaluateRaw === 'function'
      ? globalScope.stonefishV62EvaluateRaw(game)
      : 0;
    const material = inspectMaterial(game);
    let whiteScore = raw + endgameWhiteBonus(game, material);
    let sideScore = game.side === 1 ? whiteScore : -whiteScore;

    // When behind, retain checking resources: they are often the route to a
    // perpetual check or a repetition draw. The search still verifies replies.
    if (context.drawMode && sideScore < -100 && moves.length) {
      let checks = 0;
      for (let i = 0; i < moves.length && i < 18; i += 1) {
        if (game.fastGivesCheck(moves[i])) checks += 1;
      }
      sideScore += Math.min(24, checks * 4);
    }

    return sideScore;
  }

  function sameMove(a, b) {
    if (!a || !b) return false;
    const ar = a._raw || a;
    const br = b._raw || b;
    return ar.from === br.from && ar.to === br.to
      && (ar.promotion || 0) === (br.promotion || 0);
  }

  function orderMoves(game, moves, preferredMove, drawMode) {
    return moves.map((move, index) => {
      let priority = 0;
      if (preferredMove && sameMove(move, preferredMove)) priority += 1000000;
      if (move.promotion) priority += 30000 + move.promotion * 100;
      if (move.captured) priority += 12000 + move.captured * 100 - move.piece * 10;
      if (game.fastGivesCheck(move)) priority += drawMode ? 10000 : 2500;
      return { move, index, priority };
    }).sort((a, b) => b.priority - a.priority || a.index - b.index).map(entry => entry.move);
  }

  function negamax(game, depth, alpha, beta, ply, context) {
    context.nodes += 1;
    if (context.nodes >= context.nodeBudget || performance.now() >= context.deadline) {
      context.aborted = true;
      return scorePosition(game, [], context);
    }

    let moves = game.fastMoves();
    if (!moves.length) return game.in_check() ? -MATE + ply : 0;
    if (isDrawnPosition(game)) return 0;

    const inCheck = game.in_check();
    if (depth <= 0 && !inCheck) return scorePosition(game, moves, context);
    if (depth <= 0 && ply >= context.maxDepth + 2) return scorePosition(game, moves, context);
    if (depth <= 0 && inCheck) depth = 1;

    moves = orderMoves(game, moves, null, context.drawMode);
    let bestScore = -INF;

    for (const move of moves) {
      game._applyRaw(move, true);
      let score;
      try {
        score = -negamax(game, depth - 1, -beta, -alpha, ply + 1, context);
      } finally {
        game._undoRaw();
      }

      if (context.aborted) break;
      if (score > bestScore) bestScore = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }

    return bestScore === -INF ? scorePosition(game, moves, context) : bestScore;
  }

  function getStonefishV62ZeroMove(game) {
    if (!game) return null;
    if (typeof globalScope.getStonefishV62Move !== 'function') return null;

    const material = inspectMaterial(game);
    const baseMove = globalScope.getStonefishV62Move(game);

    if (!material.endgame || !baseMove) {
      globalScope.SF62_ZERO_LAST_SEARCH = {
        endgame: false,
        delegatedToV62: true,
        phase: material.phase,
        pieces: material.nonKingPieces,
        depth: 0,
        nodes: 0,
        move: baseMove ? baseMove.from + baseMove.to + (baseMove.promotion || '') : null
      };
      return baseMove;
    }

    const rootMoves = game.fastMoves();
    if (rootMoves.length <= 1) return baseMove;

    const rootEval = (typeof globalScope.stonefishV62EvaluateRaw === 'function'
      ? globalScope.stonefishV62EvaluateRaw(game)
      : 0) * game.side;
    const drawMode = rootEval < -120;
    const verySmallEnding = material.nonKingPieces <= 6;
    const nodeBudget = (verySmallEnding ? 15000 : 8500) + (drawMode ? 5000 : 0);
    const timeBudgetMs = (verySmallEnding ? 105 : 78) + (drawMode ? 35 : 0);
    const maxDepth = verySmallEnding ? 7 : 6;
    const context = {
      nodes: 0,
      nodeBudget,
      deadline: performance.now() + timeBudgetMs,
      maxDepth,
      drawMode,
      aborted: false
    };

    const orderedRoot = orderMoves(game, rootMoves, baseMove, drawMode);
    let chosenMove = baseMove._raw
      ? baseMove._raw
      : rootMoves.find(move => sameMove(move, baseMove)) || orderedRoot[0];
    let completedDepth = 0;

    // Keep the v6.2 choice as the safe fallback. Only replace it with a move
    // from a fully completed endgame search iteration.
    for (let depth = 2; depth <= maxDepth; depth += 1) {
      let iterationBest = null;
      let iterationBestScore = -INF;
      let alpha = -INF;

      for (const move of orderedRoot) {
        game._applyRaw(move, true);
        let score;
        try {
          score = -negamax(game, depth - 1, -INF, -alpha, 1, context);
        } finally {
          game._undoRaw();
        }

        if (context.aborted) break;
        if (score > iterationBestScore) {
          iterationBestScore = score;
          iterationBest = move;
        }
        if (score > alpha) alpha = score;
      }

      if (context.aborted || !iterationBest) break;
      chosenMove = iterationBest;
      completedDepth = depth;
    }

    const result = chosenMove === baseMove._raw || sameMove(chosenMove, baseMove)
      ? baseMove
      : game._publicMove(chosenMove, false);

    globalScope.SF62_ZERO_LAST_SEARCH = {
      endgame: true,
      delegatedToV62: false,
      phase: material.phase,
      pieces: material.nonKingPieces,
      rootScore: rootEval,
      drawMode,
      depth: completedDepth,
      nodes: context.nodes,
      budget: nodeBudget,
      move: result ? result.from + result.to + (result.promotion || '') : null,
      baseMove: baseMove.from + baseMove.to + (baseMove.promotion || '')
    };

    return result;
  }

  globalScope.getStonefishV62ZeroMove = getStonefishV62ZeroMove;
  globalScope.stonefishV62ZeroIsEndgame = function(game) {
    return !!game && inspectMaterial(game).endgame;
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
