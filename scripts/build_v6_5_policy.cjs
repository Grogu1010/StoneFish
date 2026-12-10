'use strict';
// Generate an isolated adaptive-policy experiment, never the public model.
// Candidate A is the control. No time allowance or node limit is lowered.
const fs=require('node:fs');
const path=require('node:path');
const variant=process.argv[2];
if(!['control','early-proof','close-proof'].includes(variant))throw Error('Invalid policy: '+variant);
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

if(variant==='close-proof'){
 // The same-depth verification still covers the incumbent and all rivals.
 // Earlier close proof is stricter (4 cp regret); a failed proof cannot
 // replace a completed root search. A later retry needs two extra depths.
 replace("let allRivalAttempts = 0;","let allRivalAttempts = 0;\n      let lastAllRivalDepth = 0;\n      let tightCloseAttempts = 0;");
 replace("const proofStable = !sharp ||","const tightClose = lastFullDepth >= (sharp ? 12 : 10)\n          && completedRootRun >= 5 && prevScore >= -40 && prevScore <= 80\n          && Math.abs(prevScore-prevPrevScore) <= 8 && secondBestGap < 55;\n        const proofStable = !sharp || tightClose ||");
 replace("&& Math.abs(prevScore - prevPrevScore) <= 12;\n        if (adaptive && rootGuard && !rootInCheck && proofStable && allRivalAttempts === 0","&& Math.abs(prevScore - prevPrevScore) <= 12;\n        const retryCloseProof = tightClose && allRivalAttempts === 1 && allRivalConfirmed === 0\n          && lastFullDepth >= lastAllRivalDepth + 2;\n        if (adaptive && rootGuard && !rootInCheck && proofStable && (allRivalAttempts === 0 || retryCloseProof)");
 replace("&& Math.abs(prevScore - prevPrevScore) <= 18 && (dominance || closeProof)","&& Math.abs(prevScore - prevPrevScore) <= 18 && (dominance || closeProof || tightClose)");
 replace("allRivalAttempts++;\n          const startNodes","allRivalAttempts++;\n          lastAllRivalDepth = lastFullDepth;\n          if (tightClose && !dominance) tightCloseAttempts++;\n          const startNodes");
 replace("const floor = prevScore - (dominance ? 18 : 8);\n          const threshold = floor + (dominance ? -10 : 12);","const floor = prevScore - (dominance ? 18 : tightClose ? 4 : 8);\n          const threshold = floor + (dominance ? -10 : tightClose ? 4 : 12);");
 replace("        allRivalAttempts,","        allRivalAttempts,\n        lastAllRivalDepth,\n        tightCloseAttempts,");
}
fs.writeFileSync(model,src);
console.log('v6.5 root policy: '+variant);
