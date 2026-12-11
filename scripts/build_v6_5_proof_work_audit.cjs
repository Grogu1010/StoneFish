'use strict';
// Isolate the incumbent/rival proof workload without changing decisions.
// Per-candidate node counts expose immediate TT returns and other cheap
// cutoffs, expensive incumbents, aborted rival searches and confirmed proof.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'..','models','v6_5.js');
let src=fs.readFileSync(p,'utf8');
function patch(a,b){if(src.split(a).length!==2)throw Error('ProofWork anchor '+a);src=src.replace(a,b);}
patch('let learnedProofAttempts=0,learnedProofConfirmed=0;',
 'let learnedProofAttempts=0,learnedProofConfirmed=0;\n      const proofWorkAudit=[];');
patch('          const lower = W.evalCandidate(0, depth - 1, -floor, 1 - floor, proofLimit);',
 `          const entry={depth,learned:learnedProof,rootLen,prevScore,gap:secondBestGap,allowance:proofLimit-startNodes,calls:[],confirmed:false};
          proofWorkAudit.push(entry);
          const lower = W.evalCandidate(0, depth - 1, -floor, 1 - floor, proofLimit);
          entry.calls.push({index:0,nodes:W.getNodeCount()-startNodes,score:lower,threshold:floor,passed:lower>=floor});`);
patch('              const upper = W.evalCandidate(i, depth - 1, -threshold - 1, -threshold, proofLimit);',
 `              const before=W.getNodeCount();
              const upper = W.evalCandidate(i, depth - 1, -threshold - 1, -threshold, proofLimit);
              entry.calls.push({index:i,nodes:W.getNodeCount()-before,score:upper,threshold,passed:upper>-INF&&upper<=threshold});`);
patch('            if(learnedProof)learnedProofConfirmed++;','            if(learnedProof)learnedProofConfirmed++;\n            entry.confirmed=true;');
patch('        learnedProofAttempts,learnedProofConfirmed,','        learnedProofAttempts,learnedProofConfirmed,\n        proofWorkAudit,');
fs.writeFileSync(p,src);
