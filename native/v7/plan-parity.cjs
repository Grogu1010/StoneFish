// Cross-check raw kernel and native translator at the same explicit node limit.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const Chess=vm.runInThisContext(fs.readFileSync('StonefishChess.js','utf8')+';Chess');
const ctx={atob,performance,StonefishV7Kernel:fs.readFileSync('native/v7/king.wasm').toString('base64')};
vm.runInNewContext(fs.readFileSync('models/dev/v7.js','utf8'),ctx);
const web=ctx.createStonefishV7Engine();
const native=process.argv.includes('--wasm-only')?null:require('./index.cjs');
const games=[
  new Chess(),
  new Chess('7k/8/5KQ1/8/8/8/8/8 w - - 0 1'),
  new Chess('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1'),
  new Chess('4k3/P7/8/8/8/8/7p/4K3 w - - 0 1'),
  new Chess('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1'),
  new Chess('6k1/8/8/8/5p2/8/6P1/6K1 w - - 0 1')
];
const game=new Chess();
for(const u of ['e2e4','e7e5','g1f3','b8c6','f1c4','g8f6'])assert(game.move({from:u.slice(0,2),to:u.slice(2)}));
games.push(game);
const state=g=>JSON.stringify([g.fen(),g.historyStack,g.kingSq,[...g.positionCounts]]);
const key=(m,s)=>[m.from,m.to,m.promotion,s.nodes,s.depth,s.score,s.phase,s.extensions,s.guarded];
for(const g of games)for(let phase=1;phase<=6;phase++){
  const opts={nodes:16384,phase},before=state(g);
  const m=web.getStonefishV7Move(g,opts),a=key(m,web.SF7_LAST_SEARCH);
  assert.equal(state(g),before);
  if(native){
    const n=native.move(g,opts);
    assert.deepEqual(a,key(n,native.last));
    assert.equal(state(g),before);
  }
  assert.equal(a[6],phase);
  assert(a[7]<=3);
  if(phase<6)assert.equal(a[7]+a[8],0);
  assert(g.move(m));
  if(g===games[1])assert(g.in_checkmate());
  g._undoRaw();
  assert.equal(state(g),before);
}
console.log(games.length*6,'engine checks passed',native?'native and Wasm':'Wasm');
// Normal options must reach a chess decision without a node or timer exit.
for(const g of [games[0],games[1],new Chess('1r2kb1r/ppq1pp2/2n4p/4Pb2/2p5/2N3Q1/PPP2PPP/R1BR2K1 w k - 4 18')]){
  const engine=native||{move:web.getStonefishV7Move,get last(){return web.SF7_LAST_SEARCH;}};
  const before=state(g),move=engine.move(g),info=engine.last;
  assert.equal(state(g),before);
  assert(info.autonomous&&!('nodeLimit' in info));
  assert(['mate','consensus','verified','verified-tie','verified-counterplay','cycle-exit'].includes(info.stopReason));
  if(g===games[0])assert(info.extraProbes===1 && info.probeNodes>0);
  if(g===games[1])assert.equal(info.extraProbes,0);
  console.log('Autonomous',move.from+move.to,info.nodes,info.stopReason,info.probeNodes,info.reopened);
}

for(const fen of ['8/1K1B4/5k2/pp2p3/4P2p/2Pn4/Pr4p1/6B1 w - - 0 52','r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3']){
  const g=new Chess(fen),before=state(g);
  web.stonefishV7ResetSearch();
  const m=web.getStonefishV7Move(g),s=web.SF7_LAST_SEARCH;
  assert.equal(state(g),before);
  assert(s.autonomous && !('nodeLimit' in s));
  if(g.halfmove===0)assert.equal(s.duels,0);
  else assert.equal(s.duels,1);
  if(s.reversals)assert(s.fullRootDepth>=20);
  if(native){
    native.reset();
    const n=native.move(g);
    assert.deepEqual(key(n,native.last),key(m,s));
    assert.equal(state(g),before);
  }
  assert(g.move(m));
  console.log('Duel test',m.from+m.to,s.depth,s.nodes,s.duels,s.reversals);
}

// Test turn continuity and a same-position request (which must start cold).
{
  const g=new Chess();
  const engine=native||{move:web.getStonefishV7Move,get last(){return web.SF7_LAST_SEARCH;}};
  const first=engine.move(g);
  assert.equal(engine.last.reuse,false);
  assert(g.move(first));assert(g.move({from:'d7',to:'d5'}));
  const before=state(g);
  for(const expected of [true,false]){
    const m=engine.move(g),s=engine.last;
    assert.equal(state(g),before);
    assert.equal(s.reuse,expected);assert(s.autonomous&&!('nodeLimit' in s));
    console.log('Continuation',expected,m.from+m.to,s.depth,s.nodes,s.evalCacheHits);
  }
}
