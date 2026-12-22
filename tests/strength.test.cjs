'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {M}=require('../scripts/wasm_v67_layout.cjs');
const {initV67TablesInWasmMemory}=require('../scripts/build_v6_7.cjs');
const {buildWorkerBundle}=require('../worker-assets.cjs');
const bytes=fs.readFileSync('strength.bin');
const weight=(r,i)=>bytes.readInt16LE(256*r+2*i);
const Chess=vm.runInNewContext(fs.readFileSync('StonefishChess.js','utf8')+'\nChess');
function scalar(g){
  let phase=0,mg=0,eg=0;
  const ids=[];
  for(let i=0;i<64;i++){
    const p=g.boardState[i];
    if(!p)continue;
    phase+=[0,0,1,1,2,4,0][Math.abs(p)];
    ids.push((p*g.side>0?0:384)+64*(Math.abs(p)-1)+(g.side===1?i:i^56));
  }
  const bucket=Math.min(2,Math.floor(phase/8)), head=769+2*bucket;
  for(let j=0;j<128;j++){
    let a=weight(768,j),b=a;
    for(const id of ids){
      a+=weight(id,j);b+=weight((id<384?id+384:id-384)^56,j);
    }
    a=Math.max(0,Math.min(128,a))**2;b=Math.max(0,Math.min(128,b))**2;
    mg+=a*weight(head,j)+b*weight(head+1,j);
    eg+=a*weight(head+2,j)+b*weight(head+3,j);
  }
  phase=Math.min(24,phase)-8*bucket;
  return (((8-phase)*(mg>>8)+phase*(eg>>8))/2048)|0;
}
test('Strength SIMD and stack match independent scalar inference, including special moves',()=>{
  const wasm=fs.readFileSync('native/v7/strength.wasm');
  const w=new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports;
  const buf=w.memory.buffer;
  initV67TablesInWasmMemory(buf);
  const evals=new Set();
  for(const fen of [undefined,'r3k2r/ppp2ppp/8/3pP3/8/8/PPP2PPP/R3K2R w KQkq d6 0 16',
      '4k3/P6P/8/8/8/8/1p4p1/3RK3 w - - 0 1','r3k2r/ppp2ppp/8/8/8/8/PPP2PPP/R3K2R b KQkq - 0 12']){
    const g=new Chess(fen);
    new Int8Array(buf,M.board,64).set(g.boardState);
    new Int32Array(buf,M.params,16).set([g.side,g.castling,g.ep,g.halfmove,g.kingSq[1],g.kingSq[-1],0,115,0,1,1,1,2,2,6]);
    w.preparePosition(0,0);
    const n=w.prepareSearch();
    const verify=()=>{
      const delta=scalar(g);
      evals.add(delta);
      assert.equal(w.pulseDelta(),delta,g.fen());
    };
    verify();
    for(const m of new Int32Array(buf,M.rootMoveBuf,n)){
      const a=g.fastMoves().find(r=>r.from===(m&63)&&r.to===((m>>6)&63)&&r.promotion===((m>>18)&7));
      assert.ok(w.makeMove(m,0,+g.in_check()));
      g._applyRaw(a,false);
      verify();
      w.unmakeMove(m,0);g._undoRaw();
      verify();
    }
  }
  assert.ok(evals.size>3);
});
