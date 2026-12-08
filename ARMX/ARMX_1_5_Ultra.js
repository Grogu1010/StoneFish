// ARMX 1.5 Ultra: a lightweight, root-only adaptive controller for v6.3.
// No imported chess knowledge, precomputed solutions or changes to ARMX 1.5.
// Sample recent real moves once, using no legal-move generation or history replay.
(function(scope) {
  'use strict';
  function plan(game, phaseInfo, staticScore) {
    const history = game.historyStack || [];
    const start = Math.max(0, history.length - 24, game.armxObservationStartPly || 0);
    let opponentMoves = 0, forcing = 0;
    for (let i = start; i < history.length; i++) {
      const state = history[i], move = state && state.move;
      if (!move || state.side === game.side) continue;
      opponentMoves++;
      if (move.captured || move.promotion) forcing++;
    }
    // pressure * confidence = forcing / max(6, opponentMoves).
    // Avoid division for the binary decision, and calculate diagnostics only on demand.
    const sharp = forcing * 20 > 7 * Math.max(6, opponentMoves) || game.in_check();
    // Root aspiration policy: avoid repeated failed windows in volatile
    // positions, but retain a narrower window for stable quiet positions.
    const width = sharp ? 95 : 45;
    const drawRecovery = staticScore < -65 ? -35 : 0;
    return {
      version:'1.5-ultra',
      aspirationMin:width,
      aspirationMax:sharp ? 180 : 115,
      aspirationPad:sharp ? 45 : 20,
      fullRootReview:sharp || staticScore < -150,
      drawRecovery
    };
  }
  scope.ARMX_1_5_ULTRA = Object.freeze({version:'1.5-ultra',plan});
})(globalThis);
