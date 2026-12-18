'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const wasm=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('strategy.wasm')),{}).exports;
const bit=i=>1n<<BigInt(i);
function raw(fen){
 const c=fen.split(' ')[0].split('/').reverse().join('').replace(/[1-8]/g,n=>'.'.repeat(+n));
 const bits=t=>[...c].reduce((a,v,i)=>a|(t(v)?bit(i):0n),0n);
 const all=bits(x=>x!=='.');
 return [1,0].map(w=>wasm.bishopStructure(bits(x=>x===(w?'P':'p')),bits(x=>x===(w?'B':'b')),all,w));
}
function engine(file){
 const c=vm.createContext({atob,Buffer,console,performance});
 for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra',file])vm.runInContext(fs.readFileSync(f+'.js','utf8'),c);
 return {Chess:vm.runInContext('Chess',c),arm:c.ARMX_1_6,e:c.createStonefishV67Engine()};
}
const old=engine('control16'),next=engine('v6_7'),{Chess,arm}=next;
assert.equal(arm.version,'1.6');
const pos=(fen)=>new Chess(fen+' - - 0 1');
const plan=b=>arm.plan(b,{phase:15,pieces:12},0);
assert.equal(plan(new Chess()).trade,-1);
const white=pos('4k3/8/8/4n3/8/3B1B2/2P1P3/4K3 w');
// d3 and f3 share a colour. A promoted bishop must not create a false pair.
assert.equal(plan(white).trade,-1);
const blocked=pos('4k3/8/8/8/8/3p4/3P1P2/2B1KB2 w');
assert.equal(plan(blocked).trade,2);
assert.equal(plan(blocked).keep,5);
const mirror=pos('2b1kb2/3p1p2/3P4/8/8/8/8/4K3 b');
assert.equal(plan(mirror).trade,58);
assert.equal(plan(mirror).keep,61);
const trade=pos('4k3/8/8/8/1p6/n2p4/3P1P2/2B1KB2 w');
assert(trade.fastMoves().some(m=>m.from===2&&m.to===16));
assert(arm.priority(trade,plan(trade),2,16)>0);
assert(trade.move({from:'c1',to:'a3'}));
assert(trade.move({from:'b4',to:'a3'}));
assert.equal(plan(trade).keep,5);assert.equal(plan(trade).chain,0);
const open=pos('4k3/8/8/8/1P6/8/2P5/4KB2 w');
assert.equal(plan(open).chain,0);
assert(arm.priority(open,plan(open),10,18)>0);
const black=pos('4kb2/2p5/8/1p6/8/8/8/4K3 b');
assert.equal(plan(black).chain,1);
assert(arm.priority(black,plan(black),50,42)>0);
const chain='4k3/8/8/8/1P6/2P5/8/4KB2';
const obstructed='4k3/8/8/8/1P6/2P5/8/2B1K3';
assert(raw(chain)[0]>raw(obstructed)[0]);
assert.equal(raw(chain)[0],raw('4kb2/8/2p5/1p6/8/8/8/4K3')[1]);
assert.equal(plan(pos('4k3/8/8/8/1P6/8/2P5/4K3 w')).chain,-1);
const mate=pos('7k/5Q2/6K1/8/8/8/3P4/2B5 w');
const best=next.e.getStonefishV67Move(mate,{nodes:131072});
assert(mate.move(best));assert(mate.in_checkmate());
const boards=[];
for(let seed=1;seed<=8;seed++){
 const b=new Chess();let z=seed;
 for(let ply=0;ply<72&&!b.game_over();ply++){
  if(ply%6===0)boards.push(b.fen());
  const moves=b.fastMoves();z=(Math.imul(z,1664525)+1013904223)>>>0;
  b._applyRaw(moves[z%moves.length],true);
 }
}
const ms=[0,0],depth=[0,0],nodes=[0,0];let n=0,active=0;
for(const [i,fen] of boards.entries()){
 for(const k of i%2?[1,0]:[0,1]){
  const {Chess,e}=k?next:old;
  const b=new Chess(fen);e.stonefishV67ResetSearch();
  const t=performance.now(),move=e.getStonefishV67Move(b,{nodes:131072}),elapsed=performance.now()-t;
  assert.equal(b.fen(),fen);assert(b.move(move));
  if(i>=4){ms[k]+=elapsed;depth[k]+=e.SF67_LAST_SEARCH.depth;nodes[k]+=e.SF67_LAST_SEARCH.nodes}
 }
 if(i>=4)n++;
 if(i%8===0){
  const b=new Chess(fen),before=b.fen();
  next.e.stonefishV67ResetSearch();
  const move=next.e.getStonefishV67Move(b),s=next.e.SF67_LAST_SEARCH;
  assert.equal(b.fen(),before);assert(b.move(move));
  if(s.armxVersion==='1.6'&&s.strategyChanges>0)active++;
 }
}
assert(n>=60&&active>0);
console.log('Checks passed',JSON.stringify({n,active,ms,relative:ms[0]/ms[1],depth,nodes}));
