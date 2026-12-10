// Raw-file fallback for static-only hosting. The Express server serves the
// same dependencies in one response, avoiding worker import network failures.
if (!globalThis.__stonefishBundledWorker) {
  const suffix = self.location && self.location.search ? self.location.search : '';
  const assets = ["StonefishChess.js","ARMX/ARMX-preview.js","ARMX/ARMX.js","ARMX/ARMX_1_1.js","ARMX/ARMX_1_5.js","ARMX/ARMX_1_5_Ultra.js","models/v6_2.js","models/v6_2_zero.js","models/v6_3.js","models/v6_4.js"];
  for (const asset of assets) importScripts('./'+asset+suffix);
}
// END WORKER IMPORTS

let evaluationQueue = Promise.resolve();
self.onmessage = event => {
  evaluationQueue = evaluationQueue.then(() => evaluate(event.data));
  return evaluationQueue;
};

async function evaluate(data) {
  const {
    requestId,
    key,
    fen,
    initialFen,
    positionCounts,
    historyStack,
    armxObservationStartPly
  } = data || {};

  try {
    const game = new Chess(fen);
    game.initialFen = initialFen || null;
    game.positionCounts = new Map(Array.isArray(positionCounts) ? positionCounts : []);
    game.historyStack = Array.isArray(historyStack) ? historyStack : [];
    game.armxObservationStartPly = Number(armxObservationStartPly) || 0;

    // Capture the root side before running any mutable search.
    const rootSide = game.side;
    const staticScore = stonefishV64EvaluateRaw(game);
    globalThis.SF64_LAST_SEARCH = null;
    const started = performance.now();
    const bestMove = getStonefishV64Move(game);
    const search = globalThis.SF64_LAST_SEARCH;
    if (game.side !== rootSide || game.fen() !== fen) throw new Error('Evaluation search changed the root position');
    const score = search?.score;
    const sideToMoveScore = Number.isFinite(score)
      ? score
      : staticScore;

    self.postMessage({
      requestId,
      key,
      fen,
      whiteScore: Math.round(sideToMoveScore * rootSide),
      rootSide,
      source: Number.isFinite(score) ? 'search' : 'static',
      depth: search && Number.isFinite(search.depth) ? search.depth : 0,
      nodes: search && Number.isFinite(search.nodes) ? search.nodes : 0,
      ms: search && Number.isFinite(search.ms) ? search.ms : performance.now() - started,
      bestMove: bestMove ? `${bestMove.from}${bestMove.to}${bestMove.promotion || ''}` : null
    });
  } catch (error) {
    self.postMessage({
      requestId,
      key,
      fen,
      error: error instanceof Error ? error.stack || error.message : String(error)
    });
  }}
