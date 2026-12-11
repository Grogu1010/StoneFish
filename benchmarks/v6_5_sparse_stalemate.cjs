'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function ctx(file){
 const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);
 c.stonefishV65EvaluateRaw(new c.Chess());return c;
}
const cs=process.argv.slice(2).map(ctx);
assert.equal(cs.length,2);
const fixtures=[
 ['k7/p1K5/P7/8/8/8/8/8 b - - 0 1',true],
 ['8/8/8/8/8/p7/P1k5/K7 w - - 0 1',true],
 ['k7/p1K5/8/P7/8/8/8/8 b - - 0 1',false],
 ['8/8/8/8/p7/8/P1k5/K7 w - - 0 1',false],
 ['k7/2K5/1Q6/8/8/8/8/8 b - - 0 1',true],
 ['k7/p1K5/8/8/8/8/8/8 b - - 0 1',false]
];
let changed=0,terminal=0;
for(const [fen,expected] of fixtures){
 const vals=cs.map(c=>{
  const g=new c.Chess(fen),hist=JSON.stringify([...g.positionCounts]);
  assert.equal(!g.in_check()&&g.fastMoves().length===0,expected,fen);
  const {W,loadFromGame}=c.__sparseAudit;
  const windows=[[-31000,31000],[-101,-100],[100,101]];
  return windows.map(([alpha,beta])=>{
   loadFromGame(g,1);W.clearSearchTables();W.prepareSearch();
   const state=Array.from({length:14},(_,i)=>W.debugState(i));
   const score=W.debugSparseQ(alpha,beta);
   assert.deepEqual(Array.from({length:14},(_,i)=>W.debugState(i)),state);
   assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),hist);
   return score;
  });
 });
 if(expected){terminal++;assert.deepEqual(vals[1],[0,0,0],fen);}
 else assert.deepEqual(vals[1],vals[0],fen);
 if(JSON.stringify(vals[0])!==JSON.stringify(vals[1]))changed++;
 console.log(JSON.stringify({fen,expected,control:vals[0],candidate:vals[1]}));
}
console.log(JSON.stringify({type:'summary',fixtures:fixtures.length,terminal,changed,note:'Direct qsearch diagnostic, not a match.'}));
