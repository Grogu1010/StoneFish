'use strict';
// Isolated speed experiment on the exact screened CloseProof artifact.
// Preserve native search budgets, fixed-work behavior and all-rival coverage.
const fs=require('node:fs');
const path=require('node:path');
function patchSource(src) {
  function patch(from,to){
    const i=src.indexOf(from);
    if(i<0||i!==src.lastIndexOf(from))throw Error('Missing or ambiguous anchor: '+from);
    src=src.slice(0,i)+to+src.slice(i+from.length);
  }
  // Stable advantageous positions can have several equally strong moves.
  // Requiring the leader to beat every rival by 10 cp can waste a full
  // search in such positions. Keep a fresh, tight 4 cp regret certificate.
  patch('const dominance = prevScore >= 20 && secondBestGap >= 30;',
    'const dominance = prevScore >= 20 && secondBestGap >= 30;\n        const winningPlateau = dominance && prevScore >= 100 && prevScore < MATE_BOUND\n          && secondBestGap < 90 && completedRootRun >= 5\n          && lastFullDepth >= (sharp ? 14 : 12) && Math.abs(prevScore-prevPrevScore) <= 8;');
  patch('const retryCloseProof = tightClose && allRivalAttempts === 1',
    'const retryCloseProof = (tightClose || winningPlateau) && allRivalAttempts === 1');
  patch('const floor = prevScore - (dominance ? 18 : tightClose ? 4 : 8);',
    'const floor = prevScore - (winningPlateau ? 8 : dominance ? 18 : tightClose ? 4 : 8);');
  patch('const threshold = floor + (dominance ? -10 : tightClose ? 4 : 12);',
    'const threshold = floor + (winningPlateau ? 4 : dominance ? -10 : tightClose ? 4 : 12);');
  patch('boundedRegretExits += Number(!dominance);',
    'boundedRegretExits += Number(!dominance || winningPlateau);');
  return src;
}
if(require.main===module) {
  const file=path.join(__dirname,'..','models','v6_5.js');
  fs.writeFileSync(file,patchSource(fs.readFileSync(file,'utf8')));
}
module.exports={patchSource};
