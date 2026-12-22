'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Referee,materialFen,Chess}=require('../native/v7/odds.cjs');
const play=(ref,uci)=>ref.play({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]});
test('all material layouts have the requested pieces and correct castling rights',()=>{
  for(const side of [1,-1])for(let layout=0;layout<8;layout++){
    const r=new Referee('material',side,layout),g=r.view();
    assert.equal(g.fen(),materialFen(side,layout));
    const pieces=s=>[...g.boardState].map(x=>x*s).filter(x=>x>0).sort().join('');
    assert.equal(pieces(side),'111111112346');
    assert.equal(pieces(-side),'1111111122334456');
    for(const [sq,mask] of [[7,1],[0,2],[63,4],[56,8]])
      assert.equal(!!(g.castling&mask),Math.abs(g.boardState[sq])===4);
    play(r,'e2e4');assert.equal(r.g.side,-1);
  }
});
test('white and black get their correct turn order without variant metadata',()=>{
  for(const [side,line,order] of [[1,['e2e4','d7d5','d5e4','b1c3'],[1,-1,-1,1]],
    [-1,['d2d4','c2c4','e7e5','d4e5'],[1,1,-1,1]]]){
    const r=new Referee('turn',side);
    for(let i=0;i<line.length;i++){
      const g=r.view();
      assert.equal(g.side,order[i]);
      assert.deepEqual(Object.keys(g),Object.keys(new Chess(g.fen())));
      if(r.second)assert.equal(g.ep,-1);
      g.reset();
      play(r,line[i]);
    }
  }
});
test('first check forfeits bonus, forced reply cannot ignore check',()=>{
  const r=new Referee('turn',-1,0,'4k3/8/8/8/8/8/8/R3K3 w - - 0 1');
  play(r,'a1a8');assert(r.g.in_check());assert.equal(r.g.side,-1);
  assert.throws(()=>play(r,'e8d8'),/illegal/);
  play(r,'e8e7');assert.equal(r.g.side,1);assert(!r.second);
});
test('a check by v7 forces evasion first, then the opponent can play again',()=>{
  const r=new Referee('turn',1,0,'4k3/8/8/8/8/8/8/R3K3 w - - 0 1');
  play(r,'a1a8');assert(r.g.in_check());
  play(r,'e8e7');assert.equal(r.g.side,-1);assert(r.second);
  play(r,'e7d6');assert.equal(r.g.side,1);
});
test('checkmate ends a pair on move one or two and kings cannot be taken',()=>{
  for(const first of [true,false]){
    const r=new Referee('turn',-1,0,'7k/8/5KQ1/8/8/8/P7/8 w - - 0 1');
    assert.throws(()=>play(r,'g6h8'),/king capture/);
    if(!first)play(r,'a2a3');
    play(r,'g6g7');assert.equal(r.result(),1);
    assert.throws(()=>play(r,'h8g7'),/ended/);
  }
});
test('threefold repetition includes whether this is the second move',()=>{
  const r=new Referee('turn',-1);
  for(let n=0;n<2;n++)for(const u of ['g1f3','f3g1','g8f6','g1f3','f3g1','f6g8'])play(r,u);
  assert.equal(r.result(),0);
});
