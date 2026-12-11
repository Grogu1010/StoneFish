'use strict';
// Select historical roots before a cycle completes, including disadvantaged
// and balanced positions. Do not use the new model to choose fixtures.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const [dir,out,run='48789780990']=process.argv.slice(2);const c=vm.createContext({});
vm.runInContext(fs.readFileSync('StonefishChess.js','utf8')+'\n;globalThis.Chess=Chess;',c);
const games=fs.readdirSync(dir).sort().flatMap(sub=>fs.readFileSync(path.join(dir,sub,'results.jsonl'),'utf8').split('\n').filter(l=>l.startsWith('{"type":"game"')).map(JSON.parse));assert.equal(games.length,16);
const fixtures=[];
for(const g of games){
 const board=new c.Chess();const play=m=>assert.ok(board.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);
 g.opening.split(' ').forEach(play);const groups={ahead:[],behind:[],balanced:[]};
 for(const [i,t] of g.trace.entries()){
  if(i>=8&&board.halfmove>=4&&t.side==='v64'&&Math.abs(t.score)<29000){
   const seen=[...board.positionCounts.values()].some(n=>n>=2);
   const band=t.score>=80?'ahead':t.score<=-80?'behind':'balanced';
   if(seen||board.halfmove>=12)groups[band].push({gameId:g.id,outcome:g.outcome,kind:band,opening:g.opening,moves:g.trace.slice(0,i).map(x=>x.move).join(' '),played:t.move,selfScore:t.score,ms:t.ms,depth:t.fullRootDepth,seen,halfmove:board.halfmove});
  }
  play(t.move);
 }
 for(const rows of Object.values(groups)){
  if(!rows.length)continue;const repeated=rows.filter(x=>x.seen),pool=repeated.length?repeated:rows;
  fixtures.push(pool[Math.floor(pool.length/2)]);
 }
}
assert.ok(fixtures.length>=12);
fs.writeFileSync(out,JSON.stringify({sourceRun:Number(run),fixtures},null,2));
console.log(JSON.stringify({type:'fixtures',count:fixtures.length,ahead:fixtures.filter(f=>f.kind==='ahead').length,behind:fixtures.filter(f=>f.kind==='behind').length,balanced:fixtures.filter(f=>f.kind==='balanced').length}));
