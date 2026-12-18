'use strict';
const fs=require('node:fs');
const mode=process.argv[2];
if(!['lean','select'].includes(mode))throw Error('Choose lean or select');
process.argv[2]='verify';
require('./buildBL.cjs');
process.argv[2]=mode;
let code=fs.readFileSync('v6_7.js','utf8');
function edit(a,b){
 if(code.split(a).length!==2)throw Error('Unexpected Verify source: '+a);
 code=code.replace(a,b);
}
// Keep Verify's root checks and both of Harbor's explicit control paths.
// Modify internal time only for natural searches.
const old=`const extraEffort=natural ? 1+(1.85-1)*
        Math.max(0, Math.min(1,(500-Math.abs(staticScore))/250)) : 1;`;
if(mode==='lean'){
 edit(old,`const extraEffort=natural ? (race?1:rootInCheck?1.10:
        riskFactor===1.32?1.26:riskFactor===0.75?0.84:
        Math.abs(staticScore)>300?0.84:1.02) : 1;`);
}else{
 edit(old,`const extraEffort=natural ? (race?1:rootInCheck?1.08:
        Math.abs(staticScore)>330?0.75:riskFactor===1.32?1.12:0.87) : 1;`);
 // One limited extension on evidence of a late refutation. A newly
 // completed full sweep must supply any replacement move.
 edit('if(checkingStable)deepVerify=true;',`if(checkingStable)deepVerify=true;
        if(natural && !recovery && !race && !largeEdge && lastFullDepth>=12 &&
           lastFullDepth<=17 && Math.abs(prevScore)<200 && prevScore<=prevPrevScore-35){
          recovery=true;
          fullMaxTimeMs+=Math.min(260,fullMaxTimeMs*0.5);
          maxTimeMs=fullMaxTimeMs;
          searchDeadline=startTime+maxTimeMs;
          unstableUntil=Math.max(unstableUntil,lastFullDepth+2);
        }`);
}
code=code.replaceAll('ultra-v67-bl-verify','ultra-v67-bn-'+mode).replace('BL Deep verify','BN Verify '+mode);
fs.writeFileSync('v6_7.js',code);
