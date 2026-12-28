'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const Planner=require('./planner.cjs');
const Chess=vm.runInThisContext(fs.readFileSync('StonefishChess.js','utf8')+';Chess');
const start=new Chess();
const at=(g,uci,phase=6,score=0)=>{
  const r=Planner.evaluate(g,phase,score).find(d=>d.m.from===g._sq(uci.slice(0,2))&&d.m.to===g._sq(uci.slice(2,4)));
  assert(r,uci);return r;
};
assert(at(start,'e2e4').v[1]>at(start,'a2a3').v[1]);
assert(at(start,'g1f3').v[2]>0);
const italian=new Chess();
for(const u of ['e2e4','e7e5','g1f3','b8c6'])assert(italian.move({from:u.slice(0,2),to:u.slice(2)}));
assert(at(italian,'f1c4').v[5]>0);
assert(at(italian,'f3g1').v[3]<0);
const snap=(fen,s=1)=>Planner.snapshot(new Chess(fen),6).side(s);
assert(snap('7k/8/8/8/8/8/3P4/2B3K1 w - - 0 1').f[21]<
       snap('7k/8/8/8/8/8/4P3/2B3K1 w - - 0 1').f[21]);
assert(snap('7k/8/3N4/2P5/8/8/8/K7 w - - 0 1').f[40]>0);
assert.equal(snap('7k/2p5/3N4/2P5/8/8/8/K7 w - - 0 1').f[40],0);
assert(snap('7k/8/8/8/8/8/4R3/K7 w - - 0 1').f[91]>0);
assert(snap('7k/8/8/8/3b4/8/8/K2R4 w - - 0 1').f[99]>0);
assert(snap('7k/P7/8/8/8/8/8/4K3 w - - 0 1').f[113]>0);
assert(snap('8/8/4k3/8/4K3/8/P7/8 b - - 0 1').f[111]>0);
assert(snap('k7/P7/8/8/8/8/8/2B1K3 b - - 0 1',-1).f[117]>0);
assert(snap('2K5/2P3k1/8/8/4R3/8/7r/8 w - - 0 1').f[116]>0);
assert(snap('7k/8/8/8/8/8/2r5/K7 w - - 0 1').f[119]<4);
const mate=new Chess('7k/8/5KQ1/8/8/8/8/8 w - - 0 1');
assert(at(mate,'g6g7').mate);
assert(at(mate,'g6f7',6,600).draw);
assert(at(mate,'g6f7',6,600).v[125]<0);
const state=g=>JSON.stringify([g.fen(),g.historyStack,g.kingSq,[...g.positionCounts]]);
const samples=[start,italian,mate,new Chess('4k3/P7/8/8/8/8/7p/4K3 w - - 0 1'),
  new Chess('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1'),new Chess('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1')];
for(const g of samples)for(let phase=1;phase<=6;phase++){
  const key=state(g),rows=Planner.evaluate(g,phase,-250);
  assert.equal(key,state(g));
  assert.equal(rows.length,g.fastMoves().length);
  assert(rows.every(r=>r.v.every(Number.isFinite)&&Number.isFinite(r.priority)));
  assert.deepEqual(rows,Planner.evaluate(g,phase,-250));
  assert.equal(key,state(g));
}
console.log('Strategic fixtures and 36 phase/position state checks passed');
// Recorded signal activation regressions. Each expected sign is relative to
// the moving side. These are not engine labels for the best chess move.
const fixtures=require('./plan-fixtures.json');
assert.deepEqual(fixtures.map(r=>r[0]),Array.from({length:150},(_,i)=>i+1));
const cache=new Map();
for(const [id,fen,history,score,uci,expected] of fixtures){
  const key=JSON.stringify([fen,history,score]),g=new Chess(fen);
  for(const u of history)assert(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]||'q'}));
  if(!cache.has(key))cache.set(key,Planner.evaluate(g,6,score));
  const row=cache.get(key).find(({m})=>g._alg(m.from)+g._alg(m.to)+(g._typeChar(m.promotion)||'')===uci);
  assert(row,'missing move '+id);
  assert.equal(Math.sign(row.v[id]),expected,'signal '+id);
}
console.log('All 150 recorded feature activations reproduced');
