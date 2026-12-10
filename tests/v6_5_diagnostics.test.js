'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {analyze}=require('../benchmarks/v6_5_diagnostics.cjs');
function game(id,outcome='draw'){
 const trace=Array.from({length:8},(_,i)=>({move:'a2a3',side:i%2?'v64':'v65',score:i===6?-50:200,ms:i%2?200:100,nodes:1000,depth:8,fullRootDepth:8,convergence:false}));
 return {id,opening:'fixture',outcome,termination:'repetition',truncated:false,plies:8,trace,v65Moves:4,v64Moves:4,v65Ms:400,v64Ms:800,v65Nodes:4000,v64Nodes:4000,v65Depth:32,v64Depth:32,v65EvalHits:0,v65EvalMisses:0,v64EvalHits:0,v64EvalMisses:0,v65TTEvalHits:0};
}
test('diagnostics pool natural move time and identify draw and reported score swings',()=>{
 const x=analyze([game(1)]);
 assert.equal(x.summary.speedup,2);assert.equal(x.termination.repetition,1);
 assert.equal(x.byOutcome.draw.reportedAdvantageDraws,1);assert.equal(x.details[0].largestReportedScoreDrop.drop,250);
 assert.equal(x.stages.opening.v65.avgMs,100);assert.equal(x.stages.late.v65.avgMs,null);
});
test('diagnostics reject missing or repeated game records',()=>{
 const g=game(1);
 assert.throws(()=>analyze([g,g]),/Duplicate/);
 assert.throws(()=>analyze([{...g,trace:[]}]),/Missing game trace/);
 assert.throws(()=>analyze([{...g,truncated:true}]),/Incomplete/);
});
