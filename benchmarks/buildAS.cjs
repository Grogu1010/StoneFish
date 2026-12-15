'use strict';
const fs=require('node:fs');
const source=fs.readFileSync('models/dev/v6_7_af_challenge.js','utf8');
fs.writeFileSync('challenge.js',source);
for(const name of ['control','sieve','narrow']){
 let code=source.replaceAll('af-challenge','as-'+name).replace('AF challenge','AS '+name);
 function edit(a,b){if(code.split(a).length!==2)throw Error('Source changed: '+a);code=code.replace(a,b);}
 // Same natural timing policy in every experimental arm. Restore the full
 // envelope on aspiration instability or a deterioration in the leader.
 edit('const fullMaxTimeMs = baseTimeMs', 'const reserveMs = baseTimeMs');
 edit('let maxTimeMs = fullMaxTimeMs * fastFraction;',`const factor=!natural?1:race?0.74:rootInCheck?0.67:exposed?0.58:sharp?0.48:0.39;
      let fullMaxTimeMs=reserveMs*factor;
      let maxTimeMs = fullMaxTimeMs * fastFraction;`);
 edit('unstableUntil = Math.max(unstableUntil, depth + 2);',`unstableUntil = Math.max(unstableUntil, depth + 2);
            fullMaxTimeMs=reserveMs;`);
 edit('if(unsettled)protectedSweeps++;',`if(natural && depth>=11 && iterBestScore<prevScore-35 && fullMaxTimeMs<reserveMs){
          fullMaxTimeMs=maxTimeMs=reserveMs;
          searchDeadline=startTime+maxTimeMs;
        }
        if(unsettled)protectedSweeps++;`);
 if(name!=='control'){
  // Leave the first five ordered moves and shallow nodes untouched.
  edit('(Math.log(d) * Math.log(m)) / 1.92','(Math.log(d) * Math.log(m)) / (d<6 || m<6 ? 1.92 : 1.68)');
 }
 if(name==='narrow'){
  edit('alpha = prevScore - delta;',`if(natural && !race && !rootInCheck && !unsettled && depth>=10 && completedRootRun>=3 && osc<18)
            delta=Math.min(delta,28+osc);
          alpha = prevScore - delta;`);
 }
 fs.writeFileSync(name+'.js',code);
}
