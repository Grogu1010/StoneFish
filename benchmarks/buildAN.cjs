'use strict';
const fs=require('node:fs');
require('./buildAM.cjs');
const original=fs.readFileSync('glide.js','utf8');
for(const name of ['glide','brake','coast']){
 let code=original;
 function edit(a,b){if(code.split(a).length!==2)throw Error(a);code=code.replace(a,b);}
 if(name==='glide'){
  // Diagnostics only. Do not alter search policy or include the trace in match engines.
  edit('let rangeExit=false;', 'const history=[]; let rangeExit=false;');
  edit('const now = performance.now();\n        const elapsed = now - startTime;',`const now = performance.now();
        const elapsed = now - startTime;
        if(natural && completedDepth>=10)history.push([completedDepth,bestMove,prevScore,completedRootRun,Math.round(elapsed),secondBestGap,+rootInCheck,+race,+unsettled,+sharp,+exposed,lastFullDepth]);`);
  edit('rangeExit, stableTried,','history:history.concat([[completedDepth,bestMove,prevScore]]), rangeExit, stableTried,');
 }else{
  code=code.replaceAll('am-glide','an-'+name).replace('AM glide','AN '+name);
  edit('let rangeExit=false;', 'let costExit=false, rangeExit=false;');
  edit('rangeExit, stableTried,','costExit, rangeExit, stableTried,');
  edit('const curAfterProbe = performance.now();',`// Use the last completed full search if another sweep is expensive.
        // A recent reversal, score collapse or promotion threat keeps the reserve.
        const careful=rootInCheck || sharp || exposed || prevScore < -60;
        if(natural && !race && !unsettled && !replyFailures && !retreat &&
           lastFullDepth===completedDepth && game.halfmove<85 &&
           completedDepth>=(careful?${name==='brake'?16:14}:${name==='brake'?14:12}) &&
           completedRootRun>=(careful?3:2) && Math.abs(prevScore)<MATE_BOUND &&
           Math.abs(prevScore-prevPrevScore)<=(careful?14:24) &&
           elapsed>=120 && elapsed+forecastMs>=(careful?${name==='brake'?1050:590}:${name==='brake'?620:340}) &&
           memI32[rootMoveBase]===bestMove && depth+1<=targetDepth){
          const floor=prevScore-(careful?12:20);
          const cap=Math.min(hardNodeLimit,W.getNodeCount()+Math.floor(Math.min(130,(searchDeadline-performance.now())*0.22)*estNodesPerMs));
          if(cap>W.getNodeCount()+512){
            const lower=W.evalCandidate(0,depth,-floor,1-floor,cap);
            if(lower>=floor && W.getNodeCount()<cap && performance.now()<searchDeadline){
              costExit=convergenceExit=true;
              verifiedLeaderDepth=depth+1;
              break;
            }
          }
        }
        const curAfterProbe = performance.now();`);
 }
 fs.writeFileSync(name+'.js',code);
}
