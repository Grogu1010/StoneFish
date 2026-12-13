'use strict';
const fs=require('node:fs');
const base=fs.readFileSync('models/dev/v6_7_c.js','utf8');
const trained=fs.readFileSync('trained.js','utf8');
for(const [name,source] of Object.entries({control:base,learned:trained})){
 let code=source;
 function edit(a,b){
  if(code.split(a).length!==2)throw Error(a);
  code=code.replace(a,b);
 }
 // Spend the saved effort on uncertain middlegames, checks and races.
 edit('const largeEdge =',`const recurring=natural && (game.positionCounts.get(game.fastPositionKey())||0)>1;
      const developing=material.queens===2 && material.phase>=19;
      const contested=natural && Math.abs(staticScore)<200 && (exposed || sharp || recurring || developing);
      const largeEdge =`);
 edit('const verifyLead = unsettled', 'const verifyLead = (contested && lastFullDepth<17) || (recurring && lastFullDepth<20) || unsettled');
 edit('const tightClose = lastFullDepth',`// No clock forecast for close endgames with promotion threats.
        if(natural && !verifyLead && !rootInCheck && !unsettled && !replyFailures &&
           !race && !recurring && !retreat && completedDepth===lastFullDepth &&
           completedRootRun>=4 && elapsed>=110 && game.halfmove<80 &&
           Math.abs(prevScore-prevPrevScore)<=12 &&
           ((decisive && lastFullDepth>=14) ||
            (!contested && !danger && !sharp && lastFullDepth>=17 &&
             !material.endgame && secondBestGap>=40 && Math.abs(prevScore-staticScore)<=75))){
          forecastExit=convergenceExit=true;
          break;
        }
        const tightClose = lastFullDepth`);
 edit('largeEdge ? 0.34 :','largeEdge ? 0.24 :');
 edit('if ((danger || vulnerable) && depth + 2 <= targetDepth)', 'if ((danger || vulnerable || contested || (material.endgame && Math.abs(prevScore)<160)) && depth + 2 <= targetDepth)');
 edit('const guardFloor = prevScore - (vulnerable ? 18 : 32);','const guardFloor = prevScore - (contested || material.endgame ? 12 : 24);');
 edit('if (rivals === rootLen - 1 && lower >= floor)', 'if (rivals === rootLen - 1 && lower >= floor && W.getNodeCount()<proofLimit && performance.now()<searchDeadline)');
 code=code.replaceAll('ultra-v67-measured','ultra-v67-h-'+name).replace('v6.7 C measured','v6.7 H '+name);
 fs.writeFileSync(name+'.js',code);
}
