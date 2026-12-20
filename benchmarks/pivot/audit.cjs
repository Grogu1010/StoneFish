'use strict';
const fs=require('node:fs'),z=require('node:zlib'),assert=require('node:assert/strict');
const games=d=>fs.readdirSync(d).filter(f=>f.endsWith('.gz')).map(f=>JSON.parse(z.gunzipSync(fs.readFileSync(d+'/'+f)))).sort((a,b)=>a.jobId-b.jobId);
const sets=Object.fromEntries(['close','defence','deep','repeat'].map(d=>[d,games(d)]));
const score=g=>g.result==='1/2-1/2'?0.5:g.result==='*'?null:+((g.white==='v67')===(g.result==='1-0'));
const round=x=>+x.toFixed(2);
const data={};
for(const [label,set] of Object.entries(sets)){
 console.log('Audit',label,set.length,set.reduce((n,g)=>n+score(g),0));
 for(const key of ['v67','v66']){
  const stats={},examples=[],losses={};
  for(const g of set){
   let phase=null;
   for(const [i,m] of g.moves.entries()){
    const s=m.search;
    if(m.model!==key||m.legalMoves===1||!s)continue;
    if(score(g)===(key==='v67'?0:1)&&!phase&&s.score<=-130){
      const later=g.moves.slice(i+1).filter(x=>x.model===key&&x.legalMoves>1).slice(0,3);
      if(later.every(x=>x.search.score<=-80))phase=m.phase;
    }
    if(m.nextTurnLoss==null||Math.abs(s.score)>180)continue;
    const tags=['all',m.phase,s.fullRootDepth<=14?'shallow':'deeper',s.aspirationResearches?'retry':'clean',s.recovery?'recover':'normal',s.rootInCheck?'inCheck':'free',s.windowGrant?'grant':'plain'];
    for(const tag of tags){
     const a=stats[tag]??=[0,0,0,0,0,0];
     a[0]++;a[1]+=+(m.nextTurnLoss>=50);a[2]+=s.fullRootDepth;a[3]+=m.ms;a[4]+=s.nodes;a[5]+=+(m.nextTurnLoss>=100);
    }
    if(m.nextTurnLoss>=75&&s.score>=-60)examples.push({id:g.jobId,ply:m.ply,fen:m.fen,move:m.move,reply:g.moves[i+1]?.move,score:s.score,drop:m.nextTurnLoss,depth:s.fullRootDepth,ms:m.ms});
   }
   if(score(g)===(key==='v67'?0:1)){phase??='other';losses[phase]=(losses[phase]||0)+1}
  }
  for(const [t,[n,drop,d,ms,nodes,big]] of Object.entries(stats))stats[t]=[n,drop,round(drop*100/n),round(d/n),Math.round(ms/n),Math.round(nodes/n),big];
  data[label+key]={stats,examples,losses};
  console.log('Audit',label,key,JSON.stringify({all:stats.all,early:stats.early,middle:stats.middle,late:stats.late,shallow:stats.shallow,retry:stats.retry,losses}));
 }
}
for(const [a,b] of [['deep','repeat'],['defence','close']]){
 let same=0,total=0,first=0,points=[0,0],faster=0,deeper=0;
 for(const g of sets[a]){
  const h=sets[b].find(x=>x.jobId===g.jobId);
  if(!h)continue;
  assert.equal(g.startFen,h.startFen);assert.equal(g.white,h.white);
  for(let i=0;i<Math.min(g.moves.length,h.moves.length);i++){
   const m=g.moves[i],n=h.moves[i];if(m.fen!==n.fen)break;
   if(m.model==='v67'&&m.legalMoves>1){
    total++;same+=+(m.move===n.move);faster+=+(m.ms<n.ms);deeper+=+(m.search.fullRootDepth>n.search.fullRootDepth);
    if(m.move!==n.move){first++;points[0]+=score(g);points[1]+=score(h)}
   }
   if(m.move!==n.move)break;
  }
 }
 console.log('Audit prefix',a,b,{same,total,first,faster,deeper},points);
}
fs.writeFileSync('audit.json',JSON.stringify(data,null,2));
