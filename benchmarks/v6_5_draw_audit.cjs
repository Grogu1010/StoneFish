'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {M}=require('../scripts/wasm_v64_layout.cjs');
const {fixtures}=require('./v6_5_pawn_guard_fixtures.json');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js','models/v6_5.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
vm.runInContext(common+'\n;globalThis.Chess=Chess;',c);
c.stonefishV65EvaluateRaw(new c.Chess());
const {W,loadFromGame}=c.__drawAudit;
const move=(g,m)=>assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);
let checks=0,draws=0,repeats=0,fifties=0;
function init(g){loadFromGame(g,1);W.prepareSearch();W.debugRememberPath(0);}
function check(g,ply){
 const repetition=(g.positionCounts.get(g.fastPositionKey())||0)>=3,clock=g.halfmove>=100;
 const expected=Number(repetition||clock),actual=W.debugExactDraw(ply);
 assert.equal(actual,expected,JSON.stringify({fen:g.fen(),ply,repetition,clock,expected,actual}));
 checks++;draws+=expected;repeats+=Number(repetition);fifties+=Number(clock);
 return expected;
}
function packed(g,ply,r){
 const n=W.debugGeneratePath(ply),list=new Int32Array(W.memory.buffer,M.moveBuf+ply*256*4,n);
 const m=Array.from(list).find(m=>(m&63)===r.from&&((m>>>6)&63)===r.to&&((m>>>18)&7)===(r.promotion||0));
 assert.ok(m,'Native generator missing legal move '+g.fen());return m;
}
function child(g,ply,r,fn){
 const m=packed(g,ply,r),before=g.fen(),counts=JSON.stringify([...g.positionCounts]),hash=W.debugState(13);
 W.debugRememberPath(ply);
 assert.ok(W.makeMove(m,ply,Number(g.in_check())));
 g._applyRaw(r,true);
 try{
  for(const [i,v] of [g.side,g.castling,g.ep,g.halfmove,g.kingSq[1],g.kingSq[-1]].entries())assert.equal(W.debugState(i),BigInt(v));
  const terminal=check(g,ply+1);if(!terminal)fn();
 }finally{
  g._undoRaw();W.unmakeMove(m,ply);
  assert.equal(g.fen(),before);assert.equal(JSON.stringify([...g.positionCounts]),counts);
  assert.equal(W.debugState(13),hash);
 }
}
function walk(g,ply,depth){
 if(!depth||g.game_over())return;
 for(const r of g.fastMoves())child(g,ply,r,()=>walk(g,ply+1,depth-1));
}
function line(g,moves,ply=0){
 if(!moves.length)return;
 const target=moves[0],r=g.fastMoves().find(r=>g._alg(r.from)+g._alg(r.to)+(r.promotion?g._typeChar(r.promotion):'')===target);
 assert.ok(r,target+' not legal '+g.fen());
 child(g,ply,r,()=>line(g,moves.slice(1),ply+1));
}
const cycle=['g1f3','g8f6','f3g1','f6g8'];
for(const prefix of [0,2,4,6]){
 const g=new c.Chess(),all=[...cycle,...cycle];
 all.slice(0,prefix).forEach(m=>move(g,m));init(g);line(g,all.slice(prefix));
}
const fifty=new c.Chess('7k/8/8/8/8/8/1R6/K7 w - - 96 1');
init(fifty);line(fifty,['b2b3','h8h7','b3b2','h7h8']);
for(const f of fixtures){
 const g=new c.Chess();[f.opening,f.moves].filter(Boolean).join(' ').split(' ').forEach(m=>move(g,m));
 init(g);walk(g,0,4);
}
assert.ok(repeats>=4&&fifties>=1&&checks>1000);
console.log(JSON.stringify({type:'summary',checks,draws,repeats,fifties,fixtures:fixtures.length,exactDrawParity:true}));
