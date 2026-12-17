'use strict';
const fs=require('node:fs');
require('./buildBA.cjs');
const base=fs.readFileSync('precision.js','utf8');
for(const name of ['focus','sweep','pulse']){
 let src=base;
 function change(a,b){
  if(src.split(a).length!==2)throw Error(a);
  src=src.replace(a,b);
 }
 change('const critical=runner;',`const critical=runner;
      const middle=natural && !material.endgame && !race && !rootInCheck &&
        Math.abs(staticScore)<280;`);
 // Reduce aspiration cost when the principal move and evaluation agree.
 // Re-search failed windows using the original widening rules.
 change('alpha = prevScore - delta;',`if(middle && depth>=8 && completedRootRun>=2 && osc<=28)
            delta=Math.min(delta,(sharp?30:18)+osc);
          alpha = prevScore - delta;`);
 if(name==='sweep'){
  // Protect moves near the head of the ordering, reduce the tail.
  change('const carefulLMR=normalLMR.slice();',`const tail=normalLMR.slice();
    for(let d=5;d<32;d++)for(let m=5;m<64;m++)
      tail[(d<<6)|m]=(0.85+Math.log(d)*Math.log(m)/(m<=7?1.95:1.48))|0;
    const carefulLMR=normalLMR.slice();`);
  change('const curNodes = W.getNodeCount();',`if(middle)memU8.set(completedRootRun>=2 && depth>unstableUntil &&
          Math.abs(prevScore-prevPrevScore)<30 ? tail : normalLMR,M_LMR_TABLE);
        const curNodes = W.getNodeCount();`);
 }
 if(name==='pulse'){
  // One late change of leader can justify finishing another iteration.
  change('let completedRootRun = 0;', 'let completedRootRun = 0, extendedLeader = false;');
  change('prevPrevScore = prevScore;',`if(middle && !extendedLeader && !recovery && completedRootRun===0 &&
          depth>=12 && depth<=16 && Math.abs(iterBestScore)<155 &&
          Math.abs(iterBestScore-prevScore)>=15){
          extendedLeader=true;
          fullMaxTimeMs+=Math.min(220,fullMaxTimeMs*0.45);
          maxTimeMs=fullMaxTimeMs;
          searchDeadline=startTime+maxTimeMs;
          unstableUntil=Math.max(unstableUntil,depth+1);
        }
        prevPrevScore = prevScore;`);
 }
 src=src.replaceAll('ultra-v67-ba-precision','ultra-v67-bb-'+name).replace('v6.7 BA precision','v6.7 BB '+name);
 fs.writeFileSync(name+'.js',src);
}
