'use strict';
// A failed zero-window rival check need not mean a large regret.
// After a strict learned verification fails on a rival, allow at most
// four centipawns of selective-search regret. Re-search the failed rival
// and require every remaining rival to pass the relaxed threshold.
// Previously verified rivals passed a stronger bound. Original proof
// allowance, incumbent lower bound, deadline and fallback stay unchanged.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'..','models','v6_5.js');let src=fs.readFileSync(p,'utf8');
function patch(a,b){if(src.split(a).length!==2)throw Error('ProofTolerance anchor '+a);src=src.replace(a,b);}
patch('let learnedProofAttempts=0,learnedProofConfirmed=0;',
 'let learnedProofAttempts=0,learnedProofConfirmed=0;\n      let toleranceAttempts=0,toleranceConfirmed=0;');
patch('          const threshold = floor + (learnedProof ? 0 : dominance ? -10 : tightClose ? 4 : 12);',
 '          let threshold = floor + (learnedProof ? 0 : dominance ? -10 : tightClose ? 4 : 12);\n          let relaxed=false;');
patch('              const upper = W.evalCandidate(i, depth - 1, -threshold - 1, -threshold, proofLimit);\n              if (upper <= -INF || upper > threshold) break;',
`              let upper = W.evalCandidate(i, depth - 1, -threshold - 1, -threshold, proofLimit);
              if(learnedProof&&!relaxed&&upper>-INF&&upper>threshold
                &&upper<=floor+4&&W.getNodeCount()<proofLimit&&performance.now()<searchDeadline){
                toleranceAttempts++;relaxed=true;threshold=floor+4;
                upper=W.evalCandidate(i,depth-1,-threshold-1,-threshold,proofLimit);
              }
              if (upper <= -INF || upper > threshold) break;`);
patch('            if(learnedProof)learnedProofConfirmed++;','            if(learnedProof)learnedProofConfirmed++;\n            if(relaxed)toleranceConfirmed++;');
patch('        learnedProofAttempts,learnedProofConfirmed,','        learnedProofAttempts,learnedProofConfirmed,\n        toleranceAttempts,toleranceConfirmed,');
fs.writeFileSync(p,src);
