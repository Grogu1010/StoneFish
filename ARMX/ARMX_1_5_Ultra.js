// ARMX 1.5 Ultra: root-only adaptive search control. No native model changes.
(function(scope) {
  'use strict';
  function plan(game, phaseInfo, staticScore) {
    const history = game.historyStack || [];
    const start = Math.max(0, history.length - 24, game.armxObservationStartPly || 0);
    const side = game.side;
    let evidence = 0, forcing = 0, kingPressure = 0, trades = 0;
    for (let i = history.length - 1; i >= start; --i) {
      const state = history[i], move = state && state.move;
      if (!move || state.side === side) continue;
      const weight = history.length - i <= 6 ? 2 : 1;
      evidence += weight;
      const king = side === 1 ? state.kingW : state.kingB;
      const nearKing = Number.isInteger(king) && king >= 0 && king < 64
        && move.piece !== 6
        && Math.abs((move.to & 7) - (king & 7)) <= 2
        && Math.abs((move.to >> 3) - (king >> 3)) <= 2;
      if (nearKing) kingPressure += weight;
      if (move.captured || move.promotion || nearKing) forcing += weight;
      if (move.captured) trades += weight;
    }
    const phase = phaseInfo?.phase ?? 16;
    const endgame = phase <= 4 || (phaseInfo?.pieces ?? 20) <= 5;
    const inCheck = game.in_check();
    const confidence = Math.max(8, evidence);
    const tactical = forcing * 20 > 7 * confidence;
    const threatened = !endgame && kingPressure * 5 >= confidence;
    const sharp = inCheck || tactical || threatened;
    // In quiet positions preserve a cheap aspiration window. Use a larger
    // initial window in volatile positions to avoid repeated failed searches.
    const width = sharp ? 100 : endgame ? 55 : 45;
    const drawRecovery = staticScore <= -30 ? -12 : staticScore < 20 ? 18 : 23;
    return {
      version: '1.5-ultra',
      aspirationMin: width,
      aspirationMax: sharp ? 210 : 125,
      aspirationPad: sharp ? 55 : endgame ? 30 : 20,
      verifyClose: 24,
      // Never use selective leader-only probes in check or under king pressure.
      fullRootReview: sharp || staticScore < -150,
      // A small root gap is a poor reason to spend work verifying just one
      // move. In such positions prefer a complete iteration instead.
      probeMinGap: endgame ? 24 : trades * 3 > confidence ? 28 : 40,
      drawRecovery
    };
  }
  const conservativeDefaults = Object.freeze({"rankRoot":2,"preserveStandard":true,"staticStandard":true,"verifyClose":0,"probeMinGap":40,"probeMinFullDepth":12,"aspirationMin":90,"aspirationMax":190,"aspirationPad":35,"timePolicy":{"minDepth":11,"osc":65,"floor":-100,"fraction":0.46,"stableRoots":1,"minFullDepth":10,"winningScore":85,"winningFraction":0.3,"closeScore":85,"closeGap":24,"closeFraction":0.65,"extendUnknown":true,"extendOnFailLow":true},"selectiveGuard":{"minDepth":7,"osc":70,"floor":-100},"salvagePartial":{"minDepth":9,"margin":12},"extraReduction":1,"protectedRoots":4,"native":"standard","rivalReview":{"minDepth":10,"gap":50,"reserve":0.15,"count":4,"margin":6}});
  scope.ARMX_1_5_ULTRA = Object.freeze({version:'1.5-ultra',plan,conservativeDefaults});
})(globalThis);
