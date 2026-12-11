'use strict';
// Optional second-occurrence checks when search reports the draw value
// despite a piece and overall material advantage. Apply after CycleExit.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [input, output] = process.argv.slice(2);
let src = fs.readFileSync(input,'utf8');
function patch(anchor, replacement) {
  assert.equal(src.split(anchor).length,2,anchor);
  src = src.replace(anchor, () => replacement);
}
patch('!leader.fresh && score >= 150','!leader.fresh && (score >= 150 || score === draw)');
patch('  const options = [];',`  if (risk === 3 && score === draw && (pieces < 3 || pieces + pawns <= 0)) return null;
  const options = [];`);
patch('if (full >= gain)', 'if (full >= Math.max(65, gain))');
patch('(prevScore >= 150 || [...game.positionCounts.values()]',
  '(prevScore >= 150 || prevScore === -contempt || [...game.positionCounts.values()]');
fs.writeFileSync(output,src);
