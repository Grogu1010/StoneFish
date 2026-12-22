'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {buildWorkerBundle}=require('../worker-assets.cjs');
test('Compass is distinct, plays legal moves and preserves the solved pawn draw',()=>{
  const ctx=vm.createContext({performance,atob,console});
  ctx.self=ctx;
  vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
  const Chess=vm.runInContext('Chess',ctx);
  const game=new Chess('6k1/5ppp/8/4N3/2B5/3Q4/8/6K1 w - - 0 1');
  const compass=ctx.createStonefishV67CompassEngine();
  assert.equal(compass.evaluate(game),ctx.stonefishV67EvaluateRaw(game));
  assert.equal(compass.evaluate(new Chess('6k1/8/7P/6K1/8/8/8/8 b - - 14 63')),0);
  const fn=vm.runInContext('workerModels.v67compass',ctx);
  const before=game.fen();
  const m=fn(game,{nodes:32768});
  assert.equal(game.fen(),before);
  assert.ok(game.move(m));
  assert.ok(ctx.SF67Compass_LAST_SEARCH.nodes>0);
  ctx.stonefishV67CompassResetSearch();
  assert.equal(ctx.SF67Compass_LAST_SEARCH,null);
});


test('native Compass matches training features for both sides and game phases',()=>{
  const {M}=require('../scripts/wasm_v67_layout.cjs');
  const {initV67TablesInWasmMemory}=require('../scripts/build_v6_7.cjs');
  const src=require('node:fs').readFileSync(require.resolve('../models/v6_7_compass.js'),'utf8');
  const bytes=Buffer.from(src.match(/'(AGFzb[^']*)'/)[1],'base64');
  const w=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  const buf=w.memory.buffer;
  initV67TablesInWasmMemory(buf);
  const board=new Int8Array(buf,M.board,64);
  const wt=Int8Array.from(Buffer.from(require('../scripts/compass-weights.json').policy,'base64'));
  const Chess=vm.runInNewContext(require('node:fs').readFileSync('StonefishChess.js','utf8')+'\nChess');
  let n=0;
  for(const g of [new Chess(),new Chess('4k3/p2p1r2/1p4p1/3B4/4N3/2P5/PP2R2P/5K2 b - - 0 1')]){
    for(let ply=0;ply<32;ply++){
      const moves=g.fastMoves();
      if(!moves.length)break;
      board.set(g.boardState);
      new Int32Array(buf,M.params,16).set([g.side,g.castling,g.ep,g.halfmove,g.kingSq[1],g.kingSq[-1],0,115,0,1,1,1,2,2,6]);
      w.preparePosition(0,0);
      const attack=[0n,0n];
      let phase=0,ctrl=0n;
      for(let s=0;s<64;s++){
        if(g._isAttacked(s,-g.side))ctrl|=1n<<BigInt(s);
        const p=board[s];
        phase+=[0,0,1,1,2,4,0][Math.abs(p)];
        if(Math.abs(p)===1)for(const df of [-1,1]){
          if((s&7)+df>=0&&(s&7)+df<8)attack[+(p!==g.side)]|=1n<<BigInt(s+8*p+df);
        }
      }
      assert.equal(BigInt.asUintN(64,w.enemyControl(attack[1])),ctrl);
      const index=s=>((s^(g.side===1?0:56))>>3)*4+Math.min(s&7,7-(s&7));
      const state=s=>[ctrl,attack[1],attack[0]].reduce((v,a,i)=>v+(Number((a>>BigInt(s))&1n)<<i),0);
      for(const m of moves.filter(m=>!m.captured&&!m.promotion&&!(m.flags&14))){
        const b=(phase>=12?0:768)+(m.piece-1)*128;
        const target=wt[b+index(m.from)]+wt[b+32+index(m.to)]+wt[b+64+8*state(m.from)+state(m.to)];
        assert.equal(w.quietPrior(m.from|(m.to<<6)|(m.piece<<12),ctrl,attack[1],attack[0]),target);
        n++;
      }
      g._applyRaw(moves[(ply*113+7)%moves.length],false);
    }
  }
  assert.ok(n>500);
});
