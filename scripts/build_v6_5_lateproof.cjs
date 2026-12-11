'use strict';
// Try a stricter all-rival proof when another full iteration is unlikely
// to finish. Original early proof and all default budgets remain intact.
const fs=require('node:fs'),path=require('node:path');
function patchSource(src){
 function patch(from,to){if(src.split(from).length!==2)throw Error('Anchor mismatch '+from);src=src.replace(from,to);}
 patch('const retryCloseProof = tightClose && allRivalAttempts === 1 && allRivalConfirmed === 0',
 'const lateForecast = previousIterationNodes * Math.max(1.9, Math.min(5.0, previousGrowth)) / Math.max(150, estNodesPerMs);\n        const lateProof = elapsed >= fullMaxTimeMs * 0.65 && lastFullDepth >= 14\n          && completedRootRun >= 5 && Math.abs(prevScore-prevPrevScore) <= 6\n          && Math.abs(prevScore) < MATE_BOUND && lateForecast > (searchDeadline-now)*1.5;\n        const retryCloseProof = tightClose && allRivalAttempts === 1 && allRivalConfirmed === 0');
 patch('&& elapsed >= 120 && elapsed < fullMaxTimeMs * 0.65','&& elapsed >= 120 && (elapsed < fullMaxTimeMs * 0.65 || lateProof)');
 patch('const floor = prevScore - (dominance ? 18 : tightClose ? 4 : 8);','const floor = prevScore - (lateProof ? 4 : dominance ? 18 : tightClose ? 4 : 8);');
 patch('const threshold = floor + (dominance ? -10 : tightClose ? 4 : 12);','const threshold = floor + (lateProof ? 0 : dominance ? -10 : tightClose ? 4 : 12);');
 return src;
}
if(require.main===module){const p=path.join(__dirname,'..','models','v6_5.js');fs.writeFileSync(p,patchSource(fs.readFileSync(p,'utf8')));}
module.exports={patchSource};
