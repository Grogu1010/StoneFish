'use strict';
const fs=require('node:fs');
const original=fs.readFileSync('models/dev/v6_7_s_exact.js','utf8');
const base=fs.readFileSync('models/v6_6.js','utf8');
const table=s=>s.match(/const correction = (\[[^\]]+\]);/)[1];
const released=JSON.parse(table(base)),trained=JSON.parse(table(original));
if(trained.length!==384||released.length!==384)throw Error('Unexpected tables');
fs.writeFileSync('exact.js',original);
for(const name of ['hold','bridge','cover']){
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
 // A small edge is not enough to skip a defensive reply, especially
 // when the opponent still has a queen. Apply the guard to every shortcut.
 edit('const danger = natural && enemyQueen && prevScore > -400 && prevScore < 100;',`const smallLead=natural && prevScore>=65 && prevScore<=235 && !race;
        const danger=natural && enemyQueen && prevScore>-400 && prevScore<235;`);
 edit('const verifyLead = (contested','const verifyLead = (smallLead && lastFullDepth<16) || (contested');
 edit('const settled=natural &&','const settled=natural && (!smallLead || lastFullDepth>=16) &&');
 edit('if(natural && full && !unsettled','if(natural && full && (!smallLead || lastFullDepth>=16) && !unsettled');
 edit('if ((danger || vulnerable || contested ||','if ((smallLead || danger || vulnerable || contested ||');
 edit('const pace=0.47;', 'const pace=material.endgame?0.43:0.49;');
 if(name!=='hold'){
   // Blend only the middlegame correction. Preserve the endgame weights.
   const values=trained.map((v,i)=>i>=192?v:Math.round(v+(released[i]-v)*(name==='bridge'?0.14:0.40)));
   edit(table(original),JSON.stringify(values));
 }
 if(name==='cover'){
   edit('const startingDepth = Math.min(targetDepth, Math.max(1, Math.min(natural ? 4 : 6, rootHint - 3)));',
     'const startingDepth = Math.min(targetDepth, Math.max(1, Math.min(6, rootHint - 3)));');
 }
 code=code.replaceAll('ultra-v67-s-exact','ultra-v67-u-'+name).replace('v6.7 S exact','v6.7 U '+name);
 fs.writeFileSync(name+'.js',code);
}
