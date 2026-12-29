'use strict';
const assert=require('node:assert/strict');
const {Chess}=require('./plan-match.cjs').rules();
const e=require('./index.cjs'), W=require('./engine.node');
const {choose,difficulty,latitude,survey}=require('./goblin.cjs');
const obvious=[{quick:0,deep:0},{quick:300,deep:300}];
const hidden=[{quick:0,deep:160},{quick:50,deep:0}];
assert.equal(difficulty(obvious),0);
assert.equal(difficulty([hidden[0]]),0);
assert(difficulty(hidden)>100);
assert.equal(difficulty(hidden),difficulty(hidden.slice().reverse()));
assert(latitude(-450)>latitude(0)&&latitude(0)>latitude(160));

// A tempting alternative cannot bypass the full search or its deeper veto.
const fake={
  goblinSurvey:()=>2,
  goblinValue(i,j,f){
    const r=(i?hidden:obvious)[j];
    return [11+i,2,2,100,0,101+j,r.quick,r.deep][f];
  }
};
const opts={W:fake,workers:2,depth:18,roots:[11,12],winner:0,top:-260,draw:-12,
  rivals:[{word:12}],material:{nonKingPieces:10},search:()=>-265,improve:()=>-265,
  plan:{rows:[11,12].map(word=>({word,utility:0,plan:{reply:{checks:0},v:[]}}))}};
assert.equal(choose(opts).winner,1);
assert.equal(choose({...opts,improve:()=>-400}).winner,0);
assert.equal(choose({...opts,search:(_,d)=>d>18?-400:-265}).winner,0);
assert.equal(choose({...opts,top:-12}).winner,0);
assert.equal(choose({...opts,top:900}).profiles.length,0);

// Exercise native code independently of which moves the root pass selects.
const wordOf=m=>m.from+(m.to<<6)+((m.promotion||0)<<18);
const key=w=>w&(4095|(7<<18));
const boards=[
  new Chess(),
  new Chess('r3k2r/ppp2ppp/8/8/8/8/PPP2PPP/R3K2R b KQkq - 0 1'),
  new Chess('4k3/8/8/8/3p4/8/4P3/4K2R w - - 0 1'),
  new Chess('6k1/8/8/8/8/8/p7/2K4R w - - 0 1')
];
for(const g of boards){
  e.reset();
  const fen=g.fen(),legal=g.fastMoves();
  e.move(g,{nodes:16384});
  const roots=new Uint32Array(W.memory.buffer,256,legal.length);
  const all=Array.from(roots,(word,i)=>({word,i}));
  const selected=all.filter(({word})=>{
    const m=legal.find(m=>wordOf(m)===key(word));
    assert(m);
    return g===boards[2] ? g._alg(m.from)==='e2'&&g._alg(m.to)==='e4' :
      g===boards[3] ? g._alg(m.from)==='h1' : true;
  }).slice(0,3);
  assert(selected.length);
  assert(W.launchTeam(3,3,legal.length,0,0));
  W.finishTeam();
  const before=Buffer.from(new Uint8Array(W.memory.buffer));
  const a=survey(W,1,14,selected),b=survey(W,3,14,selected);
  assert.deepEqual(a,b);
  assert(before.equals(Buffer.from(W.memory.buffer)),'reply search edited the coordinator');
  for(const p of a){
    const m=legal.find(m=>wordOf(m)===key(p.word));
    g._applyRaw(m,true);
    const replies=g.fastMoves();
    assert.equal(p.legal,replies.length,g.fen());
    assert.equal(p.replies.length,new Set(p.replies.map(r=>r.word)).size);
    for(const r of p.replies){
      assert(replies.some(m=>wordOf(m)===key(r.word)));
      assert(Math.abs(r.quick)<=30000&&Math.abs(r.deep)<=30000);
    }
    assert(p.nodes>0);
    g._undoRaw();
    assert.equal(g.fen(),fen);
  }
}
console.log('Goblin reply legality, private memory, parallel consistency and safety vetoes passed');
