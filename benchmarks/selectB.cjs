'use strict';
const fs=require('node:fs');
const rows=Array.from({length:16},(_,i)=>JSON.parse(fs.readFileSync('screen-'+i+'.json'))).flat();
if(rows.length!==49||new Set(rows.map(r=>r.i)).size!==49)throw Error('Incomplete comparison');
function stats(name,set){
 let cost=0,time=0,blunders=0;
 for(const r of set){
  const c=r.choices[name],score=r.scores[c.move],loss=Math.max(...Object.values(r.scores))-score;
  blunders+=Number(loss>=100);
  cost+=Math.min(300,loss);time+=c.ms;
 }
 return {name,blunders,loss:cost/set.length,ms:time/set.length};
}
const results=['v66','A','guard','wide','counter'].map(k=>stats(k,rows));
for(const r of results)console.log('Summary',JSON.stringify({...r,file:stats(r.name,rows.filter(x=>typeof x.id==='string')),pairs:stats(r.name,rows.filter(x=>typeof x.id==='number'))}));
const ranked=results.slice(2).sort((a,b)=>a.loss-b.loss||a.blunders-b.blunders||a.ms-b.ms);
const candidate=ranked.find(r=>r.loss<results[1].loss && r.ms<results[0].ms && r.blunders<=results[1].blunders)||ranked[0];
const source=require('./buildB.cjs')(fs.readFileSync('models/v6_6.js','utf8'),candidate.name);
fs.writeFileSync('v6_7.js',source);
console.log('Candidate',candidate.name);
fs.writeFileSync('comparison.json',JSON.stringify({results,candidate,rows}));
