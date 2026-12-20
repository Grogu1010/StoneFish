'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const models=require('../../field/models.json');
const rows=fs.readdirSync('scores').filter(f=>f.endsWith('.json')).flatMap(f=>JSON.parse(fs.readFileSync('scores/'+f)));
assert.equal(rows.length,2);assert.equal(new Set(rows.map(r=>r.id)).size,2);
const baseline=rows.find(r=>r.id===2);
const table=['# Window Close Deep trials against v6.6','','| Engine | W / D / L | Incomplete | Points | Speed | Mean ms | Full depth | Pairs better / equal / worse than Window Close | Qualified |','|---|---|---:|---:|---:|---:|---:|---|---|'];
rows.sort((a,b)=>Number(b.pass)-Number(a.pass)||b.points-a.points||b.speed-a.speed||a.id-b.id);
for(const r of rows){
 assert.equal(r.name,models[r.id-1].name);
 assert.equal(r.w+r.d+r.l+r.u,100);
 const diff=r.pairs.map((p,i)=>p==null||baseline.pairs[i]==null?NaN:p-baseline.pairs[i]);
 r.comparison=[1,0,-1].map(s=>diff.filter(v=>Math.sign(v)===s).length);
 table.push('| '+[r.name,[r.w,r.d,r.l].join(' / '),r.u,r.points,r.speed.toFixed(3)+'×',r.ms.toFixed(1),r.meanDepth.toFixed(2),r.id===2?'—':r.comparison.join(' / '),r.pass?'Yes':'No'].join(' | ')+' |');
}
fs.writeFileSync('standings.json',JSON.stringify(rows,null,2));
console.log(table.join('\n'));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,table.join('\n'));
fs.appendFileSync(process.env.GITHUB_OUTPUT,'ids='+rows.filter(r=>r.pass).map(r=>r.id).join(',')+'\n');
