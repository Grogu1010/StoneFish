'use strict';
const fs=require('node:fs');
const source=fs.readFileSync('models/dev/v6_7_ah_anchor.js','utf8');
fs.writeFileSync('anchor.js',source);
for(const name of ['cruise','glide']){
 let code=source.replaceAll('ah-anchor','am-'+name).replace('AH anchor','AM '+name);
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
        // A decisive, consistent assessment can justify stopping after
        // a completed sweep. Do not interrupt a changing leader or a pawn race.
        const clear=natural && !rootInCheck && !race && !unsettled && !replyFailures &&
          !retreat && game.halfmove<75 && Math.abs(prevScore)<MATE_BOUND &&
          prevScore>=${name==='cruise'?200:125} && staticScore>=75 &&
          completedRootRun>=4 && trail.length===4 && lastFullDepth===completedDepth &&
          Math.max(...trail)-Math.min(...trail)<=(prevScore>450?80:35) &&
          lastFullDepth>=(sharp || exposed ? 15:12) && elapsed>=80;
        if(clear && secondBestGap>=25 && !exposed){
          rangeExit=convergenceExit=true;
          break;
        }
        if(natural && !retreat && !exposed && !unsettled && !race && !rootInCheck &&
           !replyFailures && game.halfmove<70 && trail.length===4 &&
           completedRootRun>=5 && lastFullDepth===completedDepth &&
           lastFullDepth>=(danger || sharp ? ${true?16:14} : ${true?14:12}) &&
           elapsed>=100 && elapsed+forecastMs>=${true?550:350} &&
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
 // Keep the original budget when the leading move is disputed.
 edit('const verifyLead = (close',`const converting=natural && !race && !rootInCheck && !exposed && !unsettled && !replyFailures &&
          staticScore>=100 && prevScore>=${name==='cruise'?200:125} &&
          completedRootRun>=4 && Math.abs(prevScore-prevPrevScore)<22;
        const verifyLead = (close`);
 edit('const reducedRoot = !uncertain && rootGuard && lastFullDepth >= 10;',`const reducedRoot = !converting && !uncertain && rootGuard && lastFullDepth >= 10;`);

 fs.writeFileSync(name+'.js',code);
}
