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

// Deterministic sparse corpus: mix edge-king positions, blocked pawns and
// extra pieces. Exclude impossible checks on the side that just moved.
let rng=0x5eedcafe;
function rand(n){rng=(Math.imul(rng,1664525)+1013904223)>>>0;return (rng>>>8)%n;}
function fenFrom(b,side){
 const ranks=[];
 for(let y=7;y>=0;y--){
  let run=0,line='';
  for(let x=0;x<8;x++){
   const p=b[y*8+x];
   if(!p){run++;continue;}
   if(run){line+=run;run=0;}line+=p;
  }
  if(run)line+=run;ranks.push(line);
 }
 return ranks.join('/')+' '+side+' - - 0 1';
}
let checked=0,draws=0,nonbare=0,altered=0;
for(let i=0;i<4000&&checked<1000;i++){
 const b=Array(64).fill('');
 const mirror=i%2===1,side=mirror?'w':'b';
 const put=(sq,p)=>{b[mirror?63-sq:sq]=mirror?(p===p.toUpperCase()?p.toLowerCase():p.toUpperCase()):p;};
 if(i%3===0){
  put(56,'k');put(50,'K');put(48,'p');put(40,'P');
 }else{
  const edge=[0,7,56,63,8,15,48,55,1,6,57,62];
  put(edge[rand(edge.length)],'k');
  let sq=rand(64);while(b[mirror?63-sq:sq])sq=rand(64);put(sq,'K');
 }
 const max=6-b.filter(Boolean).length;
 const n=rand(max+1);
 for(let j=0;j<n;j++){
  let sq=rand(64);while(b[mirror?63-sq:sq])sq=rand(64);
  const types=(sq<8||sq>=56)?'NBRQnbrq':'PNBRQpnbrq';
  put(sq,types[rand(types.length)]);
 }
 const fen=fenFrom(b,side),g=new cs[0].Chess(fen);
 if(g.in_check()||g._isAttacked(g.kingSq[-g.side],g.side))continue;
 const terminal=g.fastMoves().length===0;
 const ownCount=b.filter(p=>p&&(side==='w'?p===p.toUpperCase():p===p.toLowerCase())).length;
 const scores=cs.map(c=>{
  const g2=new c.Chess(fen),{W,loadFromGame}=c.__sparseAudit;
  loadFromGame(g2,1);W.clearSearchTables();W.prepareSearch();
  const state=Array.from({length:14},(_,i)=>W.debugState(i));
  const score=W.debugSparseQ(-31000,31000);
  assert.deepEqual(Array.from({length:14},(_,i)=>W.debugState(i)),state);
  return score;
 });
 if(terminal){draws++;if(ownCount>1)nonbare++;assert.equal(scores[1],0,fen);}
 else assert.equal(scores[1],scores[0],fen);
 if(scores[0]!==scores[1]){altered++;assert.ok(terminal,fen);}
 checked++;
}
assert.ok(checked>=500&&nonbare>=10,{checked,nonbare});
console.log(JSON.stringify({type:'corpus-summary',checked,draws,nonbare,altered,note:'Deterministic synthetic sparse positions; not a game sample.'}));
