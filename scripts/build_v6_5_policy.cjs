'use strict';
// Generate an isolated adaptive-policy experiment, never the public model.
// Candidate A is the control. No time allowance or node limit is lowered.
const fs=require('node:fs');
const path=require('node:path');
const variant=process.argv[2];
if(!['control','early-proof'].includes(variant))throw Error('Invalid policy: '+variant);
const model=path.join(__dirname,'..','models','v6_5.js');
let src=fs.readFileSync(model,'utf8');
function replace(from,to){
 if(!src.includes(from))throw Error('Policy anchor missing: '+from);
 src=src.replace(from,to);
}
if(variant==='early-proof'){
 replace('if (adaptive && rootGuard && !rootInCheck && proofStable && allRivalAttempts === 0',
 `// Only advance a proof in a quiet, stable, dominant position.
        // The incumbent AND every legal alternative still receive fresh
        // same-depth bounds. An inconclusive proof resumes normal search.
        const earlyProof = !sharp && dominance && lastFullDepth >= 8
          && completedRootRun >= 4 && secondBestGap >= 90
          && prevScore >= 100 && Math.abs(prevScore - prevPrevScore) <= 10;
        if (adaptive && rootGuard && !rootInCheck && proofStable && allRivalAttempts === 0`);
 replace('&& lastFullDepth >= 10 && completedDepth === lastFullDepth',
 '&& (lastFullDepth >= 10 || earlyProof) && completedDepth === lastFullDepth');
 replace('&& elapsed >= 120 && elapsed < fullMaxTimeMs * 0.65',
 '&& elapsed >= (earlyProof ? 20 : 120) && elapsed < fullMaxTimeMs * 0.65');
 // If the early proof fails, reserve one later attempt using the original policy.
 replace('const proofStable = !sharp ||','const proofStable = !sharp ||');
 replace('&& allRivalAttempts === 0\n          && (lastFullDepth',
 '&& (allRivalAttempts === 0 || (allRivalAttempts === 1 && lastFullDepth >= 11 && allRivalConfirmed === 0 && earlyProofTried))\n          && (lastFullDepth');
 replace('let allRivalAttempts = 0;', 'let allRivalAttempts = 0;\n      let earlyProofTried = false;');
 replace('allRivalAttempts++;','allRivalAttempts++;\n          if (lastFullDepth < 10) earlyProofTried = true;');
 replace('        allRivalAttempts,','        allRivalAttempts,\n        earlyProofTried,');
}
fs.writeFileSync(model,src);
console.log('v6.5 root policy: '+variant);
