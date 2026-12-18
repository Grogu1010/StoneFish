'use strict';
const fs=require('node:fs');
require('./buildBG.cjs');
const variant=process.argv[2];
const scale={plus:1.17,deep:1.85}[variant];
if(!Number.isFinite(scale))throw Error('Choose plus or deep');
let src=fs.readFileSync('v6_7.js','utf8');
function edit(a,b){
 if(src.split(a).length!==2)throw Error('Unexpected Harbor source: '+a);
 src=src.replace(a,b);
}
// Scale both the internal deadline and the stable-position exit budget.
// Preserve explicit time, node and depth settings. Taper extra effort
// near decisive scores. No position or opening-specific move choices.
edit('let fullMaxTimeMs = baseTimeMs * allowance *',`const extraEffort=natural ? 1+(${scale}-1)*
        Math.max(0, Math.min(1,(500-Math.abs(staticScore))/250)) : 1;
      let fullMaxTimeMs = baseTimeMs * allowance * extraEffort *`);
edit('const budget=(race?0.75:pace*0.66)*','const budget=extraEffort*(race?0.75:pace*0.66)*');
edit('startingDepth, recovery, refutation, runner,','startingDepth, recovery, refutation, runner, extraEffort,');
src=src.replaceAll('ultra-v67-bg-harbor','ultra-v67-bh-'+variant)
 .replace('v6.7 BG Harbor','v6.7 BH Harbor '+variant);
fs.writeFileSync('v6_7.js',src);
