'use strict';
// Use fresh multi-iteration trend evidence for narrowly negative stable
// roots, then verify the incumbent and ALL rivals at the next depth.
// Never accept a move solely because its past trajectory is stable.
const fs=require('node:fs'),path=require('node:path');
function patchSource(src){
 function patch(from,to){if(src.split(from).length!==2)throw Error('TrendProof anchor mismatch '+from);src=src.replace(from,to);}
 patch('let allRivalAttempts = 0;','let allRivalAttempts = 0;\n      const recentFull=[];\n      let trendProofAttempts=0,trendProofConfirmed=0;');
 patch('const proofStable = !sharp || tightClose || (lastFullDepth >= 13 && completedRootRun >= 4',
 `const trendProof = sharp && !rootInCheck && lastFullDepth >= 16
          && completedDepth === lastFullDepth && completedRootRun >= 5
          && prevScore >= -150 && prevScore < -25 && recentFull.length === 3
          && recentFull.every(t=>t.move===bestMove)
          && Math.max(...recentFull.map(t=>t.score))-Math.min(...recentFull.map(t=>t.score)) <= 20
          && Math.abs(prevScore-prevPrevScore)<=12;
        const proofStable = trendProof || !sharp || tightClose || (lastFullDepth >= 13 && completedRootRun >= 4`);
 patch('(dominance || closeProof || tightClose)','(dominance || closeProof || tightClose || trendProof)');
 patch('allRivalAttempts++;','allRivalAttempts++;\n          if(trendProof)trendProofAttempts++;');
 patch('const floor = prevScore - (dominance ? 18 : tightClose ? 4 : 8);',
       'const floor = prevScore - (trendProof ? 4 : dominance ? 18 : tightClose ? 4 : 8);');
 patch('const threshold = floor + (dominance ? -10 : tightClose ? 4 : 12);',
       'const threshold = floor + (trendProof ? 0 : dominance ? -10 : tightClose ? 4 : 12);');
 patch('allRivalConfirmed++;','allRivalConfirmed++;\n            if(trendProof)trendProofConfirmed++;');
 const update='secondBestGap = iterSecondScore > -INF ? Math.max(0, iterBestScore - iterSecondScore) : 0;';
 patch(update,update+`\n        if(adaptive){if(reducedRoot)recentFull.length=0;else{recentFull.push({move:bestMove,score:prevScore});if(recentFull.length>3)recentFull.shift();}}`);
 patch('        allRivalAttempts,','        allRivalAttempts,\n        trendProofAttempts,trendProofConfirmed,');
 return src;
}
if(require.main===module){const p=path.join(__dirname,'..','models','v6_5.js');fs.writeFileSync(p,patchSource(fs.readFileSync(p,'utf8')));}
module.exports={patchSource};
