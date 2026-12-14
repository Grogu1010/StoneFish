'use strict';
const fs=require('node:fs');
const original=fs.readFileSync('models/dev/v6_7_s_exact.js','utf8');
const base=fs.readFileSync('models/v6_6.js','utf8');
const table=s=>s.match(/const correction = (\[[^\]]+\]);/)[1];
const released=JSON.parse(table(base)),trained=JSON.parse(table(original));
if(trained.length!==384||released.length!==384)throw Error('Unexpected tables');
fs.writeFileSync('exact.js',original);
for(const name of ['depth','balance','tempo']){
 let code=original;
 const edit=(a,b)=>{
  if(code.split(a).length!==2)throw Error(a);
  code=code.replace(a,b);
 };
 // Rebuild root ordering with shallow sweeps after an opponent move.
 edit('natural && !race && !rootInCheck ? 9 : 6','natural ? 4 : 6');
 // Keep the extra defence even on paths which normally skip a sweep.
 edit('const pace=0.49;', 'const pace=0.47;');
 edit('const decisive = Math.abs(prevScore)', 'const decisive = !recurring && Math.abs(prevScore)');
 // In queenless games avoid reducing the first group of quiet alternatives
 // as aggressively. Especially relevant to king manoeuvres and pawn breaks.
 edit('memU8.set(critical?carefulLMR:normalLMR,M_LMR_TABLE);',
   'memU8.set((critical || (natural && material.endgame && !material.queens && Math.abs(staticScore)<175))?carefulLMR:normalLMR,M_LMR_TABLE);');
 if(name!=='depth'){
   const values=trained.map((v,i)=>Math.round(v+(released[i]-v)*(i>=192?0.75:0.14)));
   edit(table(original),JSON.stringify(values));
 }
 if(name==='tempo'){
   // Spend less in already won or lost positions, protect close middlegames.
   edit('const pace=0.47;', 'const pace=largeEdge?0.34:material.endgame?0.41:0.51;');
   edit('lastFullDepth>=minDepth-1 && completedRootRun>=2', 'lastFullDepth>=minDepth && completedRootRun>=3');
   edit('const budget=(race?0.75:pace*0.66)*','const budget=(race?0.75:pace*0.56)*');
 }
 code=code.replaceAll('ultra-v67-s-exact','ultra-v67-t-'+name).replace('v6.7 S exact','v6.7 T '+name);
 fs.writeFileSync(name+'.js',code);
}
