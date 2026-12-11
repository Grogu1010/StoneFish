'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {repetitionRisk}=require('../scripts/build_v6_5_repeat_review.cjs');
const c=vm.createContext({});
vm.runInContext(fs.readFileSync('StonefishChess.js','utf8')+'\n;globalThis.Chess=Chess;',c);
const raw=(g,m)=>g.fastMoves().find(r=>g._alg(r.from)+g._alg(r.to)===m);
const snapshot=g=>JSON.stringify({fen:g.fen(),history:g.historyStack,counts:[...g.positionCounts]});
function probe(g,m,want){const before=snapshot(g),r=raw(g,m);assert.ok(r,m);assert.equal(repetitionRisk(g,r),want,m);assert.equal(snapshot(g),before);}
test('review distinguishes immediate and opponent-reply repetitions',()=>{
 const cycle=['g1f3','g8f6','f3g1','f6g8'];
 const g=new c.Chess(),moves=[...cycle,...cycle];
 for(const m of moves.slice(0,6))assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4)}));
 probe(g,'f3g1',true);probe(g,'b1c3',false);probe(g,'e2e4',false);
 assert.ok(g.move({from:'f3',to:'g1'}));
 probe(g,'f6g8',true);probe(g,'b8c6',false);
});
test('review rejects an immediate stalemate without changing state',()=>{
 const g=new c.Chess('k7/2K5/8/1Q6/8/8/8/8 w - - 0 1');
 probe(g,'b5b6',true);
});
