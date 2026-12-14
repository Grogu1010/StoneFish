'use strict';
const fs=require('node:fs');
const source=fs.readFileSync('models/dev/v6_7_ah_anchor.js','utf8');
fs.writeFileSync('anchor.js',source);
for(const name of ['shelter','tempo']){
 let code=source.replaceAll('ah-anchor','ai-'+name).replace('AH anchor','AI '+name);
 function edit(a,b){
   if(code.split(a).length!==2)throw Error(a);
   code=code.replace(a,b);
 }
 // A static material advantage alone cannot establish king safety.
 edit('&& !rootInCheck;\n      const fullMaxTimeMs','&& !rootInCheck && !exposed;\n      const fullMaxTimeMs');
 edit('const limit=Math.min(hardNodeLimit,curNodes+Math.floor(Math.min(260',`const threatened=exposed || (enemyQueen && prevScore<100) || (material.endgame && prevScore<0);
          const limit=Math.min(hardNodeLimit,curNodes+Math.floor(Math.min(260`);
 // At a vulnerable root, raise the proof depth of the leader and rivals.
 edit('const floor=prevScore-10;', 'const floor=prevScore-(threatened?5:10);');
 edit('W.evalCandidate(0,depth,-floor,1-floor,limit)', 'W.evalCandidate(0,depth+Number(threatened),-floor,1-floor,limit)');
 edit('W.evalCandidate(i,depth-1,-ceiling-1,-ceiling,limit)', 'W.evalCandidate(i,depth-1+Number(threatened),-ceiling-1,-ceiling,limit)');
 edit('verifiedLeaderDepth=depth+1;', 'verifiedLeaderDepth=depth+1+Number(threatened);');
 edit('verifiedRootDepth=depth;', 'verifiedRootDepth=depth+Number(threatened);');
 edit('depth+1<=targetDepth && !stableTried','depth+2<=targetDepth && !stableTried');
 if(name==='tempo'){
  // Restrict the faster path to quiet boards with consistent static and searched evaluations.
  edit('const decisive =',`const settled=natural && !sharp && !exposed && !race && !unsettled && !replyFailures &&
          !danger && completedRootRun>=5 && completedDepth===lastFullDepth && lastFullDepth>=13 &&
          game.halfmove<65 && prevScore>=0 && Math.abs(prevScore-prevPrevScore)<=8 &&
          Math.abs(staticScore-prevScore)<70 && Math.abs(prevScore)<MATE_BOUND;
        const decisive =`);
  edit('if (natural && rootGuard && !race && !unsettled && !replyFailures &&',`if(settled && !retreat && elapsed>100 && elapsed+forecastMs>340 && secondBestGap>=35){
          convergenceExit=forecastExit=true;
          break;
        }
        if (natural && rootGuard && !race && !unsettled && !replyFailures &&`);
 }
 fs.writeFileSync(name+'.js',code);
}
