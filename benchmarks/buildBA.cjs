'use strict';
const fs=require('node:fs');
require('./buildAY.cjs');
const base=fs.readFileSync('v6_7.js','utf8');
fs.writeFileSync('rebound.js',base);
for(const name of ['precision','stride']){
 let src=base;
 function change(a,b){
  if(src.split(a).length!==2)throw Error(a);
  src=src.replace(a,b);
 }
 // Keep captures and pawn races on the original search policy.
 change('const critical=runner;',`const critical=runner;
      const ending=natural && material.endgame && !race && !rootInCheck &&
        Math.abs(staticScore)<240;`);
 // Narrow only stable windows. Retain full widening on failure.
 change('alpha = prevScore - delta;',`if(ending && depth>=10 && completedRootRun>=2 && osc<=18)
            delta=Math.min(delta,18+osc);
          alpha = prevScore - delta;`);
 change('const verifyLead = (contested', 'const verifyLead = (ending && Math.abs(prevScore)<170 && lastFullDepth<21) || (contested');
 change('const minDepth=decisive?', 'const minDepth=ending && Math.abs(prevScore)<170?21:decisive?');
 if(name==='stride'){
  // Search less-promising quiet moves more selectively only after
  // the principal move has survived three consecutive iterations.
  change('const carefulLMR=normalLMR.slice();',`const selective=normalLMR.slice();
    for(let d=6;d<32;d++)for(let m=6;m<64;m++)
      selective[(d<<6)|m]=(0.85+Math.log(d)*Math.log(m)/1.50)|0;
    const carefulLMR=normalLMR.slice();`);
  change('const curNodes = W.getNodeCount();',`if(ending)memU8.set(completedRootRun>=3 && depth>unstableUntil &&
          Math.abs(prevScore-prevPrevScore)<20 ? selective : normalLMR,M_LMR_TABLE);
        const curNodes = W.getNodeCount();`);
 }
 src=src.replaceAll('ultra-v67-ay-rebound','ultra-v67-ba-'+name).replace('v6.7 AY Rebound','v6.7 BA '+name);
 fs.writeFileSync(name+'.js',src);
}
