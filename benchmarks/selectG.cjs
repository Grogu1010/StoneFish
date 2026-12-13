'use strict';
const fs=require('node:fs');
const rows=Array.from({length:16},(_,i)=>JSON.parse(fs.readFileSync('screen-'+i+'.json'))).flat();
if(rows.length<190||rows.some(r=>r.total!==rows.length)||new Set(rows.map(r=>r.i)).size!==rows.length)throw Error('Incomplete comparison');
function stats(name,set){
 let cost=0,time=0,blunders=0;
 for(const r of set){
  const c=r.choices[name],score=r.scores[c.move],loss=Math.max(...Object.values(r.scores))-score;
  blunders+=Number(loss>=100);
  cost+=Math.min(300,loss);time+=c.ms;
 }
 return {name,exits:set.filter(r=>r.choices[name].exit).length,blunders,loss:cost/set.length,ms:time/set.length};
}
const opening=rows.filter(r=>String(r.id).startsWith('start-'));
const swings=rows.filter(r=>String(r.id).startsWith('swing-'));
if(opening.length<30||swings.length<55)throw Error('Missing phase');
const results=['v66','fast','guarded','active'].map(k=>stats(k,rows));
for(const r of results)console.log('Summary',JSON.stringify({...r,opening:stats(r.name,opening),turns:stats(r.name,swings),refuted:rows.reduce((s,x)=>s+x.choices[r.name].refuted,0),audit:stats(r.name,rows.filter(x=>String(x.id).startsWith("C-"))),file:stats(r.name,rows.filter(x=>String(x.id).startsWith('file-'))),checks:stats(r.name,rows.filter(x=>String(x.id).startsWith("check-"))),pairs:stats(r.name,rows.filter(x=>typeof x.id==='number'))}));
const ranked=results.slice(2).sort((a,b)=>a.loss-b.loss||a.blunders-b.blunders||a.ms-b.ms);
const ref=results[0];
const eligible=ranked.filter(r=>stats(r.name,opening).loss<=stats('fast',opening).loss && stats(r.name,swings).loss<=stats('fast',swings).loss && r.exits>0 && r.loss<=ref.loss && r.loss<=results[1].loss+2 && r.blunders<=ref.blunders && r.ms<ref.ms);
const candidate=eligible.sort((a,b)=>(a.loss+60*a.ms/ref.ms)-(b.loss+60*b.ms/ref.ms))[0]||ranked[0];
fs.appendFileSync(process.env.GITHUB_OUTPUT,'play='+(eligible.length>0)+'\n');
const source=fs.readFileSync(candidate.name+'.js','utf8');
fs.writeFileSync('v6_7.js',source);
console.log('Candidate',candidate.name);
fs.writeFileSync('comparison.json',JSON.stringify({results,candidate,rows}));
