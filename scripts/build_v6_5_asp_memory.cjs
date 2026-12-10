'use strict';
// Adaptive aspiration windows informed by actual prior failed iterations.
// Search still verifies the full root and accepts only a completed iteration.
const fs=require('node:fs'),path=require('node:path');
function patchSource(src){
 function patch(from,to,count=1){if(src.split(from).length!==count+1)throw Error('Anchor mismatch '+from);src=src.replaceAll(from,to);}
 patch('let aspirationResearches = 0;','let aspirationResearches = 0;\n      let aspirationMemory = 0;');
 patch('delta = Math.max(aspMin, Math.min(aspMax, osc + aspPad));',
 'delta = Math.max(aspMin, Math.min(aspMax, osc + aspPad));\n          if (adaptive) delta = Math.max(delta, Math.min(240, aspirationMemory));');
 patch('aspirationFailures++;\n            aspirationResearches++;',
 'aspirationFailures++;\n            aspirationResearches++;\n            if (adaptive) aspirationMemory = Math.min(240, Math.max(aspirationMemory, 2 * delta, Math.abs(iterBestScore - prevScore) + aspPad));',2);
 patch('const completedNodes = W.getNodeCount();',
 'if (adaptive && aspirationFailures === 0) aspirationMemory = Math.floor(aspirationMemory * 0.6);\n        const completedNodes = W.getNodeCount();');
 return src;
}
if(require.main===module){
 const file=path.join(__dirname,'..','models','v6_5.js');
 fs.writeFileSync(file,patchSource(fs.readFileSync(file,'utf8')));
}
module.exports={patchSource};
