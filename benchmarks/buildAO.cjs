'use strict';
const fs=require('node:fs');
require('./buildAM.cjs');
const original=fs.readFileSync('glide.js','utf8');
for(const name of ['glide','persist','relay']){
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
  code=code.replaceAll('am-glide','ao-'+name).replace('AM glide','AO '+name);
  edit('let rangeExit=false;', 'let costExit=false, rangeExit=false;');
  edit('rangeExit, stableTried,','costExit, rangeExit, stableTried,');
  // No probe writes to the position cache. Base the decision on completed
  // full-width iterations only, before any selective proof at this depth.
  edit('const tradeOffer = () => {',`const required=(rootInCheck || race || exposed || prevScore < -80 ? 18 :
          sharp || danger ? 16 : ${name==='persist'?16:14});
        if(natural && !retreat && !unsettled && !replyFailures && game.halfmove<82 &&
           completedDepth===lastFullDepth && completedDepth>=required &&
           completedRootRun>=6 && trail.length===4 && Math.abs(prevScore)<MATE_BOUND &&
           Math.max(...trail)-Math.min(...trail)<=(race || rootInCheck?20:40) &&
           memI32[rootMoveBase]===bestMove && elapsed>=60){
          costExit=convergenceExit=true;
          break;
        }
        const tradeOffer = () => {`);
 }
 fs.writeFileSync(name+'.js',code);
}
