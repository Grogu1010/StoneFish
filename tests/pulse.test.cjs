'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {M}=require('../scripts/wasm_v67_layout.cjs');
const {initV67TablesInWasmMemory}=require('../scripts/build_v6_7.cjs');
const {buildWorkerBundle}=require('../worker-assets.cjs');
const bytes=Buffer.from(require('../scripts/pulse-weights.json').weights,'base64');
const weight=(r,i)=>bytes.readInt16LE(128*r+2*i);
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
  for(let j=0;j<64;j++){
    let a=weight(768,j),b=a;
    for(const id of ids){
      a+=weight(id,j);b+=weight((id<384?id+384:id-384)^56,j);
    }
    a=Math.max(0,Math.min(128,a))**2;b=Math.max(0,Math.min(128,b))**2;
    mg+=a*weight(769,j)+b*weight(770,j);
    eg+=a*weight(771,j)+b*weight(772,j);
  }
  phase=Math.min(24,phase);
  return ((phase*(mg>>8)+(24-phase)*(eg>>8))/6144)|0;
}
test('Pulse SIMD and stack match independent scalar inference, including special moves',()=>{
  const src=fs.readFileSync('models/v6_7_pulse.js','utf8');
  const wasm=Buffer.from(src.match(/'(AGFzb[^']*)'/)[1],'base64');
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
test('Pulse worker keeps separate state, fixed work and solved endings',()=>{
  const ctx=vm.createContext({performance,atob,console});
  ctx.self=ctx;
  vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
  const g=new Chess(),before=g.fen();
  const pulse=ctx.createStonefishV67PulseEngine();
  assert.equal(pulse.evaluate(new Chess('6k1/8/7P/6K1/8/8/8/8 b - - 14 63')),0);
  const pick=vm.runInContext('workerModels.v67pulse',ctx);
  const move=pick(g,{nodes:32768});
  const info=ctx.SF67Pulse_LAST_SEARCH;
  assert.ok(info.nodes>0&&Number.isFinite(info.score));
  ctx.stonefishV67PulseResetSearch();
  assert.equal(ctx.SF67Pulse_LAST_SEARCH,null);
  const again=pick(g,{nodes:32768});
  assert.equal(move.from+move.to,again.from+again.to);
  assert.equal(info.score,ctx.SF67Pulse_LAST_SEARCH.score);
  assert.equal(g.fen(),before);
  assert.ok(g.move(move));
});
