'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const models=require('../../field/models.json');
const model=models[5];
assert.equal(model.name,'Panorama');
const original=fs.readFileSync('field/6.js','utf8');
const anchor='const extraEffort=natural ?';
assert.equal(original.split(anchor).length,2);
function build(bonus){
 // Reinforce difficult decisions only. Leave explicit controls and races untouched.
 const source=original.replace(anchor,
  'const focus=natural && !race && Math.abs(staticScore)<=200 ? (rootInCheck || riskFactor===1.32 ? 1 : Math.abs(staticScore)<=90 ? 0.5 : 0) : 0;\n        const extraEffort=natural ? (1+focus*'+bonus+')*');
 const binary=Buffer.from(source.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1],'base64');
 const checks=require('../ten/check.cjs')(source,binary,true);
 console.log('PanoramaFocus',bonus,checks);
 return source;
}
if(process.argv[2]==='check'){
 build(0.03);build(0.25);
}else{
 const scores=JSON.parse(fs.readFileSync('prior/standings.json'));
 const row=scores.find(x=>x.name==='Panorama');
 assert.equal(row.w+row.d+row.l,100);
 console.log('Original Panorama',row.points,row.speed);
 // Target 3.05x with a margin. The budget change does not guarantee elapsed time.
 const bonus=Math.min(0.25,Math.floor((row.speed/3.05-1)*100)/100);
 if(!row.pass && bonus>=0.03){
  const code=build(bonus);
  fs.writeFileSync('field/6.js',code);
  Object.assign(model,{name:'PanoramaFocus',description:'Panorama with selective extra search',bonus});
  fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));
  fs.appendFileSync(process.env.GITHUB_OUTPUT,'play=yes\n');
 }else console.log('Skipped because Panorama qualified or has insufficient speed margin.');
}
