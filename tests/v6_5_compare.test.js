'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {report,pool}=require('../benchmarks/v6_5_compare.cjs');
function fixture(hash,outcomes,latency=100){
 const games=outcomes.map((outcome,i)=>({id:i+1,opening:'a',v65Side:i%2?-1:1,outcome,termination:outcome==='draw'?'repetition':'checkmate',truncated:false,v64Moves:2,v65Moves:2,v64Ms:400,v65Ms:latency*2,v64Nodes:100,v65Nodes:100,v64Depth:20,v65Depth:20,v64EvalHits:0,v65EvalHits:0,v64EvalMisses:0,v65EvalMisses:0,v65TTEvalHits:0,times:{v64:[200,200],v65:[latency,latency]}}));
 return [{suite:{mode:'default',split:'development',candidateHash:hash.repeat(64),baselineHash:'a'.repeat(64),bundleHash:hash.repeat(64),games:games.length,ids:games.map(g=>g.id)},results:games}];
}
test('paired comparison preserves outcomes and distinguishes real improvement',()=>{
 const c=fixture('b',['draw','draw']),n=fixture('c',['win','draw'],75);
 const x=report(c,n);
 assert.equal(x.control.speed,2);assert.equal(x.candidate.speed,200/75);
 assert.equal(x.scoreDelta,0.25);assert.equal(x.changes['draw->win'],1);assert.equal(x.termination.candidate.repetition,1);
 assert.equal(x.paretoImprovement,true);assert.equal(x.candidate.goals.score,false);
 assert.equal(report(c,fixture('c',['win','draw'],150)).paretoImprovement,false);
});
test('reject mismatched and incomplete comparisons',()=>{
 const c=fixture('b',['draw','draw']);
 const n=fixture('c',['win','draw']);
 n[0].results[0].v65Side=-1;
 assert.throws(()=>report(c,n),/color pairs/);
 const missing=fixture('c',['win','draw']);missing[0].results.pop();
 assert.throws(()=>pool(missing),/Incomplete shard/);
 const other=fixture('c',['win','draw']);other[0].suite.baselineHash='d'.repeat(64);
 assert.throws(()=>report(c,other),/Different v6.4/);
 const truncated=fixture('c',['win','draw']);truncated[0].results[0].truncated=true;
 assert.throws(()=>pool(truncated));
});
