'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');

// No draw penalty. A completed search must show a clear lead before any
// extra cycle checks. Never exchange a known draw for a tied alternative.
function winningSearch(score) {
  return score >= 150;
}

function build(input, output) {
  let src = fs.readFileSync(input, 'utf8');
  const hash = createHash('sha256').update(src).digest('hex');
  assert.ok(['9af1cef84db4b911093eeddbb3f7d894c944d4ad4cfae7e9abab3ea239477e5d',
    '878eeae62d96ad2f0a993d898f1861c0e5d2ceeac83a2f43ae59ff5b6b136563'].includes(hash));
  function replace(start,end,replacement) {
    const i = src.indexOf(start);
    assert.ok(i >= 0 && i === src.lastIndexOf(start), start);
    const j = src.indexOf(end,i+start.length);
    assert.ok(j > i,end);
    src = src.slice(0,i) + replacement + src.slice(j);
  }
  replace('function cycleExit(', '  const legal = new Map', winningSearch.toString()+
    '\nfunction cycleExit(game, moves, best, depth, score, probe, ready) {\n  if (!winningSearch(score)) return null;\n');
  replace('  const risk = leader.risk','  const options = [];',
    '  const risk = leader.risk || (!leader.fresh ? 3 : 0);\n  if (!risk) return null;\n');
  replace('  let tied = null;', '    const shallow = probe',`  const floor = risk === 3 ? score : 150;
  for (const {i,check} of options) {
    if (!ready()) break;
`);
  replace('    const choice = {move: moves[i]', 'function defensiveProofEligible',`    return {move:moves[i],score:full,risk,depth,check};
  }
  return null;
}
`);
  replace('      let contempt = armxPlan', '      W.orderRootMoves(phase);',
    '      W.setContempt(0);\n');
  replace('&& !recoveredMove && prevScore >= -50','        const budget = Math.floor((searchDeadline',`&& !recoveredMove && winningSearch(prevScore) && prevScore < MATE_BOUND
        && searchDeadline - performance.now() >= 40) {
`);
  src = src.replace('lastFullDepth, prevScore, -contempt, staticScore,','lastFullDepth, prevScore,');
  assert.ok(!src.includes('contempt'));
  fs.writeFileSync(output,src);
}
module.exports = {build,winningSearch};
if (require.main === module) build(...process.argv.slice(2));
