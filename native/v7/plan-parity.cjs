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
  assert(['mate','consensus','verified','verified-tie','cycle-exit'].includes(info.stopReason));
  console.log('Autonomous',move.from+move.to,info.nodes,info.stopReason);
}

// Replay a position where Confirm 150 overlooked a reply to g2-g3.
{
  const board=new Chess("r1b2b1r/pp1pkppp/2n1pn2/q7/8/2N5/PPPPPPPP/R1BQKBNR w KQ - 5 6");
  for(const u of ["e2e3","a7a6","d2d4","f6e4","f1d3","e4c3","b2c3","a5c3","c1d2","c3a3","c2c3","h7h5","f2f4","c6b4","d3e2","b4d5","d1c2","b7b5","e3e4","d5b6","g1f3","e7e8","e1g1","c8b7","f4f5","e6f5","e4f5","f8e7","f3g5","f7f6","g5h3","a8c8","h3f4","e8d8","f4g6","h8e8","e2h5","e7d6","g6f4","d6f4","f1f4","e8e7","f4h4","b6c4","a1c1","d7d6"])
    assert(board.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}));
  const before=state(board);
  const m=web.getStonefishV7Move(board),s=web.SF7_LAST_SEARCH;
  assert.equal(state(board),before);
  assert(s.autonomous && s.replyChecks===1 && s.replyFailures===1 && s.fullRootDepth>16);
  if(native){
    const n=native.move(board);
    assert.deepEqual(key(n,native.last),key(m,s));
    assert.equal(native.last.replyFailures,1);
    assert.equal(state(board),before);
  }
  console.log('Reopened full search after adverse reply',m.from+m.to,s.depth);
}
