// Stonefish_v6.2 Zero — development-only endgame search boost.
// It preserves v6.2's complete WASM/PVS/quiescence search and ARMX finalist
// verification. The only behavioural change is a larger endgame search budget;
// outside qualifying endgames it delegates to the unchanged v6.2 settings.

(function initStonefishV62Zero(globalScope) {
  'use strict';

  function inspectMaterial(game) {
    let phase = 0;
    let nonKingPieces = 0;
    const board = game.boardState;

    for (let sq = 0; sq < 64; sq += 1) {
      const piece = board[sq];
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

  function getStonefishV62ZeroMove(game) {
    if (!game) return null;
    if (typeof globalScope.getStonefishV62Move !== 'function') return null;

    const material = inspectMaterial(game);
    if (!material.endgame) {
      const move = globalScope.getStonefishV62Move(game);
      globalScope.SF62_ZERO_LAST_SEARCH = {
        endgame: false,
        delegatedToV62: true,
        phase: material.phase,
        pieces: material.nonKingPieces,
        depth: 0,
        nodes: 0,
        move: move ? move.from + move.to + (move.promotion || '') : null
      };
      return move;
    }

    // The original Zero replaced v6.2's sophisticated 15-ply endgame search
    // with a shallow JavaScript minimax. That reduced tactical accuracy.
    // Zero now uses the same proven search stack, with a substantially larger
    // endgame budget and the normal ARMX finalist verification left enabled.
    const verySmallEnding = material.nonKingPieces <= 5;
    const options = verySmallEnding
      ? {
          maxDepth: 22,
          maxTimeMs: 700,
          softNodes: 1800000,
          hardNodes: 6000000,
          useFinalist: true
        }
      : {
          maxDepth: 20,
          maxTimeMs: 500,
          softNodes: 1400000,
          hardNodes: 4800000,
          useFinalist: true
        };

    const move = globalScope.getStonefishV62Move(game, options);
    const info = globalScope.SF62_LAST_SEARCH || {};
    globalScope.SF62_ZERO_LAST_SEARCH = {
      endgame: true,
      delegatedToV62: false,
      phase: material.phase,
      pieces: material.nonKingPieces,
      depth: Number(info.depth) || 0,
      nodes: Number(info.nodes) || 0,
      ms: Number(info.ms) || 0,
      score: Number(info.score) || 0,
      maxTimeMs: options.maxTimeMs,
      move: move ? move.from + move.to + (move.promotion || '') : null
    };

    return move;
  }

  globalScope.getStonefishV62ZeroMove = getStonefishV62ZeroMove;
  globalScope.stonefishV62ZeroIsEndgame = function(game) {
    return !!game && inspectMaterial(game).endgame;
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
