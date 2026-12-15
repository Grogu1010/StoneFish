'use strict';
const fs=require('node:fs');
const src=fs.readFileSync('models/dev/v6_7_av_guard.js','utf8');
fs.writeFileSync('guard.js',src);
fs.copyFileSync('models/dev/v6_7_af_challenge.js','challenge.js');
for(const name of ['focus','rapid']){
 let code=src.replaceAll('av-guard','aw-'+name).replace('AV guard','AW '+name);
 function edit(a,b){if(code.split(a).length!==2)throw Error(a);code=code.replace(a,b);}
 // Avoid permanently restoring the maximum on one shallow score dip.
 // Keep the full reserve on failed windows, check, and promotion threats.
 edit('if(defend && fullMaxTimeMs<reserveMs){',`const emergency=defend && (rootInCheck || race || exposed || unsettled ||
          (lastFullDepth>=12 && (prevScore-prevPrevScore < -25 || completedRootRun<2)));
        const persistent=defend && prevPrevScore<=-75 && lastFullDepth>=12;
        if(emergency && fullMaxTimeMs<reserveMs){`);
 edit('const verifyLead = (defend',`if(persistent && !emergency && fullMaxTimeMs<reserveMs*0.65){
          fullMaxTimeMs=maxTimeMs=reserveMs*0.65;
          searchDeadline=startTime+maxTimeMs;
        }
        const verifyLead = (defend`);
 edit('exposed?0.58:sharp?0.48:0.39;',name==='focus'?'exposed?0.48:sharp?0.33:0.25;':'exposed?0.39:sharp?0.24:0.17;');
 fs.writeFileSync(name+'.js',code);
}
