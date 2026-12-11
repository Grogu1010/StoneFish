'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {proveMate}=require('../scripts/v6_5_mate_proof.cjs');
const c=vm.createContext({console});vm.runInContext(fs.readFileSync('StonefishChess.js','utf8')+'\n;globalThis.Chess=Chess;',c);
function graph(length,{draw=false,escape=false}={}){
 const g={side:1,halfmove:0,positionCounts:new Map([['0',1]]),i:0,stack:[],
 fastPositionKey(){return String(this.i);},_insufficientMaterial(){return false;},in_check(){return this.i===length&&!draw;},
 fastMoves(){return this.i>=length?[]:[{from:0,to:1},...(escape&&this.i===1?[{from:0,to:2}]:[])];},
 fastGivesCheck(){return false;},
 _applyRaw(m){this.stack.push(this.i);this.i=m.to===2?length+1:this.i+1;this.side=-this.side;this.halfmove++;const k=this.fastPositionKey();this.positionCounts.set(k,(this.positionCounts.get(k)||0)+1);},
 _undoRaw(){const k=this.fastPositionKey(),n=this.positionCounts.get(k)-1;if(n)this.positionCounts.set(k,n);else this.positionCounts.delete(k);this.i=this.stack.pop();this.side=-this.side;this.halfmove--;}
 };return g;
}
test('general AND/OR proof can certify a 43-ply abstract forced line without changing native depth',()=>{
 const g=graph(43),r=proveMate(g,{maxPlies:63,maxNodes:4096,maxMs:1000,now:()=>0});
 assert.equal(r.proven,true);assert.equal(r.plies,43);assert.ok(r.horizon>32);
 assert.equal(g.i,0);assert.equal(g.side,1);assert.equal(g.stack.length,0);assert.deepEqual([...g.positionCounts],[['0',1]]);
 assert.equal(proveMate(g,{maxPlies:31,maxNodes:4096,maxMs:1000,now:()=>0}).proven,false);
});
test('defender escape, stalemate, repetition and budget cannot yield a false certificate',()=>{
 for(const g of [graph(43,{draw:true}),graph(43,{escape:true})])assert.equal(proveMate(g,{maxNodes:4096,maxMs:1000,now:()=>0}).proven,false);
 const g=graph(43);g.positionCounts.set('1',2);
 assert.equal(proveMate(g,{maxNodes:4096,maxMs:1000,now:()=>0}).proven,false);
 const before=[...g.positionCounts];assert.equal(proveMate(g,{maxNodes:1,maxMs:1000,now:()=>0}).proven,false);assert.deepEqual([...g.positionCounts],before);
});
test('real chess mate proofs legal, history-preserving, and work for either color',()=>{
 for(const fen of ['7k/5Q2/6K1/8/8/8/8/8 w - - 0 1','8/8/8/8/8/6k1/5q2/7K b - - 0 1','6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1']){
  const g=new c.Chess(fen),before=JSON.stringify([...g.positionCounts]);
  const r=proveMate(g,{maxPlies:1,maxNodes:4096,maxMs:1000,now:()=>0});
  assert.equal(r.proven,true,fen);assert.equal(r.plies,1);assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),before);
  g._applyRaw(r.move,true);assert.equal(g.in_checkmate(),true);g._undoRaw();assert.equal(g.fen(),fen);
 }
 const g=new c.Chess();assert.equal(proveMate(g,{maxPlies:3,maxNodes:4096,maxMs:1000,now:()=>0}).proven,false);
});
