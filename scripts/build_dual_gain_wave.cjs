'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const name=process.argv[2];
const recipes={scout:['norepeat','resolve'],soprano:['evidence','resolve'],scorpian:['norepeat','evidence'],encore:['norepeat','evidence','resolve']};
const run=(script,...args)=>execFileSync(process.execPath,[path.join(__dirname,script),...args],{stdio:'inherit'});
if(recipes[name]){
  // Each builder runs in its own process so the WASM generator cannot reuse a stale module.
  for(const part of recipes[name]) run(part==='resolve'?'wave_momentum.cjs':'wave_targeted.cjs',part);
  console.log(name,'native base experiment; original ARMX controller unchanged');
  process.exit(0);
}
assert.ok(['eagle','firecracker','compass'].includes(name),'Unknown candidate');
// Retry Pivot's verified fail-high ordering is the common ARMX foundation.
// No changes to the original maximum depth, time, node or legal-move ceilings.
run('wave_pivot.cjs','pivot','v6_3');
const file=path.join(__dirname,'../models/v6_2.js');
let s=fs.readFileSync(file,'utf8');
const change=(a,b)=>{assert.ok(s.includes(a),'Missing source anchor '+a.slice(0,100));s=s.replace(a,b)};
if(name==='eagle'){
  // Predict the signed score trajectory only when a complete root iteration
  // has retained its leader. Keep the original window width; do not accept
  // a failed window as an exact score or lower the target depth.
  change('        alpha = prevScore - delta;\n        beta = prevScore + delta;',
    '        const drift = prevScore - prevPrevScore;\n'+
    '        const forecast = ultraPlan && lastFullDepth === depth-1 && bestMove === prevBestMove && completedRootRun >= 2 && Math.abs(drift) <= delta ? Math.max(-Math.floor(delta/2),Math.min(Math.floor(delta/2),drift)) : 0;\n'+
    '        alpha = Math.max(-INF,prevScore + forecast - delta);\n        beta = Math.min(INF,prevScore + forecast + delta);');
}
if(name==='compass'){
  // When successive completed aspiration retries disagree on direction,
  // the score is unstable. Use a single unrestricted search at that same
  // depth rather than continuing to alternate narrow failed windows.
  change('      let aborted = false;\n\n      while (true) {','      let aborted = false;\n      let retryDirection = 0;\n\n      while (true) {');
  change('          alpha = delta >= 160 ? -INF : Math.max(-INF, lower);\n          delta *= 3;',
    '          if (ultraPlan && retryDirection === 1) { alpha=-INF; beta=INF; } else { alpha = delta >= 160 ? -INF : Math.max(-INF, lower); }\n          retryDirection=-1;\n          delta *= 3;');
  change('          beta = delta >= 160 ? INF : Math.min(INF, upper);\n          delta *= 3;',
    '          if (ultraPlan && retryDirection === -1) { alpha=-INF; beta=INF; } else { beta = delta >= 160 ? INF : Math.min(INF, upper); }\n          retryDirection=1;\n          delta *= 3;');
}
if(name==='firecracker'){
  // Keep the existing exact leader check. Spend a bounded share of the
  // remaining reserve on each rival; an expensive inconclusive probe
  // cannot monopolize the entire review. Only a completed full-window
  // search at the same depth may replace the leader.
  change('            const sc = W.evalCandidate(i,checkDepth-1,-threshold-1,-threshold,cap);\n            if (sc===-INF || W.getNodeCount()>=cap) break;',
    '            const remainingRivals=Math.min(rootLen,review.count)-i-(leaderIndex>i?1:0);\n'+
    '            const probeCap=Math.min(cap,W.getNodeCount()+Math.max(2048,Math.floor((cap-W.getNodeCount())/Math.max(1,remainingRivals))));\n'+
    '            const sc = W.evalCandidate(i,checkDepth-1,-threshold-1,-threshold,probeCap);\n'+
    '            if (W.getNodeCount()>=cap) break;\n'+
    '            if (sc===-INF || W.getNodeCount()>=probeCap) continue;');
}
fs.writeFileSync(file,s);
console.log(name,'ARMX experiment on Retry Pivot; ceilings unchanged');
