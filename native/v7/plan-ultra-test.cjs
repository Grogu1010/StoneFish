'use strict';
const assert = require('node:assert/strict');
const {observe, repeated, review} = require('./gravity-ultra.cjs');
const {rules} = require('./plan-match.cjs');
const {compare} = require('./plan-ultra-audit.cjs');
const {Chess} = rules();

function sequence(values,repeat=false) {
  let last;
  for(const score of values)last=observe(last?.state,score,true,repeat);
  return last;
}
assert(!sequence([-800,-800]).reason);
assert(!sequence([400,400,400],true).reason);
assert(!sequence([50,50,50]).reason);
assert.equal(sequence([50,50,50],true).reason,'repeat');
assert.equal(sequence([-700,-700,-700]).reason,'deficit');
assert.equal(sequence([220,220,220,70,45,40]).reason,'decline');
assert.equal(sequence([-170,-175,-190,-205,-220,-280]).reason,'drift');
assert(!sequence(Array(5).fill(-520)).reason);
assert.equal(sequence(Array(6).fill(-520)).reason,'passive');
assert(!observe(sequence(Array(5).fill(-520)).state,-520,false,false).reason);
assert.equal(observe(null,29995,true,false).state,null);

const g=new Chess();
for(const u of ['g1f3','g8f6','f3g1'])assert(g.move({from:u.slice(0,2),to:u.slice(2)}));
const snapshot=()=>JSON.stringify([g.fen(),g.historyStack,[...g.positionCounts],g.kingSq]);
const before=snapshot();
const moves=g.fastMoves(),back=moves.find(m=>g._alg(m.from)==='f6'&&g._alg(m.to)==='g8');
assert(repeated(g,back));
assert(!repeated(g,moves.find(m=>m.piece===1)));
assert.equal(snapshot(),before);

const memory=new Uint8Array([1,2,3]);
let n=0;
const rows=[back,...moves.filter(m=>m.piece===1).slice(0,2)].map((m,i)=>({
  word:i+1,utility:0,plan:{m,quiet:true,v:[],reply:{checks:0,threats:0,count:20}}
}));
const options={game:g,roots:Int32Array.of(1,2,3),rows,best:1,score:35,depth:18,
  nodes:()=>n,cycle:()=>({fresh:true,risk:0}),memory,probe:(i,d,lo,hi)=>{
    n++;memory[0]=99;
    // A shallow fail-high must never select a refuted move.
    return i===0?35:i===1?(d<18?200:-600):34;
  }};
assert(!review(options).info);
assert.equal(n,0);
const prior=sequence([35,35]).state;
const picked=review({...options,prior});
assert(picked.info.changed);
assert.equal(picked.info.word,3);
assert.equal(picked.info.nodes,n);
assert.deepEqual([...memory],[1,2,3]);
assert(!review({...options,prior,probe:i=>i?-500:35}).info.changed);
assert(!review({...options,prior,cycle:()=>({fresh:false})}).info.changed);
assert.throws(()=>review({...options,prior,probe:()=>{memory[1]=4;throw Error('failed probe');}}));
assert.equal(snapshot(),before);
assert.deepEqual([...memory],[1,2,3]);

const row={side:'white',outcome:'white',moves:[['g1f3'],['g8f6']]};
assert(compare(row,row).identical);
assert.equal(compare(row,{...row,moves:[['g1f3'],['b8c6']]}).divergence.by,'v6.7');
assert.equal(compare(row,{...row,moves:[['d2d4']]}).divergence.ply,1);
assert(!compare(row,{...row,moves:[['g1f3']]}).identical);
console.log('Gravity Ultra I signal, tactical veto, state restoration and full-line comparisons passed');
