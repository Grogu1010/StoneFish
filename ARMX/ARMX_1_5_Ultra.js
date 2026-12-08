// ARMX 1.5 Ultra: a lightweight, root-only adaptive controller for v6.3.
// No imported chess knowledge, precomputed solutions or changes to ARMX 1.5.
// Sample recent real moves once, using no legal-move generation or history replay.
(function(scope) {
  'use strict';
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi,x));
  function plan(game, phaseInfo, staticScore, mode = 'balanced') {
    const history = game.historyStack || [];
    const start = Math.max(0, history.length - 24, game.armxObservationStartPly || 0);
    let opponentMoves = 0, forcing = 0, trades = 0;
    for (let i = start; i < history.length; i++) {
      const state = history[i], move = state && state.move;
      if (!move || state.side === game.side) continue;
      opponentMoves++;
      if (move.captured || move.promotion) forcing++;
      if (move.captured > 1 && move.piece > 1) trades++;
    }
    const pressure = forcing / Math.max(1, opponentMoves);
    const confidence = Math.min(1, opponentMoves / 6);
    const sharp = game.in_check() || pressure * confidence > 0.35;
    // Root aspiration policy: avoid repeated failed windows in volatile
    // positions, but retain a narrower window for stable quiet positions.
    const width = mode === 'wide' ? 100 : sharp ? 95 : 45;
    const drawRecovery = mode === 'press'
      ? (staticScore < -65 ? -35 : staticScore > 120 ? 18 : 5)
      : (staticScore < -65 ? -35 : 0);
    return {
      version:'1.5-ultra',
      aspirationMin:width,
      aspirationMax:mode === 'wide' ? 220 : sharp ? 180 : 115,
      aspirationPad:sharp ? 45 : 20,
      fullRootReview:mode === 'review' || sharp || staticScore < -150,
      drawRecovery:clamp(drawRecovery,-35,18),
      pressure, confidence, tradeRate:trades / Math.max(1,opponentMoves),
      phase:phaseInfo.phase
    };
  }
  scope.ARMX_1_5_ULTRA = Object.freeze({version:'1.5-ultra',plan});
})(globalThis);
