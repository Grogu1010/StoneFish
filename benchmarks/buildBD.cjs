'use strict';
const fs=require('node:fs');
require('./buildBA.cjs');
const base=fs.readFileSync('precision.js','utf8');
const wasm=s=>s.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
const original=wasm(base),classic=wasm(fs.readFileSync('models/v6_6.js','utf8'));
const api=x=>WebAssembly.Module.exports(new WebAssembly.Module(Buffer.from(x,'base64'))).map(e=>e.kind+':'+e.name).sort();
if(api(original).some(x=>!api(classic).includes(x)))throw Error('Missing engine exports');
for(const name of ['relay','shield','bridge']){
 let src=name==='shield'?base:base.replace(original,classic);
 function change(a,b){
  if(src.split(a).length!==2)throw Error(a);
  src=src.replace(a,b);
 }
 if(name!=='relay'){
  // Restore the less aggressive late-move reduction schedule near
  // equality when the opponent attacks or the last iteration failed.
  change('const curNodes = W.getNodeCount();',`if(natural && !critical){
          const risk=rootInCheck || exposed || depth<=unstableUntil ||
            (sharp && completedRootRun<3) || (depth>=10 && prevScore-prevPrevScore < -25);
          memU8.set(risk && Math.abs(prevScore)<=250 ? carefulLMR : normalLMR,M_LMR_TABLE);
        }
        const curNodes = W.getNodeCount();`);
 }
 src=src.replaceAll('ultra-v67-ba-precision','ultra-v67-bd-'+name).replace('v6.7 BA precision','v6.7 BD '+name);
 fs.writeFileSync(name+'.js',src);
}
