'use strict';
// A shallower *speculative null probe* for materially rich, clear cut
// nodes. Keep the old depth for every real-move verification and retain
// all original eligibility/abort/endgame conditions. This is a search
// heuristic, not an exact equivalence or a guaranteed speedup.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const file=path.join(__dirname,'wasm_v64_search.cjs');
let s=fs.readFileSync(file,'utf8');
const a="d.set('score', d.neg(d.call('alphaBeta', d.sub(d.sub(d.get('depth'), d.i32(1)), d.get('R')),";
assert.equal(s.split(a).length,3);
let count=0;
s=s.replaceAll(a,()=>{const margin=count++===0?"d.sub(d.get('lazy'),d.i32(260))":"d.get('staticEval')";
const extra="d.ifVal(d.and(d.get('cutNode'),d.and(d.ge(d.get('depth'),d.i32(10)),d.and(d.lt(d.gget('halfmove'),d.i32(60)),d.and(d.ge(d.gget('incWPhase'),d.i32(4)),d.and(d.ge(d.gget('incBPhase'),d.i32(4)),d.ge(d.sub("+margin+",d.get('beta')),d.i32(160))))))),T_I32,d.i32(1),d.i32(0))";
return "d.set('score', d.neg(d.call('alphaBeta', d.sub(d.sub(d.sub(d.get('depth'), d.i32(1)), d.get('R')), "+extra+"),";});
assert.equal(count,2);
fs.writeFileSync(file,s);
