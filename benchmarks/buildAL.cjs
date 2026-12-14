'use strict';
const fs=require('node:fs');
const source=fs.readFileSync('models/dev/v6_7_ah_anchor.js','utf8');
fs.writeFileSync('anchor.js',source);
for(const name of ['steady','pulse']){
 let code=source.replaceAll('ah-anchor','al-'+name).replace('AH anchor','AL '+name);
 function edit(a,b){
   if(code.split(a).length!==2)throw Error(a);
   code=code.replace(a,b);
 }
 // Track score range across four completed full-width iterations.
 edit('let stableTried=false','const trail=[]; let rangeExit=false; let stableTried=false');
 edit('if (reducedRoot) reducedRootDepth = depth;',`if(reducedRoot || completedRootRun===0)trail.length=0;
        if(!reducedRoot){trail.push(prevScore);if(trail.length>4)trail.shift();}
        if (reducedRoot) reducedRootDepth = depth;`);
 edit('stableTried, stableExit, convergenceExit','rangeExit, stableTried, stableExit, convergenceExit');
 edit('const tradeOffer = () => {',`// Avoid an expensive final sweep only if the last four scores agree.
        // Preserve Anchor's defensive search near an exposed king and in races.
        if(natural && !retreat && !exposed && !unsettled && !race && !rootInCheck &&
           !replyFailures && game.halfmove<70 && trail.length===4 &&
           completedRootRun>=5 && lastFullDepth===completedDepth &&
           lastFullDepth>=(danger || sharp ? ${name==='steady'?16:14} : ${name==='steady'?14:12}) &&
           elapsed>=100 && elapsed+forecastMs>=${name==='steady'?550:350} &&
           Math.abs(prevScore)<MATE_BOUND && prevScore>=-90 &&
           Math.max(...trail)-Math.min(...trail)<=(danger || sharp ? 8 : 16) &&
           Math.abs(staticScore-prevScore)<130 && memI32[rootMoveBase]===bestMove){
          const floor=prevScore-8;
          const limit=Math.min(hardNodeLimit,curNodes+Math.floor(Math.min(160,Math.max(0,searchDeadline-now)*0.22)*estNodesPerMs));
          if(limit>curNodes+1024){
            const lower=W.evalCandidate(0,depth,-floor,1-floor,limit);
            if(lower>=floor && W.getNodeCount()<limit && performance.now()<searchDeadline){
              rangeExit=convergenceExit=true;
              verifiedLeaderDepth=depth+1;
              break;
            }
          }
        }
        const tradeOffer = () => {`);
 fs.writeFileSync(name+'.js',code);
}
