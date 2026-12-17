'use strict';
const fs = require('node:fs');
require('./buildR.cjs');
let src = fs.readFileSync('rapid.js','utf8');
function change(anchor, value) {
  if (src.split(anchor).length !== 2) throw Error('Unexpected Rapid source: ' + anchor);
  src = src.replace(anchor,value);
}
change('let recovery=false;', 'let recovery=false, refutation=false;');
change('const pace=0.46;', 'const pace=0.43;');
// Recover from a deep fail-low once per turn. A failed window is
// evidence of danger, never an exact score or a reason to switch moves.
const start = 'if (iterBestScore <= alpha && alpha > -INF) {';
change(start, start + `
            if (natural && !fixedWork && !refutation && !largeEdge &&
                depth >= 12 && Math.abs(prevScore) < 220 &&
                (prevScore - iterBestScore >= 35 || aspirationFailures > 0)) {
              refutation = recovery = true;
              const extra = Math.min(240, fullMaxTimeMs * 0.65);
              fullMaxTimeMs += extra;
              maxTimeMs = fullMaxTimeMs;
              searchDeadline = startTime + maxTimeMs;
              unstableUntil = Math.max(unstableUntil, depth + 2);
            }`);
// Avoid extending for an unrelated blocked pawn when our own passer
// was the one that triggered the race detector.
change('(p>0?i>>3:7-(i>>3))>=5);',`(p>0?i>>3:7-(i>>3))>=5 &&
         !game.boardState[i+8*p]);`);
change('startingDepth, recovery, runner,','startingDepth, recovery, refutation, runner,');
src=src.replaceAll('ultra-v67-r-rapid','ultra-v67-ay-rebound').replace('v6.7 R rapid','v6.7 AY Rebound');
fs.writeFileSync('v6_7.js',src);
