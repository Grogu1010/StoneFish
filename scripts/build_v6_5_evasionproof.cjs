'use strict';
// Experimental, adaptive-only verification of a small set of legal evasions.
const fs=require('node:fs'),path=require('node:path');
function patchSource(src){
 function patch(from,to){if(src.split(from).length!==2)throw Error('Anchor mismatch '+from);src=src.replace(from,to);}
 patch('if (adaptive && rootGuard && !rootInCheck && proofStable && (allRivalAttempts === 0 || retryCloseProof)',
 `const evasionProof = rootInCheck && rootLen <= 8 && lastFullDepth >= 16
          && completedRootRun >= 5 && prevScore >= -25 && prevScore < MATE_BOUND
          && Math.abs(prevScore-prevPrevScore) <= 6;
        if (adaptive && rootGuard && (!rootInCheck || evasionProof) && proofStable && (allRivalAttempts === 0 || retryCloseProof)`);
 patch('const floor = prevScore - (dominance ? 18 : tightClose ? 4 : 8);',
 'const floor = prevScore - (evasionProof ? 4 : dominance ? 18 : tightClose ? 4 : 8);');
 patch('const threshold = floor + (dominance ? -10 : tightClose ? 4 : 12);',
 'const threshold = floor + (evasionProof ? 0 : dominance ? -10 : tightClose ? 4 : 12);');
 // No rival may exceed the freshly established incumbent lower bound.
 // Leave the search and all original fallback paths untouched.
 return src;
}
if(require.main===module){
 const file=process.argv[2]||path.join(__dirname,'..','models','v6_5.js');
 fs.writeFileSync(file,patchSource(fs.readFileSync(file,'utf8')));
}
module.exports={patchSource};
