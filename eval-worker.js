const stonefishEvalWorkerAssetSuffix = self.location && self.location.search ? self.location.search : '';
const stonefishEvalWorkerAsset = path => \`\${path}\${stonefishEvalWorkerAssetSuffix}\`;

importScripts(
  stonefishEvalWorkerAsset('./StonefishChess.js'),
  stonefishEvalWorkerAsset('./ARMX/ARMX-preview.js'),
  stonefishEvalWorkerAsset('./ARMX/ARMX.js'),
  stonefishEvalWorkerAsset('./ARMX/ARMX_1_1.js'),
  stonefishEvalWorkerAsset('./ARMX/ARMX_1_5.js'),
  stonefishEvalWorkerAsset('./models/v6_2.js')
);

self.onmessage = event => {
  const {
    requestId,
    key,
    fen,
    positionCounts,
    historyStack,
    armxObservationStartPly
  } = event.data || {};

  try {
    const game = new Chess(fen);
    game.positionCounts = new Map(Array.isArray(positionCounts) ? positionCounts : []);
    game.historyStack = Array.isArray(historyStack) ? historyStack : [];
    game.armxObservationStartPly = Number(armxObservationStartPly) || 0;

    const staticScore = stonefishV62EvaluateRaw(game);
    globalThis.SF62_LAST_SEARCH = null;
    const started = performance.now();
    const bestMove = getStonefishV62Move(game);
    const search = globalThis.SF62_LAST_SEARCH;
    const sideToMoveScore = search && Number.isFinite(search.score)
      ? search.score
      : staticScore;

    self.postMessage({
      requestId,
      key,
      fen,
      whiteScore: Math.round(sideToMoveScore * game.side),
      source: search && Number.isFinite(search.score) ? 'search' : 'static',
      depth: search && Number.isFinite(search.depth) ? search.depth : 0,
      nodes: search && Number.isFinite(search.nodes) ? search.nodes : 0,
      ms: search && Number.isFinite(search.ms) ? search.ms : performance.now() - started,
      bestMove: bestMove ? \`\${bestMove.from}\${bestMove.to}\${bestMove.promotion || ''}\` : null
    });
  } catch (error) {
    self.postMessage({
      requestId,
      key,
      fen,
      error: error instanceof Error ? error.stack || error.message : String(error)
    });
  }
};
