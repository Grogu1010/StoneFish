/* Diagnostic matches use the same opening generator and chess implementation
   as the existing tournament. Do not change the tournament protocol. */
importScripts('./test-worker.js?v=38cc229c');

const engines = {};
function engineFor(slot, key) {
  if (!engines[slot] || engines[slot].key !== key) {
    const version = key === 'v66' ? '66' : key === 'v65' ? '65' : key === 'v64' ? '64' : null;
    if (!version) throw new Error('Unsupported diagnostic model: ' + key);
    const engine = globalThis['createStonefishV' + version + 'Engine']();
    engines[slot] = {
      key,
      move: (game, options) => engine['getStonefishV' + version + 'Move'](game, options),
      search: () => engine['SF' + version + '_LAST_SEARCH'],
      reset: () => engine['stonefishV' + version + 'ResetSearch']()
    };
  }
  return engines[slot];
}
function terminal(game) {
  if (game.in_checkmate()) return { result: game.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
  if (game.halfmove >= 100) return { result: '1/2-1/2', reason: 'fifty-move rule' };
  if (game._insufficientMaterial()) return { result: '1/2-1/2', reason: 'insufficient material' };
  if ((game.positionCounts.get(game.fastPositionKey()) || 0) >= 3) return { result: '1/2-1/2', reason: 'threefold repetition' };
  if (!game.fastMoves().length) return { result: '1/2-1/2', reason: 'stalemate' };
  return null;
}
function uci(move) { return move.from + move.to + (move.promotion || ''); }
function moveRecord(game, raw) {
  const m = game._publicMove(raw, false);
  return { from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) };
}
function playLegal(game, move) {
  const played = game.move({from: move.from, to: move.to, promotion: move.promotion || 'q'});
  if (!played) throw new Error('Illegal move: ' + uci(move) + ' at ' + game.fen());
  return played;
}
function scoreWhite(search, side) {
  return Number.isFinite(search?.score) ? Math.round(search.score * side) : null;
}
function reviewPosition(game, reviewer, nodes) {
  const end = terminal(game);
  if (end) return { score: end.result === '1/2-1/2' ? 0 : null, terminal: end.result, best: null };
  const fen = game.fen(), side = game.side;
  const best = reviewer.move(game, {nodes});
  const search = reviewer.search();
  if (game.fen() !== fen || game.side !== side) throw new Error('Reviewer changed the position');
  return {score: scoreWhite(search, side), best: best ? uci(best) : null,
    depth: search?.depth ?? null, nodes: search?.nodes ?? null};
}
function phase(ply) { return ply <= 20 ? 'early' : ply <= 60 ? 'middle' : 'late'; }
async function diagnose(data) {
  const {jobId, whiteModelKey, blackModelKey, openingIndex, varied, maxPlies, reviewNodes} = data;
  const white = engineFor('white', whiteModelKey), black = engineFor('black', blackModelKey);
  const reviewer = engineFor('reviewer', 'v65');
  white.reset(); black.reset(); reviewer.reset();
  const game = new Chess();
  if (varied) applyVariedOpening(game, openingIndex);
  const opening = game.historyStack.map(state => moveRecord(game, state.move));
  const startFen = game.fen(), moves = [];
  const oldRandom = Math.random;
  Math.random = seededRandom((0xC550000 + openingIndex * 977) >>> 0);
  let end;
  try {
    while (!(end = terminal(game)) && game.historyStack.length < maxPlies) {
      const side = game.side, color = game.turn(), model = color === 'w' ? white : black;
      const before = game.fen(), ply = game.historyStack.length + 1;
      const legalMoves = game.fastMoves().length;
      const started = performance.now();
      const choice = await model.move(game); // natural engine settings; no external time or node limit
      const ms = performance.now() - started;
      const search = model.search();
      if (!choice) throw new Error('Engine returned no move in a nonterminal position: ' + before);
      if (game.fen() !== before) throw new Error('Player changed the root position');
      const played = playLegal(game, choice);
      moves.push({ply, color, model: model.key, phase: phase(ply), move: uci(played),
        fen: before, afterFen: game.fen(), ms: Math.round(ms * 100) / 100,
        playerWhiteScore: scoreWhite(search, side), search: search ? JSON.parse(JSON.stringify(search, (_, value) => typeof value === 'bigint' ? String(value) : value)) : null,
        legalMoves, repetitionCount: game.positionCounts.get(game.fastPositionKey()) || 0,
        halfmove: game.halfmove});
      self.postMessage({jobId, progress: {stage: 'playing', ply}});
    }
  } finally { Math.random = oldRandom; }
  end = end || terminal(game) || {result: '*', reason: 'ply cap (unfinished)'};
  // Replay all moves with their real repetition history. Review separately
  // from timed play, using a third engine instance and the same node budget.
  const replay = new Chess();
  for (const m of opening) playLegal(replay, m);
  replay.armxObservationStartPly = opening.length;
  if (replay.fen() !== startFen) throw new Error('Opening replay mismatch');
  let previous = moves.length ? reviewPosition(replay, reviewer, reviewNodes) : null;
  for (let i = 0; i < moves.length; i++) {
    const record = moves[i];
    if (replay.fen() !== record.fen) throw new Error('Replay mismatch at ply ' + record.ply);
    playLegal(replay, {from:record.move.slice(0,2),to:record.move.slice(2,4),promotion:record.move[4]});
    if (replay.fen() !== record.afterFen) throw new Error('Post-move replay mismatch');
    const next = reviewPosition(replay, reviewer, reviewNodes);
    record.reviewBefore = previous;
    record.reviewAfter = next;
    const sign = record.color === 'w' ? 1 : -1;
    // Mate scores are not ordinary centipawns. Keep raw scores and flag
    // mate transitions separately rather than reporting misleading CP losses.
    const a = previous.score, b = next.score;
    record.loss = Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) < 29000 && Math.abs(b) < 29000
      ? sign * (a - b) : null;
    previous = next;
    self.postMessage({jobId, progress: {stage:'reviewing', ply:i+1, total:moves.length}});
  }
  return {jobId, white: whiteModelKey, black: blackModelKey, openingIndex, startFen,
    opening: opening.map(uci), moves, ...end, finalFen: game.fen(), reviewNodes};
}
self.onmessage = async event => {
  const data = event.data;
  try { self.postMessage({jobId:data.jobId, result:await diagnose(data)}); }
  catch (error) { self.postMessage({jobId:data.jobId, error:error.stack || String(error)}); }
};
