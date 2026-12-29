'use strict';
const d=require('./wasm_dsl.cjs');
const {T_I64,T_I32,get:g,gget:global,i32:i,i64_and:and,i64_or:or}=d;
const {M,h}=require('./wasm_v67_layout.cjs');
const {NOT_A_64,NOT_H_64}=require('./wasm_v67_movegen.cjs');

// After the packed KPK data. Expand the symmetric file bins once at build
// time so move ordering needs only three signed loads per quiet move.
const BASE=0xec0000;
function build(b){
  const w=Buffer.from(require('./compass-weights.json').policy,'base64');
  if(w.length!==1536) throw Error('Wrong Compass policy size');
  const data=Buffer.alloc(12*192);
  for(let p=0;p<12;p++)for(let s=0;s<64;s++){
    const j=(s>>3)*4+Math.min(s&7,7-(s&7));
    data[p*192+s]=w[p*128+j];
    data[p*192+64+s]=w[p*128+32+j];
    data[p*192+128+s]=w[p*128+64+s];
  }
  b.addDataSegment(BASE,data);
  // Construct enemy control before moving, including defended blockers.
  const enemy=name=>d.ifVal(d.eq(global('side'),i(1)),T_I64,global('b'+name),global('w'+name));
  const king=d.ifVal(d.eq(global('side'),i(1)),T_I32,global('bk'),global('wk'));
  b.addFunc('enemyControl',[['pawns',T_I64]],T_I64,
    [['map',T_I64],['bits',T_I64],['sq',T_I32],['occ',T_I64]],()=>d.seq(
      d.set('occ',or(global('wOcc'),global('bOcc'))),
      d.set('map',or(g('pawns'),h.ld64A(M.KING_ATK,king))),
      ...['Knights','Bishops','Rooks'].map((name,n)=>d.seq(
        d.set('bits',n?or(enemy(name),enemy('Queens')):enemy(name)),
        d.while_(d.eqz(d.i64_eqz(g('bits'))),
          h.popLsb('bits','sq'),
          d.set('map',or(g('map'),n?d.call(n===1?'bishopAttacks':'rookAttacks',g('sq'),g('occ')):h.ld64A(M.KNIGHT_ATK,g('sq'))))
        )
      )),g('map')
    ),true);
  const has=(map,sq)=>d.eqz(d.i64_eqz(and(g(map),d.bit64(g(sq)))));
  const danger=sq=>d.or(has('control',sq),d.or(d.shl(has('hostile',sq),i(1)),d.shl(has('cover',sq),i(2))));
  // Prism ranks safe, newly created threats before late-move pruning.
  // Reverse pawn attack tables give destinations from a pawn square.
  const attacks=sq=>d.ifVal(d.eq(g('kind'),i(2)),T_I64,h.ld64A(M.KNIGHT_ATK,g(sq)),
    d.ifVal(d.eq(global('side'),i(1)),T_I64,h.ld64A(M.B_PAWN_ATK_TO,g(sq)),h.ld64A(M.W_PAWN_ATK_TO,g(sq))));
  const heavy=or(enemy('Queens'),enemy('Rooks'));
  const targets=d.ifVal(d.eq(g('kind'),i(1)),T_I64,
    or(heavy,or(enemy('Knights'),enemy('Bishops'))),heavy);
  // Units are 1/64 of the history score. Shared clipping still applies.
  const threats=()=>[
    d.set('kind',d.and(d.shru(g('m'),i(12)),i(7))),
    d.if_(d.and(d.le(g('kind'),i(2)),d.and(d.eqz(has('hostile','dst')),
      d.or(d.eqz(has('control','dst')),has('cover','dst')))),[
      d.set('hits',and(attacks('dst'),targets)),
      d.if_(d.eqz(d.i64_eqz(and(g('hits'),d.not64(attacks('src'))))),[
        d.set('bonus',d.ifVal(d.gt(d.popcnt64(g('hits')),i(1)),T_I32,i(48),
          d.ifVal(d.i64_eqz(and(g('hits'),enemy('Queens'))),T_I32,i(14),i(26))))
      ])
    ])
  ];
  const adjust=prior=>b.prism ? d.add(g('bonus'),prior) : prior;
  b.addFunc('quietPrior',[['m',T_I32],['control',T_I64],['hostile',T_I64],['cover',T_I64]],T_I32,
    [['src',T_I32],['dst',T_I32],['flip',T_I32],['base',T_I32],...(b.prism ? [['kind',T_I32],['hits',T_I64],['bonus',T_I32]] : [])],()=>d.seq(
      d.set('src',d.and(g('m'),i(63))),
      d.set('dst',d.and(d.shru(g('m'),i(6)),i(63))),
      d.set('flip',d.ifVal(d.eq(global('side'),i(1)),T_I32,i(0),i(56))),
      d.set('base',d.mul(i(192),d.add(d.and(d.shru(g('m'),i(12)),i(7)),
        d.ifVal(d.ge(global('incPhase'),i(12)),T_I32,i(-1),i(5))))),
      ...(b.prism ? threats() : []),
      adjust(d.add(d.add(h.ld8sA(BASE,d.add(g('base'),d.xor(g('src'),g('flip')))),
        h.ld8sA(BASE+64,d.add(g('base'),d.xor(g('dst'),g('flip'))))),
        h.ld8sA(BASE+128,d.add(g('base'),d.or(d.shl(danger('src'),i(3)),danger('dst'))))))
    ),true);
}
function init(){
  const pawns=(us,shift,a,h)=>or(shift(and(global(us+'Pawns'),d.i64(NOT_A_64)),d.i64(a)),
    shift(and(global(us+'Pawns'),d.i64(NOT_H_64)),d.i64(h)));
  const w=pawns('w',d.i64_shl,7n,9n),b=pawns('b',d.i64_shru,9n,7n);
  const white=d.eq(global('side'),i(1));
  return [
    d.set('usePrior',d.and(d.ge(g('depth'),i(3)),d.ge(g('count'),i(3)))),
    d.if_(g('usePrior'),[
      d.set('hostile',d.ifVal(white,T_I64,b,w)),
      d.set('cover',d.ifVal(white,T_I64,w,b)),
      d.set('control',d.call('enemyControl',g('hostile')))
    ])
  ];
}
// One logit is comparable to a cutoff in a five-ply search. History can
// override this bounded prior as soon as search collects local evidence.
function apply(){
  return [d.if_(d.and(g('usePrior'),d.eqz(d.and(g('m'),i(12<<21)))),[
    d.set('hv',d.add(g('hv'),d.mul(i(64),d.max32(i(-64),d.min32(i(64),
      d.call('quietPrior',g('m'),g('control'),g('hostile'),g('cover')))))))
  ])];
}
module.exports={build,init,apply};
