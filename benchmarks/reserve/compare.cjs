'use strict';
const fs=require('node:fs'),z=require('node:zlib'),assert=require('node:assert/strict');
const rows=['paired'].flatMap(k=>require('../../scores/results-'+k+'.json')).sort((a,b)=>a.id-b.id);
assert.deepEqual(rows.map(r=>r.id),[1,2]);
const summary=['# Extra search time against v6.6','','| Engine | W / D / L | Points | Speed | ms per move | Mean full depth | Boosted moves |','|---|---|---|---|---|---|---|'];
const data=rows.map(r=>{
 let depth=0,n=0,extra=0,deeper=0,granted=0,elapsed=0;
 const pairs=new Array(50).fill(0);
 for(let i=1;i<=100;i++){
  const g=JSON.parse(z.gunzipSync(fs.readFileSync('logs/'+r.id+'-'+i+'.json.gz')));
  assert.equal(g.jobId,i);
  const p=(i-1)>>1;
  pairs[p]+=g.result==='*'?NaN:g.result==='1/2-1/2'?0.5:Number((g.white==='v67')===(g.result==='1-0'));
  for(const m of g.moves)if(m.model==='v67'&&m.legalMoves>1){
   depth+=m.search.fullRootDepth;
   n++;
   elapsed+=m.ms;
   if(m.search.reserveMs>0){
    extra++;granted+=m.search.reserveMs;
    if(m.search.fullRootDepth>m.search.reserveDepth)deeper++;
   }
  }
 }
 const mean=depth/n;
 summary.push('| '+[r.name,[r.w,r.d,r.l].join(' / '),r.points,r.speed.toFixed(3)+'×',r.ms.toFixed(1),mean.toFixed(2),extra+' / '+n].join(' | ')+' |');
 return {...r,pairs,mean,extra,n,deeper,granted,elapsed};
});
for(const i of [0]){
 const a=data[i],b=data[i+1],diff=a.pairs.map((v,j)=>v-b.pairs[j]);
 const count=[1,0,-1].map(x=>diff.filter(v=>Math.sign(v)===x).length);
 summary.push('',a.name+' versus '+b.name+' by opening pair, better / equal / worse — '+count.join(' / ')+'. Mean move time changed by '+(100*(a.ms/b.ms-1)).toFixed(1)+'%.');
}
const a=data[0];
summary.push('',a.deeper+' of '+a.extra+' extended moves completed another full search depth. The added allowance was '+(100*a.granted/a.elapsed).toFixed(2)+'% of measured non-forced search time.');
console.log(summary.join('\n'));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary.join('\n'));
fs.writeFileSync('comparisons.json',JSON.stringify(data,null,2));
fs.appendFileSync(process.env.GITHUB_OUTPUT,'ids='+rows.filter(r=>r.pass).map(r=>r.id).join(',')+'\n');
