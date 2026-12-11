'use strict';
// Usage: node scripts/experiment_v6_5_cycle_exit.cjs parent.js candidate.js
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [input, output] = process.argv.slice(2);
let src = require.main === module ? fs.readFileSync(input, "utf8") : "";
function patch(anchor, replacement) {
  assert.equal(src.split(anchor).length, 2, 'Expected a unique anchor: ' + anchor);
  src = src.replace(anchor, () => replacement);
}

// Inspect the caller's actual move history. No search or static scores are
// changed. Reject alternatives that let the opponent draw on the next turn.
function classifyCycle(game, raw) {
  game._applyRaw(raw, false);
  try {
    const prior = game.positionCounts.get(game.fastPositionKey()) || 0;
    if (prior >= 2) return {risk: 2};
    const check = game.in_check();
    const replies = game.fastMoves();
    for (const reply of replies) {
      game._applyRaw(reply, false);
      try {
        if ((game.positionCounts.get(game.fastPositionKey()) || 0) >= 2) return {risk: 1};
      } finally { game._undoRaw(); }
    }
    return {risk: 0, fresh: !prior, check, replies: replies.length};
  } finally { game._undoRaw(); }
}

function cycleExit(game, moves, best, depth, score, draw, staticScore, probe, ready) {
  const legal = new Map(game.fastMoves().map(m =>
    [m.from | (m.to << 6) | ((m.promotion || 0) << 18), m]));
  const raw = m => legal.get(m & (4095 | (7 << 18)));
  const leader = classifyCycle(game, raw(best));
  const risk = leader.risk || (!leader.fresh && score >= 150 ? 3 : 0);
  if (!risk) return null;

  // An extra piece can compensate for a pawn deficit. Only in that case
  // consider a fresh move tied with a repetition. Require
  // the draw floor at two consecutive depths. Other moves need a clear gain.
  let pieces = 0, pawns = 0;
  for (const p of game.boardState) {
    pieces += Math.sign(p) * game.side * [0, 0, 3, 3, 5, 9, 0][Math.abs(p)];
    if (Math.abs(p) === 1) pawns += Math.sign(p) * game.side;
  }
  const options = [];
  for (let i = 0; i < moves.length && ready(); i++) {
    if (moves[i] === best) continue;
    const move = raw(moves[i]);
    const info = classifyCycle(game, move);
    if (info.risk || !info.fresh || !info.replies) continue;
    options.push({i, check: info.check});
  }
  options.sort((a,b) => Number(b.check) - Number(a.check) || a.i - b.i);
  let tied = null;
  for (const {i,check} of options) {
    if (!ready()) break;
    const tie = staticScore >= -200 && pieces >= 3 && pieces + pawns > 0
      && score === draw && depth >= 12;
    // A legal draw reply caps the incumbent even if a stale search
    // reports a large advantage. A second occurrence has no such cap.
    const gain = risk === 3 ? score : 65;
    const floor = tie ? draw : gain;
    const shallow = probe(i, depth - 1, floor);
    if (shallow < floor || !ready()) continue;
    const full = probe(i, depth, floor);
    if (full < floor) continue;
    const choice = {move: moves[i], score: full, risk, depth, check};
    if (full >= gain) return choice;
    if (tie && (!tied || (tied.check && !check))) tied = choice;
  }
  return tied;
}

module.exports = {classifyCycle, cycleExit};
if (require.main === module) {
patch('  const M_BOARD = 0x0000;', classifyCycle.toString() + '\n' + cycleExit.toString() + '\n  const M_BOARD = 0x0000;');
patch('      const hitsAfter = W.getEvalHits();', `      let escape = null;
      if (adaptive && options.depth === undefined && game.halfmove >= 3
        && lastFullDepth >= 8 && !recoveredMove && prevScore >= -50 && Math.abs(prevScore) < MATE_BOUND
        && searchDeadline - performance.now() >= 40
        && (prevScore >= 150 || [...game.positionCounts.values()].some(n => n >= 2))) {
        const budget = Math.floor((searchDeadline - performance.now()) * estNodesPerMs * 0.65);
        const limit = Math.min(hardNodeLimit, W.getNodeCount() + budget);
        const moves = Array.from(memI32.subarray(rootMoveBase, rootMoveBase + rootLen));
        escape = cycleExit(game, moves, bestMove, lastFullDepth, prevScore, -contempt, staticScore,
          (i, d, floor) => W.evalCandidate(i, d - 1, -INF, 1 - floor, limit),
          () => performance.now() + 5 < searchDeadline && W.getNodeCount() < limit);
        if (escape) {
          bestMove = escape.move;
          prevScore = escape.score;
          convergenceExit = false;
          verifiedLeaderDepth = verifiedRootDepth = verifiedRivals = 0;
        }
      }
      const hitsAfter = W.getEvalHits();`);
patch('        sharpContext: sharp,', '        escape,\n        sharpContext: sharp,');
fs.writeFileSync(output, src);
}
