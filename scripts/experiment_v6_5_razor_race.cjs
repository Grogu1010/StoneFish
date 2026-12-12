'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');

// Board starts at a1. Look for an enemy passer
// that might outrun our own. Only opposing pawns determine passed status.
function advancedPasser(board, enemy) {
  for (let sq = 8; sq < 56; sq++) {
    const side = board[sq];
    if (side !== enemy || (side === 1 ? sq < 40 : sq >= 24)) continue;
    let passed = true;
    for (let ahead = sq + 8 * side; ahead >= 0 && ahead < 64; ahead += 8 * side) {
      if (board[ahead] === -side || ((sq & 7) && board[ahead-1] === -side)
          || ((sq & 7) !== 7 && board[ahead+1] === -side)) {
        passed = false;
        break;
      }
    }
    if (passed) return true;
  }
  return false;
}

function build(input, output, mode) {
  assert.ok(['race','stable','both'].includes(mode));
  let s = fs.readFileSync(input, 'utf8');
  assert.equal(createHash('sha256').update(s).digest('hex'),
    '9af1cef84db4b911093eeddbb3f7d894c944d4ad4cfae7e9abab3ea239477e5d');
  function patch(a,b) {
    assert.equal(s.split(a).length,2,a);
    s = s.replace(a,()=>b);
  }
  if (mode !== 'stable') {
    patch('function cycleReplyTarget',advancedPasser.toString()+'\nfunction cycleReplyTarget');
    patch('      let exposed = false;',`      const race = adaptive && advancedPasser(game.boardState, -game.side);
      let raceReviews = 0;
      let exposed = false;`);
    patch('const verifyLead = exposed && prevScore >= 150;',`const raceReview = race && prevScore >= -35 && prevScore < MATE_BOUND && lastFullDepth >= 9;
        if (raceReview) raceReviews++;
        const verifyLead = raceReview || (exposed && prevScore >= 150);`);
    patch('        allRivalConfirmed,','        raceReviews, allRivalConfirmed,');
  }
  if (mode !== 'race') {
    // Permit a narrow all-move verification when the incumbent has
    // survived four full iterations with little drift, even in check.
    patch('        const proofStable = defensive',`        const settled = lastFullDepth >= (sharp ? 14 : 12)
          && completedRootRun >= 4 && Math.abs(prevScore) < MATE_BOUND
          && Math.abs(prevScore - prevPrevScore) <= 10;
        const proofStable = settled || defensive`);
    patch('rootGuard && !rootInCheck && proofStable','rootGuard && (!rootInCheck || settled) && proofStable');
    patch('dominance || closeProof || tightClose || defensive)', 'dominance || closeProof || tightClose || defensive || settled)');
    patch('const floor = prevScore - (defensive ?',`const strict = defensive || (settled && (rootInCheck || prevScore < -25));
          const floor = prevScore - (strict ?`);
    patch('const threshold = floor + (defensive ?', 'const threshold = floor + (strict ?');
  }
  fs.writeFileSync(output,s);
}
module.exports = {advancedPasser,build};
if (require.main === module) build(...process.argv.slice(2));
