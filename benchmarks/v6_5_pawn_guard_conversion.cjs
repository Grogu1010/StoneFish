'use strict';
// Freeze turning points in all PawnGuard draws with sustained reported lead.
// Scores are engine self-reports, not proof of a won position.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const [dir,out]=process.argv.slice(2);
const games=fs.readdirSync(dir).sort().flatMap(sub=>fs.readFileSync(path.join(dir,sub,'results.jsonl'),'utf8').split('\n').filter(l=>l.startsWith('{"type":"game"')).map(JSON.parse));
assert.equal(games.length,16);
const fixtures=[];
for(const g of games){
 assert.equal(g.baseline,'StaticContext');assert.ok(!g.truncated);
 if(g.outcome!=='draw')continue;
 const roots=g.trace.map((t,i)=>({t,i})).filter(x=>x.t.side==='v65');
 if(roots.filter(x=>x.t.score>=150).length<8)continue;
 const first=roots.findIndex(x=>x.t.score>=150);
 const peak=roots.reduce((k,x,j)=>x.t.score>roots[k].t.score?j:k,0);
 const last=roots.findLastIndex(x=>x.t.score>=150);
 let drop=first;for(let j=first;j<roots.length-1;j++)if(roots[j].t.score-roots[j+1].t.score>roots[drop].t.score-roots[drop+1].t.score)drop=j;
 const picks=new Map([[first,'first-lead'],[peak,'peak'],[last,'last-lead'],[drop,'largest-drop'],[Math.max(first,drop-2),'before-drop']]);
 for(const [j,kind] of picks){const {i,t}=roots[j];fixtures.push({gameId:g.id,outcome:g.outcome,kind,opening:g.opening,moves:g.trace.slice(0,i).map(x=>x.move).join(' '),played:t.move,selfScore:t.score,nextSelfScore:roots[j+1]?.t.score,ms:t.ms,depth:t.fullRootDepth});}
}
assert.ok(fixtures.length>=6);
fs.writeFileSync(out,JSON.stringify({sourceRun:48789780990,fixtures},null,2));
console.log(JSON.stringify({type:'conversion-fixtures',count:fixtures.length,games:[...new Set(fixtures.map(f=>f.gameId))]}));
