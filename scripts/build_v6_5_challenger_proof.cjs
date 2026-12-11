'use strict';
// Extend the learned verification path with one bounded challenger review.
// No extra allowance, no early exit without fresh checks on every rival.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'..','models','v6_5.js');
let s=fs.readFileSync(p,'utf8');
function patch(a,b){if(s.split(a).length!==2)throw Error('Challenger proof anchor '+a);s=s.replace(a,b);}
patch('let learnedProofAttempts=0,learnedProofConfirmed=0;',
 'let learnedProofAttempts=0,learnedProofConfirmed=0;\n      let challengerAttempts=0,challengerConfirmed=0;');
patch('          let rivals = 0;\n          if (lower >= floor',
 '          let rivals = 0, challengerIndex=-1;\n          if (lower >= floor');
patch('              if (upper <= -INF || upper > threshold) break;\n              rivals++;',
 '              if (upper <= -INF) break;\n              if (upper > threshold) {challengerIndex=i;break;}\n              rivals++;');
patch('          allRivalNodes += W.getNodeCount() - startNodes;\n          if (rivals === rootLen - 1 && lower >= floor) {',
`          // The first failed rival may be a better move rather than a
          // reason to discard all verification work. Try only once, within
          // the original proof allowance, with a fresh complete review.
          let challengerWon=false;
          if(learnedProof&&challengerIndex>=1&&lower>=floor
             && W.getNodeCount()+4096<proofLimit&&searchDeadline-performance.now()>=25){
            challengerAttempts++;
            const candidateMove=memI32[rootMoveBase+challengerIndex];
            const exact=W.evalCandidate(challengerIndex,depth-1,-INF,INF,proofLimit);
            if(exact>=prevScore&&Math.abs(exact)<MATE_BOUND&&W.getNodeCount()<proofLimit){
              const cf=exact-4;
              const cb=W.evalCandidate(challengerIndex,depth-1,-cf,1-cf,proofLimit);
              let verified=0;
              if(cb>=cf&&W.getNodeCount()<proofLimit){
                for(let i=0;i<rootLen;i++){
                  if(i===challengerIndex)continue;
                  if(W.getNodeCount()>=proofLimit||performance.now()>=searchDeadline)break;
                  const upper=W.evalCandidate(i,depth-1,-cf-1,-cf,proofLimit);
                  if(upper<=-INF||upper>cf)break;
                  verified++;
                }
              }
              if(verified===rootLen-1&&cb>=cf){
                bestMove=candidateMove;prevScore=exact;rivals=verified;
                challengerConfirmed++;challengerWon=true;
              }
            }
          }
          allRivalNodes += W.getNodeCount() - startNodes;
          if (challengerWon || (rivals === rootLen - 1 && lower >= floor)) {`);
patch('        learnedProofAttempts,learnedProofConfirmed,','        learnedProofAttempts,learnedProofConfirmed,\n        challengerAttempts,challengerConfirmed,');
fs.writeFileSync(p,s);
