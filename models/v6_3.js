// Stonefish v6.3 uses a single native search for move selection.
(function initStonefishV63(scope) {
  'use strict';

  let engine;
  scope.getStonefishV63Move = function(game, options = {}) {
    scope.SF63_LAST_SEARCH = null;
    if (!game || game.game_over()) return null;
    const started = performance.now();
    const material = scope.stonefishZeroEndings.inspectMaterial(game);
    const solved = scope.stonefishZeroEndings.probeEnding(game, material);
    if (solved) {
      scope.SF63_LAST_SEARCH = solved.search;
      return solved.move;
    }

    engine ||= scope.createStonefishV62Engine({ exactRepetition: true, verifyLeadingMove: true });
    const staticScore = engine.stonefishV62EvaluateRaw(game);
    const depth = options.depth ?? (material.endgame ? 32 : 28);
    engine.SF62_LAST_SEARCH = null;
    const move = engine.getStonefishV62Move(game, {
      maxDepth: depth,
      minimumStableDepth: depth,
      maxTimeMs: options.timeMs ?? (material.endgame ? 3600 : 4900),
      softNodes: 9000000,
      hardNodes: 12000000,
      drawRecovery: staticScore < -65 ? -35 : 0
    });
    scope.SF63_LAST_SEARCH = {
      ...engine.SF62_LAST_SEARCH,
      targetDepth: depth,
      ms: performance.now() - started
    };
    return move;
  };
})(globalThis);
