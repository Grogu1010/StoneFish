'use strict';
const fs=require('node:fs');
const completed=fs.readdirSync('scores').filter(x=>x.endsWith('.json')).flatMap(x=>JSON.parse(fs.readFileSync('scores/'+x))).sort((a,b)=>Number(b.pass)-Number(a.pass)||b.points-a.points||b.speed-a.speed);
const all=new Map();
for(const dir of fs.readdirSync('records')){
 for(const file of fs.readdirSync('records/'+dir).filter(x=>x.endsWith('.jsonl'))){
  for(const line of fs.readFileSync('records/'+dir+'/'+file,'utf8').trim().split('\n')){
   const r=JSON.parse(line);
   if(!all.has(r.id))all.set(r.id,new Map());
   const rows=all.get(r.id);
   if(rows.has(r.jobId))throw Error('Duplicate record');
   rows.set(r.jobId,r);
  }
 }
}
const table=[completed.length===50?'# Stonefish final standings':'# Stonefish standings','','| Candidate | W/D/L | Points | Speed | Pass |','|---|---|---|---|---|'];
const stats={completed:completed.length,finishedGames:completed.reduce((n,r)=>n+r.w+r.d+r.l,0),
 speed:completed.filter(r=>r.speed>=3).length,parity:completed.filter(r=>r.points>=50).length,
 both:completed.filter(r=>r.pass).length};
console.log('Totals',JSON.stringify(stats));
table.splice(1,0,'',stats.completed+' candidates, '+stats.finishedGames+' finished games. '+stats.speed+' reached 3× speed, '+stats.parity+' reached 50 points, '+stats.both+' qualified.');
const pairs=new Map(),partial=[];
for(const r of completed){
 const rows=all.get(r.id);
 if(rows?.size!==100)throw Error('Missing games for '+r.name);
 const points=g=>g.result==='1/2-1/2'?0.5:g.result==='*'?0:Number((g.result==='1-0')===(g.white==='v67'));
 let total=0;
 for(let i=1;i<=100;i+=2){
  const a=rows.get(i),b=rows.get(i+1);
  if(a.fen!==b.fen||a.white===b.white)throw Error('Bad pair');
  if(!pairs.has(a.fen))pairs.set(a.fen,[]);
  const p=points(a)+points(b);total+=p;
  pairs.get(a.fen).push(p);
 }
 if(total!==r.points)throw Error('Score mismatch');
 console.log('Standing',JSON.stringify(r));
 table.push('| '+[r.name,[r.w,r.d,r.l].join('/'),r.points,r.speed.toFixed(3)+'×',r.pass?'Yes':'No'].join(' | ')+' |');
}
if(pairs.size!==50||[...pairs.values()].some(a=>a.length!==completed.length))throw Error('Different opening sets');
for(const [id,rows] of all)if(!completed.some(x=>x.id===id))partial.push([rows.values().next().value.name,rows.size]);
const sets=[...pairs.values()];
const common={alwaysLost:sets.filter(a=>a.every(n=>n<1)).length,alwaysTied:sets.filter(a=>a.every(n=>n===1)).length,alwaysWon:sets.filter(a=>a.every(n=>n>1)).length,neverWon:sets.filter(a=>a.every(n=>n<=1)).length,neverTiedOrWonGames:0};
for(let i=1;i<=100;i++)if(completed.every(r=>{
 const g=all.get(r.id).get(i);
 return ['1-0','0-1'].includes(g.result)&&(g.result==='1-0')!==(g.white==='v67');
}))common.neverTiedOrWonGames++;
console.log('Common',JSON.stringify(common),'Partial',JSON.stringify(partial));
fs.writeFileSync('progress.json',JSON.stringify({stats,completed,common,partial},null,2));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,table.join('\n'));
