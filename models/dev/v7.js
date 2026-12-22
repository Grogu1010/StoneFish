// Browser target for the v7 candidate. Keep a private clock per engine so
// diagnostic opponents and the UI always measure real wall time.
(function(scope) {
  'use strict';
  scope.createStonefishV7Engine = function() {
    let scale = 1;
    const clock = { now: () => scope.performance.now() / scale };
    const core = scope.createStonefishV67Engine({ clock });
    return {
      get SF7_LAST_SEARCH() { return core.SF67_LAST_SEARCH; },
      stonefishV7ResetSearch: core.stonefishV67ResetSearch,
      stonefishV7EvaluateRaw: core.stonefishV67EvaluateRaw,
      getStonefishV7Move(game, options = {}) {
        scale = options.nodes === undefined && options.timeMs === undefined && options.depth === undefined ? 4.44 : 1;
        const start = scope.performance.now();
        const move = core.getStonefishV67Move(game, options);
        if (core.SF67_LAST_SEARCH) Object.assign(core.SF67_LAST_SEARCH, {
          ms: scope.performance.now() - start, armxVariant: 'v7'
        });
        return move;
      }
    };
  };
  let engine;
  scope.getStonefishV7Move = (game, options) => {
    engine ||= scope.createStonefishV7Engine();
    const move = engine.getStonefishV7Move(game, options);
    scope.SF7_LAST_SEARCH = engine.SF7_LAST_SEARCH;
    return move;
  };
  scope.stonefishV7ResetSearch = () => {
    engine?.stonefishV7ResetSearch();
    scope.SF7_LAST_SEARCH = null;
  };
})(globalThis);
