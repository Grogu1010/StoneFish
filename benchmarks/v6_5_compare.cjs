'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {summarize}=require('./v6_5.cjs');
const points={win:1,draw:0.5,loss:0};
function readShard(file){
 const rows=fs.readFileSync(file,'utf8').split(/\r?\n/).filter(l=>l.startsWith('{')).map(JSON.parse);
 const suites=rows.filter(r=>r.type==='suite');
 assert.equal(suites.length,1,'Expected one suite in '+file);
 return {suite:suites[0],results:rows.filter(r=>r.type==='game')};
}
function pool(shards){
 assert.ok(shards.length,'No shards');
 const first=shards[0].suite;
 const games=new Map(),pairs=new Map();
 for(const {suite,results} of shards){
  assert.equal(suite.mode,'default');assert.equal(suite.split,'development');
  for(const k of ['candidateHash','baselineHash','bundleHash']){
   assert.match(suite[k],/^[0-9a-f]{64}$/);assert.equal(suite[k],first[k],k+' mismatch');
  }
  assert.equal(results.length,suite.games,'Incomplete shard');
  assert.deepEqual(results.map(g=>g.id).sort((a,b)=>a-b),[...suite.ids].sort((a,b)=>a-b));
  for(const g of results){
   assert.ok(!games.has(g.id),'Duplicate game');
   assert.ok(Object.hasOwn(points,g.outcome));assert.equal(g.truncated,false);
   assert.ok([1,-1].includes(g.v65Side));assert.ok(typeof g.opening==='string'&&g.opening.length);
   for(const k of ['v64Moves','v65Moves','v64Ms','v65Ms'])assert.ok(Number.isFinite(g[k])&&g[k]>0,k);
   games.set(g.id,g);
   const p=pairs.get(g.opening)||[];p.push(g.v65Side);pairs.set(g.opening,p);
  }
 }
 assert.ok(games.size>0);
 assert.ok([...pairs.values()].every(p=>p.length===2&&p[0]===-p[1]),'Incomplete color pairs');
 return {games,baselineHash:first.baselineHash,candidateHash:first.candidateHash};
}
function report(controlShards,candidateShards){
 const a=pool(controlShards),b=pool(candidateShards);
 assert.equal(a.baselineHash,b.baselineHash,'Different v6.4 baselines');
 assert.equal(a.games.size,b.games.size,'Different sample sizes');
 const changes={},termination={control:{},candidate:{}},deltas=new Map();
 for(const [id,x] of a.games){
  const y=b.games.get(id);assert.ok(y,'Missing paired game '+id);
  assert.equal(x.opening,y.opening);assert.equal(x.v65Side,y.v65Side);
  const transition=x.outcome+'->'+y.outcome;
  changes[transition]=(changes[transition]||0)+1;
  for(const [k,g] of [['control',x],['candidate',y]])if(g.outcome==='draw')termination[k][g.termination]=(termination[k][g.termination]||0)+1;
  const pair=deltas.get(x.opening)||[];pair.push(points[y.outcome]-points[x.outcome]);deltas.set(x.opening,pair);
 }
 const stats=p=>{
  const rows=[...p.games.values()],summary=summarize(rows,'default');
  const sum=k=>rows.reduce((s,g)=>s+g[k],0);
  const latency=sum('v65Ms')/sum('v65Moves'),baseline=sum('v64Ms')/sum('v64Moves');
  const speed=baseline/latency,score=(summary.win+summary.draw/2)/rows.length;
  return {hash:p.candidateHash,games:rows.length,wins:summary.win,draws:summary.draw,losses:summary.loss,score,speed,latency,baseline,medianMs:summary.v65MedianMs,p95Ms:summary.v65P95Ms,goals:{speed:speed>=2.5,score:score>=5/6,ratio:summary.win>0&&summary.win>=5*summary.loss}};
 };
 const control=stats(a),candidate=stats(b);
 const pairDeltas=[...deltas.values()].map(p=>(p[0]+p[1])/2);
 const mean=pairDeltas.reduce((s,x)=>s+x,0)/pairDeltas.length;
 const se=pairDeltas.length>1?Math.sqrt(pairDeltas.reduce((s,x)=>s+(x-mean)**2,0)/(pairDeltas.length*(pairDeltas.length-1))):null;
 return {control,candidate,changes,termination,scoreDelta:mean,approximatePairedInterval:se===null?null:[Math.max(-1,mean-2.2*se),Math.min(1,mean+2.2*se)],relativeNormalizedSpeed:candidate.speed/control.speed,paretoImprovement:candidate.speed>=control.speed&&candidate.score>=control.score&&(candidate.speed>control.speed||candidate.score>control.score),note:'Development screening only. Different runners and game trajectories can affect timing; normalized speed is relative to the v6.4 opponent on each run. Final holdout remains mandatory.'};
}
if(require.main===module){
 const args=process.argv.slice(2),i=args.indexOf('--vs');assert.ok(i>0&&i<args.length-1,'Usage: control-shard... --vs candidate-shard...');
 console.log(JSON.stringify(report(args.slice(0,i).map(readShard),args.slice(i+1).map(readShard)),null,2));
}
module.exports={report,pool};
