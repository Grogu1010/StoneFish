'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),z=require('node:zlib');
const [batch,id]=process.argv.slice(2),file='results-'+batch+'.json';
const [r]=JSON.parse(fs.readFileSync(file));
assert.equal(r.id,+id);
let moves=0,depth=0,retries=0,grants=0,advanced=0;
const pairs=Array(50).fill(0);
for(let i=1;i<=100;i++){
 const g=JSON.parse(z.gunzipSync(fs.readFileSync('logs/'+id+'-'+i+'.json.gz')));
 assert.equal(g.jobId,i);
 pairs[(i-1)>>1]+=g.result==='*'?NaN:g.result==='1/2-1/2'?0.5:Number((g.white==='v67')===(g.result==='1-0'));
 for(const m of g.moves)if(m.model==='v67'&&m.legalMoves>1&&m.search){
  moves++;depth+=m.search.fullRootDepth||0;retries+=m.search.aspirationResearches||0;
  if(m.search.windowGrant>0){grants++;advanced+=+(m.search.fullRootDepth>m.search.grantDepth)}
 }
}
assert(moves>0);
if(!r.u)assert.equal(pairs.reduce((a,b)=>a+b,0),r.points);
Object.assign(r,{pairs,moves,meanDepth:depth/moves,retries,grants,advanced});
fs.writeFileSync(file,JSON.stringify([r]));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\nMean full depth '+r.meanDepth.toFixed(2)+'. Search retries '+retries+' over '+moves+' non-forced moves. Completed another full depth on '+advanced+' of '+grants+' Window extensions.\n');
