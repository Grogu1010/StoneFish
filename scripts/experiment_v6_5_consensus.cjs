'use strict';
// Apply to a freshly built CloseProof model in a disposable checkout.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [input, output] = process.argv.slice(2);
let source = fs.readFileSync(input, 'utf8');
function patch(anchor, replacement) {
  assert.equal(source.split(anchor).length, 2, 'Expected one occurrence of ' + anchor);
  source = source.replace(anchor, () => replacement);
}
patch('let tightCloseAttempts = 0;', `let tightCloseAttempts = 0;
      let consensusExit = false;
      const rootWindow = [];
      const repeatedHistory = game.halfmove >= 4 && game.positionCounts.get(game.fastPositionKey()) >= 2;`);
patch('        if (Math.abs(prevScore) > MATE_BOUND) break;', `        if (Math.abs(prevScore) > MATE_BOUND) break;
        // Count only completed unrestricted iterations. In particular, a
        // reduced sweep cannot contribute a vote or bridge two streaks.
        if (adaptive && rootGuard && !repeatedHistory && !reducedRoot) {
          rootWindow.push({move: bestMove, score: prevScore});
          if (rootWindow.length > 5) rootWindow.shift();
          if (rootWindow.length === 5 && depth >= (material.endgame ? 13 : 11)) {
            const scores = rootWindow.map(r => r.score);
            const range = Math.max(...scores) - Math.min(...scores);
            const votes = rootWindow.filter(r => r.move === bestMove).length;
            const risky = rootInCheck || sharp || prevScore < -60;
            const stable = votes >= (risky ? 5 : 4) && completedRootRun >= 2;
            const quiet = range <= (risky ? 28 : 40)
              && Math.abs(prevScore - prevPrevScore) <= (risky ? 12 : 20);
            if (stable && quiet && (!risky || depth >= 13)) {
              consensusExit = true;
              convergenceExit = true;
              break;
            }
          }
        } else rootWindow.length = 0;`);
patch('        tightCloseAttempts,', '        tightCloseAttempts,\n        consensusExit,');
fs.writeFileSync(output, source);
