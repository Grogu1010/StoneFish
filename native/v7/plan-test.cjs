'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const Planner=require('./planner.cjs');
const Chess=vm.runInThisContext(fs.readFileSync('StonefishChess.js','utf8')+';Chess');
const start=new Chess();
const at=(g,uci,phase=6,score=0)=>{
  const r=Planner.evaluate(g,phase,score).find(d=>d.m.from===g._sq(uci.slice(0,2))&&d.m.to===g._sq(uci.slice(2,4)));
  assert(r,uci);return r;
};
assert(at(start,'e2e4').v[1]>at(start,'a2a3').v[1]);
assert(at(start,'g1f3').v[2]>0);
const italian=new Chess();
for(const u of ['e2e4','e7e5','g1f3','b8c6'])assert(italian.move({from:u.slice(0,2),to:u.slice(2)}));
assert(at(italian,'f1c4').v[5]>0);
assert(at(italian,'f3g1').v[3]<0);
const snap=(fen,s=1)=>Planner.snapshot(new Chess(fen),6).side(s);
assert(snap('7k/8/8/8/8/8/3P4/2B3K1 w - - 0 1').f[21]<
       snap('7k/8/8/8/8/8/4P3/2B3K1 w - - 0 1').f[21]);
assert(snap('7k/8/3N4/2P5/8/8/8/K7 w - - 0 1').f[40]>0);
assert.equal(snap('7k/2p5/3N4/2P5/8/8/8/K7 w - - 0 1').f[40],0);
assert(snap('7k/8/8/8/8/8/4R3/K7 w - - 0 1').f[91]>0);
assert(snap('7k/8/8/8/3b4/8/8/K2R4 w - - 0 1').f[99]>0);
assert(snap('7k/P7/8/8/8/8/8/4K3 w - - 0 1').f[113]>0);
assert(snap('8/8/4k3/8/4K3/8/P7/8 b - - 0 1').f[111]>0);
assert(snap('k7/P7/8/8/8/8/8/2B1K3 b - - 0 1',-1).f[117]>0);
assert(snap('2K5/2P3k1/8/8/4R3/8/7r/8 w - - 0 1').f[116]>0);
assert(snap('7k/8/8/8/8/8/2r5/K7 w - - 0 1').f[119]<4);
const mate=new Chess('7k/8/5KQ1/8/8/8/8/8 w - - 0 1');
assert(at(mate,'g6g7').mate);
assert(at(mate,'g6f7',6,600).draw);
assert(at(mate,'g6f7',6,600).v[125]<0);
const state=g=>JSON.stringify([g.fen(),g.historyStack,g.kingSq,[...g.positionCounts]]);
const samples=[start,italian,mate,new Chess('4k3/P7/8/8/8/8/7p/4K3 w - - 0 1'),
  new Chess('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1'),new Chess('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1')];
