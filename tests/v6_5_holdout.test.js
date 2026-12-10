'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {games}=require('../benchmarks/v6_5_holdout.cjs');
const {games:old}=require('../benchmarks/v6_2_zero_100.cjs');
test('frozen holdout has 50 legal, distinct new positions, each in both colors',()=>{
 const ctx=vm.createContext({console,performance});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'..','StonefishChess.js'),'utf8')+'\nglobalThis.Chess=Chess;',ctx);
 const pos=line=>{
  const g=new ctx.Chess();
  for(const m of line.split(' '))assert.ok(g.move({from:m.slice(0,2),to:m.slice(2)}),'Illegal move '+m+' in '+line);
  assert.equal(g.game_over(),false);
  return g.fen().split(' ').slice(0,4).join(' ');
 };
 const seen=new Set(old.filter(g=>g.zeroSide===1).map(g=>pos(g.opening)));
 assert.equal(games.length,100);assert.equal(new Set(games.map(g=>g.id)).size,100);
 assert.equal(new Set(games.map(g=>g.family)).size,10);
 for(let i=0;i<games.length;i+=2){
  const a=games[i],b=games[i+1];assert.equal(a.opening,b.opening);assert.equal(a.zeroSide,1);assert.equal(b.zeroSide,-1);
  const fen=pos(a.opening);assert.ok(!seen.has(fen),'Repeated or development position: '+a.opening);seen.add(fen);
 }
});
