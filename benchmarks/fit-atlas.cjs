'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {buildV67WasmBytes,initV67TablesInWasmMemory}=require('../scripts/build_v6_7.cjs');
const {M}=require('../scripts/wasm_v67_layout.cjs');
const {names}=require('../scripts/atlas.cjs');
const Chess=vm.runInNewContext(fs.readFileSync('StonefishChess.js','utf8')+'\nChess');
const W=new WebAssembly.Instance(new WebAssembly.Module(buildV67WasmBytes({atlas:'trace'}))).exports;
const buf=W.memory.buffer;
initV67TablesInWasmMemory(buf);
const board=new Int8Array(buf,M.board,64),params=new Int32Array(buf,M.params,16);
const features=new Int32Array(buf,M.moveBuf,names.length);
const seen=new Set(),train=[],test=[];
let games=0;
for(const file of process.argv.slice(2).sort()){
 for(const line of fs.readFileSync(file,'utf8').trim().split('\n')){
  const {fen,moves,openingIndex}=JSON.parse(line);
  const game=new Chess(fen);
  games++;
  for(let i=0;i<moves.length;i++){
    const [uci,score,depth]=moves[i];
    const key=game.fastPositionKey();
    if(!seen.has(key)&&depth>=9&&Math.abs(score)<450&&!game.in_check()
       &&game.boardState[game._sq(uci.slice(2,4))]===0 && uci.length===4){
      seen.add(key);
      board.set(game.boardState);
      params.set([game.side,game.castling,game.ep,game.halfmove,game.kingSq[1],game.kingSq[-1],0,115,0,1,1,1,2,2,6]);
      W.preparePosition(0,0);
      features.fill(0);
      const base=W.evaluate();
      const phase=Math.min(24,board.reduce((v,p)=>v+[0,0,1,1,2,4,0][Math.abs(p)],0))/24;
      if(Math.abs(base)<550&&phase>0){
        const y=(score-base)*game.side;
        const x=Array.from(features,v=>v*phase).concat(Array.from(features,v=>v*(1-phase)));
        (openingIndex%5===0?test:train).push({x,y});
      }
    }
    assert.ok(game.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]}),uci);
  }
 }
}
assert.equal(games,600);
assert.ok(test.length>500 && train.length>3000);
const n=names.length,weights=new Float64Array(2*n);
const residual=({x,y},w)=>x.reduce((a,v,i)=>a-v*w[i],y);
const error=w=>test.reduce((a,r)=>a+Math.abs(residual(r,w)),0)/test.length;
console.log('games, train, validation, original MAE',games,train.length,test.length,error(weights));
// Huber regression with ridge shrinkage. Avoid learning from isolated tactical swings.
for(let iter=0;iter<100;iter++){
 const grad=new Float64Array(n*2),diag=new Float64Array(n*2);
 for(const row of train){
   const e=residual(row,weights), importance=Math.min(1,55/(Math.abs(e)||1));
   for(let k=0;k<2*n;k++){
     const v=row.x[k]*importance;
     grad[k]+=v*e;
     diag[k]+=v*row.x[k];
   }
 }
 for(let k=0;k<2*n;k++){
   const reg=train.length*0.055;
   weights[k]+=0.17*(grad[k]-reg*weights[k])/(diag[k]+reg);
 }
}
const fit=Array.from(weights,v=>Math.round(Math.min(35,Math.max(-35,v))));
console.log('validation fitted MAE',error(fit));
console.log('ATLAS_WEIGHTS '+JSON.stringify(Object.fromEntries(names.map((name,i)=>[name,[fit[i],fit[i+n]]]))));
