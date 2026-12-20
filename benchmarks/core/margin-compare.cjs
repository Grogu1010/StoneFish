'use strict';
const fs=require('node:fs'),z=require('node:zlib'),assert=require('node:assert/strict');
const rows=require('../../results-margin.json').sort((a,b)=>a.id-b.id);
assert.deepEqual(rows.map(x=>x.id),[1,2,3]);
const out=rows.map(r=>{
 const pairs=Array(50).fill(0),reasons={};let n=0,depth=0,extended=0,advanced=0,added=0;
 for(let i=1;i<=100;i++){
  const g=JSON.parse(z.gunzipSync(fs.readFileSync('logs/'+r.id+'-'+i+'.json.gz')));
  assert.equal(g.jobId,i);
  pairs[(i-1)>>1]+=g.result==='*'?NaN:g.result==='1/2-1/2'?0.5:Number((g.white==='v67')===(g.result==='1-0'));
  for(const m of g.moves)if(m.model==='v67'&&m.legalMoves>1){
   n++;const s=m.search;
   depth+=s.fullRootDepth;
   if(s.grant>0){
    extended++;added+=s.grant;
    reasons[s.trigger]=(reasons[s.trigger]||0)+1;
    if(s.fullRootDepth>s.grantedAt)advanced++;
   }
  }
 }
 return {...r,pairs,depth:depth/n,extended,advanced,reasons,added,n};
});
const notes=['## Comparison with unchanged Margin',''];
for(const r of out.slice(0,2)){
 const diff=r.pairs.map((v,i)=>v-out[2].pairs[i]);
 const totals=[1,0,-1].map(k=>diff.filter(v=>Math.sign(v)===k).length);
 notes.push(r.name+' scored '+(r.points-out[2].points)+' points relative to Margin. Opening pairs better / equal / worse — '+totals.join(' / ')+'. Mean full depth '+r.depth.toFixed(2)+' versus '+out[2].depth.toFixed(2)+'.','');
}
notes.push('Focus completed a deeper iteration on '+out[0].advanced+' of '+out[0].extended+' extended turns.');
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,notes.join('\n'));
fs.writeFileSync('results-comparison.json',JSON.stringify(out,null,2));
fs.appendFileSync(process.env.GITHUB_OUTPUT,'ids='+out.filter(r=>r.pass).map(r=>r.id).join(',')+'\n');
