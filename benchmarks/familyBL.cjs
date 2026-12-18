'use strict';
const fs=require('node:fs');
const keys=['harbor','plus','deep','guard','verify'];
const score=g=>g.result==='1/2-1/2' ? 0.5 : Number((g.result==='1-0')===(g.white==='v67'));
const records=keys.map(k=>Array.from({length:100},(_,i)=>{
 const g=JSON.parse(fs.readFileSync(k+'/game-'+(i+1)+'.json'));
 if(g.jobId!==i+1||g.openingIndex!==3100+(i>>1)||!['1-0','0-1','1/2-1/2'].includes(g.result))throw Error(k+' incomplete');
 return g;
}));
for(const games of records)for(const [i,g] of games.entries()){
 const ref=records[0][i];
 if(g.startFen!==ref.startFen||g.white!==ref.white||g.black!==ref.black||
    g.startFen!==games[i^1].startFen||g.white===games[i^1].white)throw Error('Mismatched start');
}
// Use original Harbor opening evaluations for every build to keep
// groups constant. Use the first move only and require both colours.
const close=records[0].map((g,i)=>[g,records[0][i^1]].every(a=>Math.abs(a.moves[0].search?.score)<150));
const summary={};
for(const [k,games] of records.entries()){
 const totals={all:[0,0,0],close:[0,0,0],other:[0,0,0]},time={v66:0,v67:0},moves={v66:0,v67:0};
 let guard=0,verify=0,depth=0,count=0,nodes=0;
 const starts=new Map();
 for(const [i,g] of games.entries()){
  const s=score(g);
  starts.set(g.startFen,(starts.get(g.startFen)||0)+s-score(records[2][i]));
  totals.all[2-2*s]++;totals[close[i]?'close':'other'][2-2*s]++;
  for(const m of g.moves){
   if(!Number.isFinite(m.ms)||m.ms<0)throw Error('Missing timing');
   time[m.model]+=m.ms;moves[m.model]++;
   if(m.model!=='v67'||m.legalMoves<=1)continue;
   guard+=Number(!!m.search.deepGuard);verify+=Number(!!m.search.deepVerify);
   depth+=m.search.depth;nodes+=m.search.nodes;count++;
  }
 }
 const diffs=[...starts.values()];
 let dist=new Map([[0,1]]);
 for(const d of diffs){
  const next=new Map();
  for(const [x,p] of dist)for(const v of [x+d,x-d])next.set(v,(next.get(v)||0)+p/2);
  dist=next;
 }
 const gain=diffs.reduce((a,b)=>a+b,0);
 let p=0;
 for(const [x,prob] of dist)if(Math.abs(x)>=Math.abs(gain))p+=prob;
 const ms=time.v67/moves.v67,base=time.v66/moves.v66;
 const row={...totals,points:totals.all[0]+totals.all[1]/2,ms:+ms.toFixed(1),base:+base.toFixed(1),speed:+(base/ms).toFixed(3),
 depth:+(depth/count).toFixed(2),nodes:Math.round(nodes/count),guard,verify,gain,p:+p.toFixed(4),
 versusDeep:[diffs.filter(x=>x>0).length,diffs.filter(x=>x===0).length,diffs.filter(x=>x<0).length]};
 console.log('Comparison',keys[k],JSON.stringify(row));summary[keys[k]]=row;
}
fs.writeFileSync('summary.json',JSON.stringify(summary,null,2));
