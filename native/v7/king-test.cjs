'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {M}=require('../../scripts/wasm_v67_layout.cjs');
const {initV67TablesInWasmMemory}=require('../../scripts/build_v6_7.cjs');
const bytes=fs.readFileSync(require.resolve('./king-net.bin'));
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
  const wing=s=>[0,0,0,1,1,2,2,2][s%8];
  const a=wing(g.kingSq[1]),b=wing(g.kingSq[-1]);
  const bucket=a===1||b===1?0:a===b?1:2,head=769+4*bucket;
  for(let j=0;j<128;j++){
    let a=weight(768,j),b=a;
    for(const id of ids){
      a+=weight(id,j);b+=weight((id<384?id+384:id-384)^56,j);
    }
    a=Math.max(0,Math.min(128,a))**2;b=Math.max(0,Math.min(128,b))**2;
    mg+=a*weight(head,j)+b*weight(head+1,j);
    eg+=a*weight(head+2,j)+b*weight(head+3,j);
  }
  phase=Math.min(24,phase);
  return ((phase*(mg>>8)+(24-phase)*(eg>>8))/6144)|0;
}
test('King SIMD and stack match independent scalar inference, including special moves',()=>{
  const wasm=fs.readFileSync('native/v7/king.wasm');
  const w=new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports;
  const buf=w.memory.buffer;
  initV67TablesInWasmMemory(buf);
  const evals=new Set();
  for(const fen of [undefined,'6k1/ppp2ppp/8/8/8/8/PPP2PPP/2K4R w - - 0 15',
      '6k1/ppp2ppp/8/8/8/8/PPP2PPP/5RK1 b - - 0 15','r3k2r/ppp2ppp/8/3pP3/8/8/PPP2PPP/R3K2R w KQkq d6 0 16',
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
