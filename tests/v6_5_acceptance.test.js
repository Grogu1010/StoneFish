'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {evaluate}=require('../benchmarks/v6_5_acceptance.cjs');
const {games,bookHash}=require('../benchmarks/v6_5_holdout.cjs');
function fixture(w,d,l,speed=2.5){
 const results=Array.from({length:w+d+l},(_,i)=>({type:'game',id:games[i].id,opening:games[i].opening,v65Side:games[i].zeroSide,
 outcome:i<w?'win':i<w+d?'draw':'loss',truncated:false,v65Ms:100,v64Ms:100*speed,v65Moves:1,v64Moves:1,
 v65Nodes:100,v64Nodes:100,v65Depth:10,v64Depth:10,v65EvalHits:0,v64EvalHits:0,v65EvalMisses:0,v64EvalMisses:0,v65TTEvalHits:0}));
 return {suite:{mode:'default',split:'holdout',bookHash,candidateHash:'a'.repeat(64),baselineHash:'b'.repeat(64),bundleHash:'c'.repeat(64),games:results.length,ids:results.map(r=>r.id)},results};
}
test('acceptance uses both strength gates and unrounded speed',()=>{
 assert.equal(evaluate([fixture(80,10,10)]).pass,true);
 assert.equal(evaluate([fixture(40,52,8)]).checks.score,false);
 assert.equal(evaluate([fixture(80,10,10,2.4999)]).checks.speed,false);
 assert.equal(evaluate([fixture(0,100,0)]).checks.ratio,false);
 assert.equal(evaluate([fixture(10,2,0)]).checks.sample,false);
});
test('reject unfinished, duplicate, mismatched and non-default records',()=>{
 const x=fixture(80,10,10);
 assert.throws(()=>evaluate([x,x]),/Duplicate/);
 const y=fixture(80,10,10);y.results[0].truncated=true;assert.throws(()=>evaluate([y]),/Unfinished/);
 const z=fixture(80,10,10);z.suite.mode='equal-time';assert.throws(()=>evaluate([z]),/default holdout/);
 const t=fixture(80,10,10);t.results[1].v65Side=t.results[0].v65Side;assert.throws(()=>evaluate([t]),/frozen holdout manifest/);
 const q=fixture(80,10,10);q.suite.candidateHash='d'.repeat(64);assert.throws(()=>evaluate([x,q]),/candidateHash/);
});

test('reject wrong holdout book and non-manifest positions',()=>{
 const x=fixture(80,10,10);x.suite.bookHash='0'.repeat(64);assert.throws(()=>evaluate([x]),/book mismatch/);
 const y=fixture(80,10,10);y.results[0].opening='a2a3';assert.throws(()=>evaluate([y]),/manifest/);
});
