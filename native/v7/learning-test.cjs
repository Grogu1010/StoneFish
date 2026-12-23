'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),vm=require('node:vm');
const Chess=vm.runInNewContext(fs.readFileSync('StonefishChess.js','utf8')+'\nChess');
const {context,features,predict}=require('./features.cjs');
const heads=require('./heads.json');
test('policy feature extraction preserves board state and repetition counts',()=>{
  for(const fen of [undefined,'r3k2r/ppp2ppp/8/3pP3/8/8/PPP2PPP/R3K2R w KQkq d6 0 16',
    '4k3/P6P/8/8/8/8/1p4p1/3RK3 w - - 0 1']){
    const g=new Chess(fen),before=g.fen(),counts=[...g.positionCounts];
    for(const m of g.fastMoves()){
      const v=features(g,m);
      assert.equal(v.length,21);
      assert(predict(heads.policy,v).every(p=>p>=0&&p<=1));
      assert.equal(g.fen(),before);assert.equal(g.historyStack.length,0);
      assert.deepEqual([...g.positionCounts],counts);
    }
    const probs=predict(heads.wdl,context(g,0));
    assert.equal(probs.length,3);
    assert(Math.abs(probs.reduce((a,b)=>a+b)-1)<1e-8);
  }
});
test('selected neural model produces deterministic WDL and opponent evidence',()=>{
  const bot=require('./index.cjs'),g=new Chess();
  for(const s of ['e2e4','d7d5','e4d5','d8d5','b1c3'])assert(g.move({from:s.slice(0,2),to:s.slice(2)}));
  const pick=()=>{
    bot.reset();
    const m=bot.move(g),r=bot.last;
    assert.equal(r.armx.responses.length,2);assert.equal(r.wdl.length,3);
    assert(r.nodes<=4194304);
    return JSON.stringify([m.from,m.to,r.score,r.nodes,r.wdl,r.armx]);
  };
  assert.equal(pick(),pick());
});
