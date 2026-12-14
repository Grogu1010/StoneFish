'use strict';
const fs=require('node:fs');
const src=fs.readFileSync('models/dev/v6_7_af_challenge.js','utf8');
fs.writeFileSync('challenge.js',src);
for(const name of ['stride','anchor','blend']){
 const marker='        // Do not extrapolate through tactical roots';
 if(src.split(marker).length!==2)throw Error('Missing insertion point');
 const probe=`
        // Test the incumbent against a deeper reply after a stable run.
        // Use bounds from completed searches only. Resume full search on failure.
        if (natural && rootGuard && !race && !unsettled && !replyFailures &&
            !rootInCheck && !retreat && game.halfmove<70 && completedDepth===lastFullDepth &&
            lastFullDepth >= (danger || exposed || sharp ? 15 : 13) &&
            completedRootRun>=5 && Math.abs(prevScore-prevPrevScore)<=10 &&
            Math.abs(prevScore)<MATE_BOUND && memI32[rootMoveBase]===bestMove &&
            elapsed>=100 && now+100<searchDeadline && depth+1<=targetDepth && !stableTried) {
          stableTried=true;
          const limit=Math.min(hardNodeLimit,curNodes+Math.floor(Math.min(260,(searchDeadline-now)*0.25)*estNodesPerMs));
          const ready=()=>W.getNodeCount()<limit && performance.now()<searchDeadline;
          const floor=prevScore-10;
          const lower=W.evalCandidate(0,depth,-floor,1-floor,limit);
          if(ready() && lower>=floor){
            const ceiling=floor+(danger || sharp || exposed ? 0 : 6);
            let i=1;
            for(;i<rootLen && ready();i++){
              const upper=W.evalCandidate(i,depth-1,-ceiling-1,-ceiling,limit);
              if(upper<=-INF || upper>ceiling)break;
            }
            if(i===rootLen && ready()){
              stableExit=convergenceExit=true;
              verifiedLeaderDepth=depth+1;
              verifiedRootDepth=depth;
              verifiedRivals+=rootLen-1;
              break;
            }
          }else if(ready() && lower>-INF){
            unstableUntil=Math.max(unstableUntil,depth+2);
          }
        }
`;
 const table=s=>s.split('\n').find(l=>l.includes('const correction =')).trim().split(' = ')[1].slice(0,-1);
 const baseline=JSON.parse(table(fs.readFileSync('models/v6_6.js','utf8')));
 const current=JSON.parse(table(src));
 if(current.length!==384 || baseline.length!==384)throw Error('Unexpected PST');
 // Preserve the opening and middlegame correction. Let the native phase
 // interpolation bring in the older evaluation as the board clears.
 const mix=name==='anchor'?1:name==='blend'?0.5:0;
 const weights=current.map((x,i)=>i<192?x:Math.round(x*(1-mix)+baseline[i]*mix));
 const out=src.replace(table(src),JSON.stringify(weights)).replaceAll('af-challenge','ah-'+name).replace('AF challenge','AH '+name)
  .replace('let convergenceExit = false;', 'let stableTried=false, stableExit=false, convergenceExit=false;')
  .replace('convergenceExit, race, reversal','stableTried, stableExit, convergenceExit, race, reversal')
  .replace(marker,probe+marker);
 fs.writeFileSync(name+'.js',out);
}
