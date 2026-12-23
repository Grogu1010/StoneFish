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
  // Independent ray traversal from each target towards potential attackers.
  function attacks(target,side){
    let mask=0;
    for(let from=0;from<64;from++){
      const p=g.boardState[from]*side;
      if(p<=0||from===target)continue;
      const dx=target%8-from%8,dy=(target>>3)-(from>>3);
      const diag=Math.abs(dx)===Math.abs(dy),straight=!dx||!dy;
      if(p===1){if(dy===side&&Math.abs(dx)===1)mask|=2;continue;}
      if(p===2){if(Math.abs(dx*dy)===2)mask|=1;continue;}
      if(p===6){if(Math.max(Math.abs(dx),Math.abs(dy))===1)mask|=1;continue;}
      if(!(diag&&p!==4||straight&&p!==3))continue;
      const step=Math.sign(dx)+8*Math.sign(dy);
      let pos=from+step;
      while(pos!==target&&!g.boardState[pos])pos+=step;
      if(pos===target)mask|=1;
    }
    return mask;
  }
  for(let i=0;i<64;i++){
    const p=g.boardState[i],side=Math.sign(p);
    if(!p||Math.abs(p)===6)continue;
    const mask=attacks(i,-side);
    if(mask)ids.push(768+(side===g.side?0:20)+4*(Math.abs(p)-1)+(mask&2)+Number(!!attacks(i,side)));
  }
  const wing=s=>[0,0,0,1,1,2,2,2][s%8];
  const a=wing(g.kingSq[1]),b=wing(g.kingSq[-1]);
  const bucket=a===1||b===1?0:a===b?1:2,head=809+4*bucket;
  for(let j=0;j<128;j++){
    let a=weight(808,j),b=a;
    for(const id of ids){
      a+=weight(id,j);b+=weight(id>=768?(id<788?id+20:id-20):((id<384?id+384:id-384)^56),j);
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
  for(const fen of [undefined,'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 4 5',
      '6k1/ppp2ppp/2n5/3P4/4P3/5N2/PPP2PPP/6K1 b - - 0 18','6k1/ppp2ppp/8/8/8/8/PPP2PPP/2K4R w - - 0 15',
      '6k1/ppp2ppp/8/8/8/8/PPP2PPP/5RK1 b - - 0 15','r3k2r/ppp2ppp/8/3pP3/8/8/PPP2PPP/R3K2R w KQkq d6 0 16',
      '4k3/P6P/8/8/8/8/1p4p1/3RK3 w - - 0 1','r3k2r/ppp2ppp/8/8/8/8/PPP2PPP/R3K2R b KQkq - 0 12']){
    const g=new Chess(fen);
    new Int8Array(buf,M.board,64).set(g.boardState);
    new Int32Array(buf,M.params,16).set([g.side,g.castling,g.ep,g.halfmove,g.kingSq[1],g.kingSq[-1],0,115,0,1,1,1,2,2,6]);
    w.preparePosition(0,0);
    const n=w.prepareSearch();
    const verify=()=>{
      w.clearEvalCache();
      w.evaluate();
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
