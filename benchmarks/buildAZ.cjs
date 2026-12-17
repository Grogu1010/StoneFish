'use strict';
const fs=require('node:fs');
require('./buildAY.cjs');
let src=fs.readFileSync('v6_7.js','utf8');
function replace(before,after){
 if(src.split(before).length!==2)throw Error('Unexpected anchor '+before);
 src=src.replace(before,after);
}
// Let a stable, large score buy time for the next close decision.
// Keep full race and check protection and restore time on disagreement.
replace('const pace=0.43;',`const margin=Math.abs(staticScore);
      const reserve=natural && !race && !rootInCheck && !recurring &&
        !exposed && margin>=300;
      const pace=reserve ? 0.30 : margin<=175 ? 0.49 : 0.40;`);
replace('let maxTimeMs = fullMaxTimeMs * fastFraction;',`let maxTimeMs = fullMaxTimeMs * fastFraction;
      let restored=false;`);
replace('if (reducedRoot) reducedRootDepth = depth;',`if(reserve && !restored && depth>=9 &&
           (Math.abs(iterBestScore)<210 || Math.sign(iterBestScore)!==Math.sign(staticScore))){
          restored=true;
          fullMaxTimeMs=Math.max(fullMaxTimeMs,baseTimeMs*0.21);
          searchDeadline=startTime+(maxTimeMs=fullMaxTimeMs);
          unstableUntil=Math.max(unstableUntil,depth+2);
        }
        if (reducedRoot) reducedRootDepth = depth;`);
// When the previous iteration failed its window or changed leaders,
// give late quiet alternatives the smaller endgame reduction.
replace('const curNodes = W.getNodeCount();',`if(natural && !critical && depth>=10 && Math.abs(prevScore)<200){
          memU8.set(depth<=unstableUntil || completedRootRun===0 ? carefulLMR : normalLMR,M_LMR_TABLE);
        }
        const curNodes = W.getNodeCount();`);
replace('startingDepth, recovery, refutation, runner,','startingDepth, recovery, refutation, runner, restored, reserve,');
src=src.replaceAll('ultra-v67-ay-rebound','ultra-v67-az-balance').replace('v6.7 AY Rebound','v6.7 AZ Balance');
fs.writeFileSync('v6_7.js',src);
