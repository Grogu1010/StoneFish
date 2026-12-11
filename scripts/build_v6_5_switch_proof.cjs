'use strict';
// Verify the current leader against every rival even when two near-equal
// leaders alternate across stable full-root iterations. No time reduction.
const fs=require('node:fs'),path=require('node:path');
function patchSource(src){
 function patch(a,b){if(src.split(a).length!==2)throw Error('SwitchProof anchor '+a);src=src.replace(a,b);}
 patch('let allRivalAttempts = 0;','let allRivalAttempts = 0;\n      const recentFull=[];\n      let switchProofAttempts=0,switchProofConfirmed=0;');
 patch('const proofStable = !sharp || tightClose ||',`const switchProof = !rootInCheck && phase>=7 && lastFullDepth >= (sharp?14:12)
          && completedDepth===lastFullDepth && recentFull.length===4
          && recentFull[3].move===bestMove && new Set(recentFull.map(t=>t.move)).size===2
          && prevScore>=-25 && prevScore<=150 && secondBestGap<55
          && Math.max(...recentFull.map(t=>t.score))-Math.min(...recentFull.map(t=>t.score))<=8;
        const proofStable = switchProof || !sharp || tightClose ||`);
 patch('&& depth <= targetDepth && bestMove === prevBestMove','&& depth <= targetDepth && (bestMove === prevBestMove || switchProof)');
 patch('&& completedRootRun >= 3 && prevScore < MATE_BOUND','&& (completedRootRun >= 3 || switchProof) && prevScore < MATE_BOUND');
 patch('(dominance || closeProof || tightClose)','(dominance || closeProof || tightClose || switchProof)');
 patch('allRivalAttempts++;','allRivalAttempts++;\n          if(switchProof)switchProofAttempts++;');
 patch('const floor = prevScore - (dominance ? 18 : tightClose ? 4 : 8);','const floor = prevScore - (switchProof ? 4 : dominance ? 18 : tightClose ? 4 : 8);');
 patch('const threshold = floor + (dominance ? -10 : tightClose ? 4 : 12);','const threshold = floor + (switchProof ? 0 : dominance ? -10 : tightClose ? 4 : 12);');
 patch('allRivalConfirmed++;','allRivalConfirmed++;\n            if(switchProof)switchProofConfirmed++;');
 const a='secondBestGap = iterSecondScore > -INF ? Math.max(0, iterBestScore - iterSecondScore) : 0;';
 patch(a,a+'\n        if(adaptive){if(reducedRoot)recentFull.length=0;else{recentFull.push({move:bestMove,score:prevScore});if(recentFull.length>4)recentFull.shift();}}');
 patch('        allRivalAttempts,','        allRivalAttempts,\n        switchProofAttempts,switchProofConfirmed,');
 return src;
}
if(require.main===module){const p=path.join(__dirname,'..','models','v6_5.js');fs.writeFileSync(p,patchSource(fs.readFileSync(p,'utf8')));}
module.exports={patchSource};
