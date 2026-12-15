'use strict';
const fs=require('node:fs');
const src=fs.readFileSync('temper.js','utf8');
for(const name of ['cover','guard']){
 let code=src.replaceAll('at-temper','av-'+name).replace('AT temper','AV '+name);
 function edit(a,b){if(code.split(a).length!==2)throw Error(a);code=code.replace(a,b);}
 // Use the searched score rather than a single static material count.
 edit('const unsettled = natural && lastFullDepth < unstableUntil;',`const unsettled = natural && lastFullDepth < unstableUntil;
        const defend=natural && lastFullDepth>=8 && prevScore<=-75 && prevScore>=-420;
        if(defend && fullMaxTimeMs<reserveMs){
          fullMaxTimeMs=maxTimeMs=reserveMs;
          searchDeadline=startTime+maxTimeMs;
        }`);
 edit('const verifyLead = (close','const verifyLead = (defend && lastFullDepth<18) || (close');
 if(name==='guard'){
  edit('const largeEdge = Math.abs(staticScore) >= 500 && !rootInCheck;', 'const largeEdge = Math.abs(staticScore)>=500 && !rootInCheck && !(exposed && staticScore<0);');
  edit('lastFullDepth >= 16 && lastFullDepth === completedDepth','lastFullDepth >= (defend?19:16) && lastFullDepth === completedDepth');
 }
 fs.writeFileSync(name+'.js',code);
}
