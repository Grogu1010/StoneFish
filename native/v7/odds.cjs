'use strict';
// Only the referee schedules turns. The players receive ordinary Chess
// snapshots, with no reference to the referee or any variant flags.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const Chess=vm.runInNewContext(fs.readFileSync('StonefishChess.js','utf8')+'\nChess');
function materialFen(side,layout){
  assert([1,-1].includes(side)&&Number.isInteger(layout)&&layout>=0&&layout<8);
  const g=new Chess(),offset=side===1?0:56;
  for(const file of [3,layout&1?0:7,layout&2?1:6,layout&4?2:5])g.boardState[offset+file]=0;
  g.castling &= side===1 ? (layout&1?13:14) : (layout&1?7:11);
  return g.fen();
}
class Referee {
  constructor(kind,v7Side,layout=0,fen){
    assert(['material','turn'].includes(kind)&&[1,-1].includes(v7Side));
    this.extra=kind==='turn'?-v7Side:0;
    this.g=new Chess(fen || (kind==='material'?materialFen(v7Side,layout):null));
    this.second=false;
    this.visits=[new Map(),new Map()];
    this.record();
  }
  record(){
    const map=this.visits[+this.second],key=this.g.fastPositionKey();
    map.set(key,(map.get(key)||0)+1);
    this.g.positionCounts=map;
  }
  view(){
    const snapshot=new Chess(this.g.fen());
    snapshot.positionCounts=new Map(this.g.positionCounts);
    return snapshot;
  }
  result(){
    const g=this.g;
    if(g.in_checkmate())return -g.side;
    if(g.in_draw())return 0;
    return null;
  }
  play(move){
    const g=this.g,actor=g.side;
    assert.equal(this.result(),null,'game already ended');
    const target=typeof move.to==='number'?move.to:g._sq(move.to);
    assert.notEqual(target,g.kingSq[-actor],'king capture');
    const legal=g.fastMoves().find(m=>m.from===(typeof move.from==='number'?move.from:g._sq(move.from))
      &&m.to===target&&(!m.promotion||move.promotion===m.promotion||g._typeChar(m.promotion)===(move.promotion||'q')));
    assert(legal,'illegal move');
    g._applyRaw(legal,false);
    assert(!g._isAttacked(g.kingSq[actor],-actor),'unanswered check');
    // Check transfers the move immediately, burning any unused second move.
    // A checking move by v7 starts the opponent's normal pair with an evasion.
    this.second=actor===this.extra&&!this.second&&!g.in_check();
    if(this.second){
      g.side=actor;
      g.ep=-1; // A double push cannot be taken by the same player.
    }
    this.record();
  }
}
module.exports={Referee,materialFen,Chess};

if(require.main===module){
  const [kind,id]=process.argv.slice(2),shard=Number(id);
  if(id==='report'){
    const games=Array.from({length:16},(_,i)=>fs.readFileSync('odds-'+kind+'-'+i+'.jsonl','utf8').trim().split('\n').map(s=>JSON.parse(s))).flat();
    assert.equal(games.length,100);
    assert.equal(new Set(games.map(g=>g.k)).size,100);
    for(const g of games){
      assert.equal(g.kind,kind);
      assert.equal(g.side,g.k%2?-1:1);
      const replay=new Referee(kind,g.side,Math.floor(g.k/2)%8);
      assert.equal(replay.g.fen(),g.fen);
      for(const [actor,uci] of g.moves){
        assert.equal(replay.g.side,actor);
        replay.play({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]});
      }
      assert.notEqual(replay.result(),null);
      assert.equal(replay.result()*g.side,g.result);
    }
    const count=x=>games.filter(g=>g.result===x).length;
    const wins=count(1),losses=count(-1),draws=count(0);
    console.log({kind,wins,losses,draws,passed:wins>0&&wins>=2*losses});
    process.exit(0);
  }
  assert(Number.isInteger(shard)&&shard>=0&&shard<16);
  const v7=require('./index.cjs');
  const ctx=vm.createContext({performance,atob,console});
  vm.runInContext(fs.readFileSync('models/v6_7.js','utf8'),ctx);
  const file='odds-'+kind+'-'+shard+'.jsonl';
  fs.writeFileSync(file,'');
  for(let k=shard;k<100;k+=16){
    const side=k%2?-1:1,layout=Math.floor(k/2)%8;
    const ref=new Referee(kind,side,layout);
    const fen=ref.g.fen(),moves=[];
    v7.reset();ctx.stonefishV67ResetSearch();
    while(ref.result()===null){
      const game=ref.view(),actor=game.side;
      const m=actor===side?v7.move(game):ctx.getStonefishV67Move(game);
      assert(m);
      ref.play(m);
      moves.push([actor,m.from+m.to+(m.promotion||'')]);
    }
    const result=ref.result()*side;
    console.log({k,side,fen,result,plies:moves.length});
    fs.appendFileSync(file,JSON.stringify({kind,k,side,fen,result,moves})+'\n');
  }
}
