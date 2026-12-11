'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const [singular,neural,out]=process.argv.slice(2);assert.ok(singular&&neural&&out);
const read=dir=>fs.readdirSync(dir).sort().flatMap(sub=>fs.readFileSync(path.join(dir,sub,'results.jsonl'),'utf8').split('\n').filter(l=>l.startsWith('{"type":"game"')).map(JSON.parse));
const games=[...read(singular),...read(neural)];assert.equal(games.length,32);
const fixtures=[],seen=new Set(),groupCounts=new Map();
for(const g of games){
 assert.equal(g.baseline,'StaticContext');assert.ok(!g.truncated);
 const eligible=g.trace.map((t,i)=>({t,i})).filter(({t,i})=>t.side==='v64'&&i>=18&&t.sharp&&!t.convergence&&!t.proofAttempts&&t.ms>=1200&&t.fullRootDepth>=18&&t.score>=-1200&&t.score< -150);
 if(!eligible.length)continue;
 const byBand=[eligible.filter(x=>x.i<80),eligible.filter(x=>x.i>=80)];
 for(const [band,rows] of byBand.entries()){
  if(!rows.length)continue;
  const {t,i}=rows[Math.floor(rows.length/2)],moves=g.trace.slice(0,i).map(x=>x.move).join(' '),key=g.opening+' '+moves;
  const group=g.opening+'|'+band;if(seen.has(key)||(groupCounts.get(group)||0)>=2)continue;
  seen.add(key);groupCounts.set(group,(groupCounts.get(group)||0)+1);
  fixtures.push({gameId:g.id,outcome:g.outcome,kind:band?'late-defensive':'middle-defensive',opening:g.opening,moves,played:t.move,selfScore:t.score,ms:t.ms,depth:t.fullRootDepth});
 }
}
assert.ok(fixtures.length>=12,'not enough eligible losing roots: '+fixtures.length);
fs.writeFileSync(out,JSON.stringify({sourceRun:'48783917875+48785056886',fixtures},null,2));
console.log(JSON.stringify({type:'fixtures',count:fixtures.length,middle:fixtures.filter(f=>f.kind==='middle-defensive').length,late:fixtures.filter(f=>f.kind==='late-defensive').length}));