for(const g of samples)for(let phase=1;phase<=6;phase++){
  const key=state(g),rows=Planner.evaluate(g,phase,-250);
  assert.equal(key,state(g));
  assert.equal(rows.length,g.fastMoves().length);
  assert(rows.every(r=>r.v.every(Number.isFinite)&&Number.isFinite(r.priority)));
  assert.deepEqual(rows,Planner.evaluate(g,phase,-250));
  assert.equal(key,state(g));
}
console.log('Strategic fixtures and 36 phase/position state checks passed');
// Recorded signal activation regressions. Each expected sign is relative to
// the moving side. These are not engine labels for the best chess move.
const fixtures=require('./plan-fixtures.json');
assert.deepEqual(fixtures.map(r=>r[0]),Array.from({length:150},(_,i)=>i+1));
const cache=new Map();
for(const [id,fen,history,score,uci,expected] of fixtures){
  const key=JSON.stringify([fen,history,score]),g=new Chess(fen);
  for(const u of history)assert(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]||'q'}));
  if(!cache.has(key))cache.set(key,Planner.evaluate(g,6,score));
  const row=cache.get(key).find(({m})=>g._alg(m.from)+g._alg(m.to)+(g._typeChar(m.promotion)||'')===uci);
  assert(row,'missing move '+id);
  assert.equal(Math.sign(row.v[id]),expected,'signal '+id);
}
console.log('All 150 recorded feature activations reproduced');
// A double pawn push may be captured en passant on a different landing square.
const whiteEp=new Chess('4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1'), whiteBefore=state(whiteEp);
const whiteReply=at(whiteEp,'e2e4').reply.refund;
assert(whiteReply && (whiteReply.flags&2), 'black en passant must be a recapture');
assert.equal(whiteReply.from,whiteEp._sq('d4')); assert.equal(whiteReply.to,whiteEp._sq('e3'));
assert.equal(state(whiteEp),whiteBefore);
const blackEp=new Chess('4k3/4p3/8/3P4/8/8/8/4K3 b - - 0 1'), blackBefore=state(blackEp);
const blackReply=at(blackEp,'e7e5').reply.refund;
assert(blackReply && (blackReply.flags&2), 'white en passant must be a recapture');
assert.equal(blackReply.from,blackEp._sq('d5')); assert.equal(blackReply.to,blackEp._sq('e6'));
assert.equal(state(blackEp),blackBefore);
console.log('En passant recapture checks passed');
// Ordinary captures remain recaptures; a pinned en passant reply is illegal.
const normalReply=at(whiteEp,'e2e3',1).reply.refund;
assert(normalReply && !(normalReply.flags&2), 'ordinary pawn capture');
assert.equal(normalReply.to,whiteEp._sq('e3'));
const pinnedEp=new Chess('3k4/8/8/8/3p4/8/4P3/3RK3 w - - 0 1'), pinnedBefore=state(pinnedEp);
assert(!at(pinnedEp,'e2e4').reply.refund, 'pinned en passant is not a legal reply');
assert.equal(state(pinnedEp),pinnedBefore);
console.log('Ordinary and pinned recapture checks passed');
// Check that real mate-in-one replies are preferred over ordinary threats for both sides.
for(const [fen,bad,escapeMove] of [['6k1/8/8/8/8/1q6/P4PPP/6K1 w - - 0 1','a2a3','h2h3'],['6k1/p4ppp/1Q6/8/8/8/8/6K1 b - - 0 1','a7a6','h7h6']]){
  const g=new Chess(fen),before=state(g),losing=at(g,bad),safe=at(g,escapeMove);
  assert(losing.reply.mate,'mate reply detected');
  assert.equal(losing.priority,-4);
  assert(!safe.reply.mate,'escape is not mate');
  assert(safe.priority>losing.priority);
  assert.equal(state(g),before);
  g._applyRaw(losing.m,true); g._applyRaw(losing.reply.best,true);
  assert(g.in_check()); assert.equal(g.fastMoves().length,0);
  g._undoRaw(); g._undoRaw();
  assert.equal(state(g),before);
}
console.log('Mate-in-one reply checks passed');
// Value promotions by their material gain, including the promoted piece's exposure.
for(const [fen,move] of [['7k/8/8/8/4K3/3B4/1p6/8 w - - 0 1','e4f4'],['8/1P6/3b4/4k3/8/8/8/7K b - - 0 1','e5f5']]){
  const g=new Chess(fen),before=state(g),reply=at(g,move).reply;
  assert(!reply.best.promotion,'capturable promotion is not a free queen');
  assert.equal(state(g),before);
}
for(const [fen,move] of [['7k/8/8/8/4K3/8/1p6/8 w - - 0 1','e4f4'],['8/1P6/8/4k3/8/8/8/7K b - - 0 1','e5f5']]){
  const g=new Chess(fen),before=state(g),reply=at(g,move).reply;
  assert.equal(reply.best.promotion,5,'safe queen promotion remains a threat');
  assert.equal(state(g),before);
}
console.log('Promotion reply checks passed');
// Promotion exposure must reflect legal captures after the pawn moves.
for(const [fen,move] of [['7k/8/8/8/4K3/1R6/1p6/8 w - - 0 1','e4f4'],['8/1P6/1r6/4k3/8/8/8/7K b - - 0 1','e5f5']]) assert(!at(new Chess(fen),move).reply.best.promotion,'discovered recapture');
for(const [fen,move] of [['3r3k/8/8/8/8/3B4/1p4P1/3K4 w - - 0 1','g2g3'],['3k4/1P4p1/3b4/8/8/8/8/3R3K b - - 0 1','g7g6']]) assert(at(new Chess(fen),move).reply.best.promotion===5,'pinned defender cannot recapture');
console.log('Legal promotion exposure checks passed');
// Reply exposure must reflect legal captures on the resulting board.
for(const [fen,move,from,to] of [['k3r3/8/8/2q5/8/2R5/4N2P/4K3 w - - 0 1','h2h3','c5','c3'],['4k3/4n2p/2r5/8/2Q5/8/8/K3R3 b - - 0 1','h7h6','c4','c6']]){
  const g=new Chess(fen),before=state(g),reply=at(g,move).reply;
  assert.equal(reply.best.from,g._sq(from)); assert.equal(reply.best.to,g._sq(to));
  assert(reply.top>=13,'pinned defender cannot recapture'); assert.equal(state(g),before);
}
for(const [fen,move,from,to] of [['7k/8/8/Q7/8/r7/1P6/R6K w - - 0 1','b2b3','a3','a5'],['r6k/1p6/R7/8/q7/8/8/7K b - - 0 1','b7b6','a6','a4']]){
  const g=new Chess(fen),before=state(g),reply=at(g,move).reply;
  assert.equal(reply.best.from,g._sq(from)); assert.equal(reply.best.to,g._sq(to));
  assert.equal(reply.top,9,'discovered recapture reduces the gain'); assert.equal(state(g),before);
}
console.log('Legal reply exposure checks passed');
// Double pushes can be captured en passant on a different square.
for(const [fen,move,push] of [['7k/3p4/8/4P3/8/8/P7/7K w - - 0 1','a2a3','d7d5'],['7k/p7/8/8/4p3/8/3P4/7K b - - 0 1','a7a6','d2d4']]){
  const g=new Chess(fen),before=state(g),reply=at(g,move).reply;
  assert.equal(reply.top,0); assert.equal(reply.best.piece,6); assert.equal(state(g),before);
  assert(g.move({from:move.slice(0,2),to:move.slice(2)}));
  assert(g.move({from:push.slice(0,2),to:push.slice(2)}));
  assert(g.fastMoves().some(x=>x.flags&2),'en passant is legal');
  g.undo(); g.undo(); assert.equal(state(g),before);
}
console.log('En passant reply exposure checks passed');
const beamGame=new Chess(),beamBefore=state(beamGame),paths=[],stack=[];
const apply=beamGame._applyRaw,undo=beamGame._undoRaw;
beamGame._applyRaw=function(m,t){stack.push(m);if(stack.length===3)paths.push(stack.map(x=>[x.from,x.to,x.promotion]));return apply.call(this,m,t);};
beamGame._undoRaw=function(){const out=undo.call(this);stack.pop();return out;};
const beamRows=Planner.evaluate(beamGame,6,250);
const expanded=beamRows.filter(r=>r.v[147]||r.v[148]);
assert.equal(state(beamGame),beamBefore);assert.equal(stack.length,0);
// Exchange and mate probes precede each branch's three scored continuations.
assert.equal(expanded.length,2);assert(paths.length>=12);const beamPaths=paths;
const key=m=>[m.from,m.to,m.promotion||0].join(':');
const base=Planner.snapshot(beamGame,6),side=beamGame.side;
function planValue(p){const a=p.side(side),u=p.side(-side),f=base.side(side),o=base.side(-side);let sum=0;for(let i=1;i<=150;i++)sum+=Math.max(-2,Math.min(2,a.f[i]-u.f[i]-f.f[i]+o.f[i]));return Math.tanh(sum/12);}
for(const r of expanded){
  assert(r.quiet);assert.equal(r.reply.choices.length,2);
  assert.equal(key(r.reply.best),key(r.reply.choices[0]));
  assert.notEqual(key(r.reply.choices[0]),key(r.reply.choices[1]));
  const g=new Chess(),values=[];
  g._applyRaw(r.m);
  for(const reply of r.reply.choices){
    assert(g.fastMoves().some(m=>key(m)===key(reply)));g._applyRaw(reply);
    const immediate=planValue(Planner.snapshot(g,6));
    const branch=beamPaths.filter(p=>p[0].join(':')===key(r.m)&&p[1].join(':')===key(reply)).slice(-3);
    assert.equal(branch.length,3);let best=-1;
    for(const p of branch){
      const move=g.fastMoves().find(m=>key(m)===p[2].join(':'));assert(move);
      g._applyRaw(move);best=Math.max(best,planValue(Planner.snapshot(g,6)));g._undoRaw();
    }
    values.push(immediate+best);g._undoRaw();
  }
  g._undoRaw();assert.equal(state(g),beamBefore);
  assert(Math.abs(Math.min(...values)-r.v[147]-r.v[148])<1e-9);
}
console.log('Bounded multi-reply beam checks passed');
for(const [fen,uci] of [
  ['3qk3/8/8/3p4/4P3/8/8/3QK1N1 w - - 0 1','g1f3'],
  ['3qk1n1/8/8/4p3/3P4/8/8/3QK3 b - - 0 1','g8f6']
]){
  const g=new Chess(fen),before=state(g),r=at(g,uci);
  assert.equal(state(g),before);assert(!r.reply.mate);assert.equal(r.reply.choices.length,3);
  g._applyRaw(r.m);
  const forcing=m=>!!(m.captured||m.promotion||g.fastGivesCheck(m));
  assert.deepEqual(r.reply.choices.map(forcing),[true,true,false]);
  for(const m of r.reply.choices)assert(g.fastMoves().some(x=>x.from===m.from&&x.to===m.to&&x.promotion===m.promotion));
  g._undoRaw();assert.equal(state(g),before);
}
console.log('Diverse reply beam checks passed');
const quietGame=new Chess('4k3/8/8/3n4/5P2/4P3/5P2/4K1N1 w - - 0 1'),quietBefore=state(quietGame),quietRow=at(quietGame,'g1f3');
assert.equal(state(quietGame),quietBefore);assert(!quietRow.reply.mate);assert.equal(quietRow.reply.choices.length,3);
quietGame._applyRaw(quietRow.m);
assert.deepEqual(quietRow.reply.choices.map(m=>!!(m.captured||m.promotion||quietGame.fastGivesCheck(m))),[false,false,true]);
for(const m of quietRow.reply.choices)assert(quietGame.fastMoves().some(x=>x.from===m.from&&x.to===m.to&&x.promotion===m.promotion));
quietGame._undoRaw();assert.equal(state(quietGame),quietBefore);
const checkExchange=(fen,square,expected)=>{const g=new Chess(fen),before=state(g);assert.equal(Planner.exchange(g,g._sq(square)),expected);assert.equal(state(g),before);};
checkExchange('3r4/7k/8/8/3Q4/8/8/K7 b - - 0 1','d4',9.5);
checkExchange('3r4/7k/8/8/3Q4/4P3/8/K7 b - - 0 1','d4',4.5);
checkExchange('3q4/7k/8/8/3P4/8/8/K2R4 b - - 0 1','d4',0);
checkExchange('4k3/8/3Qr3/8/8/8/8/K3R3 b - - 0 1','d6',0);
checkExchange('7k/8/8/8/3pP3/8/8/K7 b - e3 0 1','e4',1);
checkExchange('7k/8/8/8/8/8/p7/1R5K b - - 0 1','b1',13.5);
console.log('Bounded exchange checks passed');
const activeExchangeGame=new Chess();let exchangeSeed=123;
for(let i=0;i<16;i++){const moves=activeExchangeGame.fastMoves();exchangeSeed=(Math.imul(exchangeSeed,1664525)+1013904223)>>>0;activeExchangeGame._applyRaw(moves[exchangeSeed%moves.length],true);}
const activeExchangeBefore=state(activeExchangeGame),activeExchangeRow=at(activeExchangeGame,'e2e3',6,0);
assert.equal(state(activeExchangeGame),activeExchangeBefore);assert(Math.abs(activeExchangeRow.priority-0.4317258090543024)<1e-9);
console.log('Exchange-aware follow-up check passed');
// A defended tactical reply can survive the first recapture.
for(const [fen,move,target] of [['7k/8/2n5/Q7/8/r7/1P6/R6K w - - 0 1','b2b3','a5'],['r6k/1p6/R7/8/q7/2N5/8/7K b - - 0 1','b7b6','a4']]){const g=new Chess(fen),before=state(g),reply=at(g,move).reply;assert.equal(reply.best.to,g._sq(target));assert(reply.top>17,'defended capture remains a threat');assert.equal(state(g),before);}
console.log('Exchange-aware reply checks passed');
for(const [fen,move] of [['7k/7p/5K2/6Q1/8/8/8/7R w - - 0 1','g5g6'],['7r/8/8/8/6q1/5k2/7P/7K b - - 0 1','g4g3']]){const g=new Chess(fen),before=state(g),row=at(g,move);assert.equal(row.v[147],1,'mating continuation');assert.equal(state(g),before);}
console.log('Mate continuation checks passed');
const sq=s=>start._sq(s);
{const g=new Chess('3r3k/p7/8/3p4/8/8/8/R2Q3K w - - 0 1'),before=state(g);
  const find=(from,to)=>g.fastMoves().find(m=>m.from===sq(from)&&m.to===sq(to)),poisoned=find('d1','d5'),safe=find('a1','a7');
  assert(poisoned&&safe);assert.equal(Planner.followMaterial(g,poisoned),-8.5);assert.equal(Planner.followMaterial(g,safe),1);assert.equal(state(g),before);}
  {const g=new Chess('7k/P7/8/8/8/8/8/7K w - - 0 1'),before=state(g),m=g.fastMoves().find(m=>m.from===sq('a7')&&m.to===sq('a8')&&m.promotion===5);
    assert(m);assert.equal(Planner.followMaterial(g,m),8.5);assert.equal(state(g),before);}
    console.log('Exchange-aware continuation ordering checks passed');
