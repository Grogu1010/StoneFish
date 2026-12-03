// Stonefish_v6.2 Zero — development-only endgame specialist.
//
// Zero does not run a second, shallower search or add unverified positional
// bonuses. It gives v6.2's own WASM PVS search a larger endgame budget, so the
// same search, evaluation, move ordering, extensions and finalist verification
// have more room to resolve pawn races, rook endings and defensive resources.

(function initStonefishV62Zero(globalScope) {
  'use strict';

  function inspectMaterial(game) {
    let phase = 0;
    let nonKingPieces = 0;

    for (let square = 0; square < 64; square += 1) {
      const piece = game.boardState[square];
      if (!piece) continue;

      const type = Math.abs(piece);
      if (type === 6) continue;

      nonKingPieces += 1;
      if (type === 2 || type === 3) phase += 1;
      else if (type === 4) phase += 2;
      else if (type === 5) phase += 4;
    }

    return {
      phase,
      nonKingPieces,
      endgame: phase <= 8 && nonKingPieces <= 12
    };
  }

  function getEndgameSearchOptions(material) {
    // Fewer pieces usually mean deeper useful search per node, and king/pawn
    // endings demand accurate distant-passer and opposition calculations.
    if (material.nonKingPieces <= 5) {
      return {
        maxDepth: 22,
        maxTimeMs: 700,
        useStaticEvalForPlan: true,
        softNodes: 1800000,
        hardNodes: 6000000
      };
    }

    if (material.nonKingPieces <= 9) {
      return {
        maxDepth: 20,
        maxTimeMs: 500,
        useStaticEvalForPlan: true,
        softNodes: 1400000,
        hardNodes: 4800000
      };
    }

    return {
      maxDepth: 19,
      maxTimeMs: 350,
      useStaticEvalForPlan: true,
      softNodes: 1100000,
      hardNodes: 3600000
    };
  }

  function getStonefishV62ZeroMove(game) {
    if (!game || typeof globalScope.getStonefishV62Move !== 'function') return null;

    const material = inspectMaterial(game);
    if (!material.endgame) {
      const move = globalScope.getStonefishV62Move(game);
      const search = globalScope.SF62_LAST_SEARCH || {};

      globalScope.SF62_ZERO_LAST_SEARCH = {
        endgame: false,
        delegatedToV62: true,
        phase: material.phase,
        pieces: material.nonKingPieces,
        depth: search.depth || 0,
        nodes: search.nodes || 0,
        ms: search.ms || 0,
        move: move ? move.from + move.to + (move.promotion || '') : null
      };
      return move;
    }

    // One native search only. Passing options keeps v6.2's normal ARMX plan
    // but increases the endgame limits; v6.2 still performs finalist
    // verification unless skipFinalist is explicitly true.
    const options = getEndgameSearchOptions(material);
    const move = globalScope.getStonefishV62Move(game, options);
    const search = globalScope.SF62_LAST_SEARCH || {};

    globalScope.SF62_ZERO_LAST_SEARCH = {
      endgame: true,
      delegatedToV62: false,
      searchEngine: 'v6.2-native-pvs',
      phase: material.phase,
      pieces: material.nonKingPieces,
      depth: search.depth || 0,
      nodes: search.nodes || 0,
      ms: search.ms || 0,
      score: Number.isFinite(search.score) ? search.score : null,
      maxDepth: options.maxDepth,
      timeBudgetMs: options.maxTimeMs,
      softNodeBudget: options.softNodes,
      hardNodeBudget: options.hardNodes,
      move: move ? move.from + move.to + (move.promotion || '') : null
    };

    return move;
  }

  globalScope.getStonefishV62ZeroMove = getStonefishV62ZeroMove;
  globalScope.stonefishV62ZeroIsEndgame = function(game) {
    return !!game && inspectMaterial(game).endgame;
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
