'use strict';
// Isolated adaptive search experiment on the exact screened CloseProof.
// Keep the original budget, same-depth verification and 4 cp regret.
const fs=require('node:fs');
const path=require('node:path');
function patchSource(src) {
  function patch(from,to){
    const i=src.indexOf(from);
    if(i<0||i!==src.lastIndexOf(from))throw Error('Missing or ambiguous CloseProof anchor: '+from);
    src=src.slice(0,i)+to+src.slice(i+from.length);
  }
  // Permit the existing all-rival check in a wider band of stable
  // positions. Do not broaden the bound or skip any legal alternatives.
  // The original case retains exactly its eligibility criteria.
  patch('const tightClose = lastFullDepth >= (sharp ? 12 : 10)\n          && completedRootRun >= 5 && prevScore >= -40 && prevScore <= 80\n          && Math.abs(prevScore-prevPrevScore) <= 8 && secondBestGap < 55;',
    'const originalTightClose = lastFullDepth >= (sharp ? 12 : 10)\n          && completedRootRun >= 5 && prevScore >= -40 && prevScore <= 80\n          && Math.abs(prevScore-prevPrevScore) <= 8 && secondBestGap < 55;\n        const extendedTightClose = lastFullDepth >= (sharp ? 13 : 11)\n          && completedRootRun >= 4 && prevScore >= -80 && prevScore <= 150\n          && Math.abs(prevScore-prevPrevScore) <= 6 && secondBestGap < 55;\n        const tightClose = originalTightClose || extendedTightClose;');
  // Strict dominance is retained on dominant roots. The new path
  // only expands when a normal all-rival proof is eligible.
  return src;
}
if(require.main===module){
  const file=path.join(__dirname,'..','models','v6_5.js');
  fs.writeFileSync(file,patchSource(fs.readFileSync(file,'utf8')));
}
module.exports={patchSource};
