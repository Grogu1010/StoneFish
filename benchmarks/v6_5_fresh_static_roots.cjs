'use strict';
// Select roots from newly completed natural games. Never select by new
// candidate scores or Stockfish results. Both colors and both engines.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const [dir,out,run='48781870192']=process.argv.slice(2);assert.ok(dir&&out);
const games=fs.readdirSync(dir).sort().flatMap(sub=>fs.readFileSync(path.join(dir,sub,'results.jsonl'),'utf8').split('\n').filter(l=>l.startsWith('{"type":"game"')).map(JSON.parse));
assert.equal(games.length,16);assert.equal(new Set(games.map(g=>g.id)).size,16);
const fixtures=[];
for(const g of games.sort((a,b)=>a.id-b.id)){
 assert.equal(g.baseline,'StaticContext');assert.ok(!g.truncated);
 // One ordinary middle-game and one costly middle-game root from the
 // actual StaticContext side per game. Select deterministic medians.
 const eligible=g.trace.map((t,i)=>({t,i})).filter(({t,i})=>t.side==='v64'&&i>=10&&i<Math.min(64,g.trace.length-2)&&Math.abs(t.score)<=300&&t.fullRootDepth>=8);
 const regular=eligible.filter(({t})=>t.ms<1000),slow=eligible.filter(({t})=>t.ms>=1000);
 for(const [kind,rows] of [['ordinary',regular],['slow',slow]]){
  if(!rows.length)continue;const {t,i}=rows[Math.floor(rows.length/2)];
  fixtures.push({gameId:g.id,outcome:g.outcome,kind,opening:g.opening,moves:g.trace.slice(0,i).map(x=>x.move).join(' '),played:t.move,selfScore:t.score,ms:t.ms,depth:t.fullRootDepth});
 }
}
assert.ok(fixtures.length>=20);fs.writeFileSync(out,JSON.stringify({sourceRun:Number(run),fixtures},null,2));
console.log(JSON.stringify({type:'fixtures',count:fixtures.length,ordinary:fixtures.filter(f=>f.kind==='ordinary').length,slow:fixtures.filter(f=>f.kind==='slow').length}));
