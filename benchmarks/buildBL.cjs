'use strict';
const fs=require('node:fs');
const variant=process.argv[2];
if(!['guard','verify'].includes(variant))throw Error('Unknown Deep variant');
process.argv[2]='deep';
require('./buildBH.cjs');
process.argv[2]=variant;
let code=fs.readFileSync('v6_7.js','utf8');
function edit(a,b){
 if(code.split(a).length!==2)throw Error('Missing Deep anchor: '+a);
 code=code.replace(a,b);
}
edit('let completedRootRun = 0;', 'let completedRootRun = 0, deepGuard = false, deepVerify = false;');
if(variant==='guard'){
 // On a late score collapse or a small disadvantage under pressure,
 // restore full-root iterations and allow one bounded recovery.
 edit('const unsettled = natural && lastFullDepth < unstableUntil;',`
        if(natural && !deepGuard && !race && !largeEdge && lastFullDepth>=12 &&
           lastFullDepth<=17 && prevScore>-240 && prevScore<65 &&
           (prevScore<=prevPrevScore-32 ||
            (prevScore<=-45 && (exposed || sharp || rootInCheck || completedRootRun<2)))){
          deepGuard=true;
          unstableUntil=Math.max(unstableUntil,lastFullDepth+2);
          if(!recovery)fullMaxTimeMs+=Math.min(360,fullMaxTimeMs*0.38);
          maxTimeMs=fullMaxTimeMs;
          searchDeadline=startTime+maxTimeMs;
        }
        const unsettled = natural && lastFullDepth < unstableUntil;`);
}else{
 // Keep Deep's deadline. In close positions demand a deeper sweep
 // before convergence exits can freeze a stable, shallow principal move.
 edit('const verifyLead = ',`const checkingStable=natural && !race && !rootInCheck &&
          Math.abs(prevScore)<=155 && completedRootRun>=3 &&
          lastFullDepth<(material.endgame?22:18) && lastFullDepth>=10;
        if(checkingStable)deepVerify=true;
        const verifyLead = checkingStable || `);
 edit('const settled=natural &&','const settled=natural && !checkingStable &&');
 edit('if(natural && full && !unsettled && !replyFailures && !retried &&',
      'if(natural && !checkingStable && full && !unsettled && !replyFailures && !retried &&');
}
edit('runner, extraEffort,','runner, extraEffort, deepGuard, deepVerify,');
code=code.replaceAll('ultra-v67-bh-deep','ultra-v67-bl-'+variant).replace('BH Harbor deep','BL Deep '+variant);
fs.writeFileSync('v6_7.js',code);
