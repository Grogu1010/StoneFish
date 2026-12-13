'use strict';
const fs=require('node:fs');
const src=fs.readFileSync('fast.js','utf8');
for(const [name,scale] of [['blend',0.5],['light',0.25]]){
 // Regularise the correction towards v6.6. The tables are built once.
 const code=src.replace(/const correction = (\[[^\]]+\]);/,(_,list)=>
  'const correction = '+JSON.stringify(JSON.parse(list).map(v=>Math.round(v*scale)))+';')
  .replace('const minDepth=x[11]||x[10]?17:x[8]||x[9]?15:13;',`
    const clear=Math.abs(score)>=300 && x[15]<0.5 && !x[10];
    const minDepth=clear?12:x[10]?17:x[9]?15:13;
    if(Math.abs(score)<90 && ms<180 && x[1]*20<17)return false;`)
  .replace('x[2]*8<3','x[2]*8<(clear?2:3)')
  .replace('ms<65','ms<(clear?35:65)')
  .replaceAll('ultra-v67-d-fast','ultra-v67-e-'+name)
  .replace('v6.7 D fast','v6.7 E '+name);
 if(!code.includes('const clear=Math.abs(score)')||code.includes('+=correction[j]')===false||
    code.match(/const correction = .*/)[0]===src.match(/const correction = .*/)[0])throw Error('Engine revision mismatch');
 fs.writeFileSync(name+'.js',code);
}
