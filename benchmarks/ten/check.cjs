'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
module.exports=function check(code,binary,bishop){
 const ctx=vm.createContext({atob,Buffer,console,performance});
 for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 vm.runInContext(code,ctx);
 const Chess=vm.runInContext('Chess',ctx),arm=ctx.ARMX_1_6,next={e:ctx.createStonefishV67Engine()};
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
const mate=pos('7k/5Q2/6K1/8/8/8/3P4/2B5 w');
const best=next.e.getStonefishV67Move(mate,{nodes:131072});
assert(mate.move(best));assert(mate.in_checkmate());

 let rays=0;
 if(WebAssembly.Module.exports(new WebAssembly.Module(binary)).some(x=>x.name==='diagonalReach')){
  // Use the actual initialised ray tables of a live engine.
  const probe=code.replace('const memBuf=W.memory.buffer;', 'scope.probe=W;const memBuf=W.memory.buffer;');
  assert.notEqual(code,probe);
  vm.runInContext(probe,ctx);ctx.createStonefishV67Engine();
  let bits=0x1234567812345678n;
  for(let i=0;i<64;i++)for(let j=0;j<20;j++){
   bits=BigInt.asUintN(64,bits*6364136223846793005n+1442695040888963407n);
   const occ=j===0?0n:bits;
   let expected=0n;
   for(const df of [-1,1])for(const dr of [-1,1]){
    for(let f=(i&7)+df,r=(i>>3)+dr;f>=0&&f<8&&r>=0&&r<8;f+=df,r+=dr){
     const bit=1n<<BigInt(8*r+f);
     expected|=bit;
     if(occ&bit)break;
    }
   }
   assert.equal(BigInt.asUintN(64,ctx.probe.diagonalReach(i,occ)),expected);
   rays++;
  }
 }
 if(bishop)assert.equal(rays,1280);
 const b=new Chess(),fen=b.fen(),move=next.e.getStonefishV67Move(b);
 assert.equal(next.e.SF67_LAST_SEARCH.armxVersion,'1.6');
 assert.equal(fen,b.fen());assert(b.move(move));
 return {rays,armx:arm.version,mate:true,trade:true,chains:true};
};
