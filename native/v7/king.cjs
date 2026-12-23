'use strict';
const d=require('../../scripts/wasm_dsl.cjs');
const {M,h}=require('../../scripts/wasm_v67_layout.cjs');
const {T_I32:I,T_V128:V,T_VOID:VOID,i32:i,get:g,gget:G}=d;
// Two perspectives of 128 signed 16-bit units per feature. Three king layouts
// each have middlegame and endgame weights for both perspectives.
const BASE=0xed0000,BIAS=BASE+808*512,HEAD=BIAS+512,ROOT=0xf40000;
const lanes=Array.from({length:32},(_,k)=>k*16);
const ptr=(p,n)=>d.add(p,i(n));
const load=(p,n=0)=>d.v128Load(p,n);
const op=(opcode,...xs)=>({op:'simd',kind:'pulse'+opcode,opcode,args:xs.map(x=>[x,V]),immediates:[],retType:V});
const plus=(a,b)=>op(0x8e,a,b),minus=(a,b)=>op(0x91,a,b);
const store=(p,n,v)=>({op:'simd',kind:'v128.store',opcode:11,args:[[ptr(p,n),I],[v,V]],immediates:[4,0],retType:VOID});
const row=(p,sq)=>d.add(i(BASE),d.shl(d.add(sq,d.shl(
  d.ifVal(d.gt(p,i(0)),I,d.sub(p,i(1)),d.sub(i(5),p)),i(6))),i(9)));
function install(b,bytes){
  if(bytes.length!==821*256) throw Error('invalid king network');
  const weights=Buffer.alloc(HEAD-BASE+3072);
  for(let j=0;j<808;j++){
    const rev=j>=768?(j<788?j+20:j-20):((j<384?j+384:j-384)^56);
    bytes.copy(weights,j*512,j*256,j*256+256);
    bytes.copy(weights,j*512+256,rev*256,rev*256+256);
  }
  for(let s=0;s<2;s++)bytes.copy(weights,BIAS-BASE+s*256,808*256,809*256);
  bytes.copy(weights,HEAD-BASE,809*256);
  b.addDataSegment(BASE,weights);
  for(const key of ['wControl','bControl','wPawnAtk','bPawnAtk'])
    b.addGlobal('net'+key,d.T_I64,true,0n);
  b.addGlobal('pulsePtr',I,true,ROOT);
  b.addFunc('pulseReset',[],VOID,[['sq',I],['p',I],['r',I]],()=>d.seq(
    d.gset('pulsePtr',i(ROOT)),
    ...lanes.map(n=>store(i(ROOT),n,load(i(BIAS),n))),
    d.for_('sq',i(0),d.lt(g('sq'),i(64)),ptr(g('sq'),1),
      d.set('p',h.getBoard(g('sq'))),
      d.if_(g('p'),[
        d.set('r',row(g('p'),g('sq'))),
        ...lanes.map(n=>store(i(ROOT),n,plus(load(i(ROOT),n),load(g('r'),n))))
      ])
    )
  ));
  // Update both perspectives before the board changes. Illegal moves restore
  // the parent frame through the engine's normal unmakeMove path.
  b.addFunc('pulsePush',[['from',I],['to',I],['piece',I],['promo',I],['flags',I],['cap',I]],VOID,
    [['src',I],['dst',I],['victim',I],['before',I],['after',I],['rook',I]],()=>d.seq(
      d.set('before',G('pulsePtr')),d.set('after',ptr(g('before'),512)),
      d.gset('pulsePtr',g('after')),
      d.set('src',row(g('piece'),g('from'))),
      d.set('dst',row(d.ifVal(g('promo'),I,d.mul(G('side'),g('promo')),g('piece')),g('to'))),
      d.if_(d.and(g('flags'),i(2)),[
        d.set('victim',row(d.neg(G('side')),d.sub(g('to'),d.mul(G('side'),i(8)))))
      ],[d.if_(g('cap'),[d.set('victim',row(g('cap'),g('to')))])]),
      d.if_(g('victim'),
        lanes.map(n=>store(g('after'),n,minus(plus(minus(load(g('before'),n),load(g('src'),n)),load(g('dst'),n)),load(g('victim'),n)))),
        lanes.map(n=>store(g('after'),n,plus(minus(load(g('before'),n),load(g('src'),n)),load(g('dst'),n))))),
      d.if_(d.and(g('flags'),i(12)),[
        d.set('rook',d.mul(G('side'),i(4))),
        d.set('src',row(g('rook'),d.add(g('from'),d.ifVal(d.gt(g('to'),g('from')),I,i(3),i(-4))))),
        d.set('dst',row(g('rook'),d.shr(d.add(g('from'),g('to')),i(1)))),
        ...lanes.map(n=>store(g('after'),n,plus(minus(load(g('after'),n),load(g('src'),n)),load(g('dst'),n))))
      ])
    ));
  const wing=sq=>{
    const file=d.and(sq,i(7));
    return d.ifVal(d.lt(file,i(3)),I,i(0),d.ifVal(d.lt(file,i(5)),I,i(1),i(2)));
  };
  const sum=name=>[0,1,2,3].map(k=>d.i32x4Extract(g(name),k)).reduce(d.add);
  // Reuse the mobility attack maps. Add transient features in a private
  // frame, leaving the incrementally maintained piece placements intact.
  const scratch=HEAD+3072;
  const attacked=(us,them)=>d.i64_and(G(us+'Occ'),d.i64_and(
    G('net'+them+'Control'), d.not64(d.bit64(G(us+'k')))));
  const has=map=>d.eqz(d.i64_eqz(d.i64_and(g('bit'),G('net'+map))));
  b.addFunc('pulseDelta',[],I,[['remaining',d.T_I64],['bit',d.T_I64],['square',I],['feature',I],['frame',I],['us',I],['opp',I],['mg',V],['eg',V],['x',V],['head',I],['phase',I],['a',I],['z',I]],()=>d.seq(
    d.set('frame',G('pulsePtr')),
    ...['w','b'].map(us=>{
      const them=us==='w'?'b':'w';
      return d.for_('remaining',attacked(us,them),d.eqz(d.i64_eqz(g('remaining'))),
        d.i64_and(g('remaining'),d.i64_sub(g('remaining'),d.i64(1n))),
        d.set('square',d.ctz64(g('remaining'))),
        d.set('bit',d.bit64(g('square'))),
        d.set('feature',d.add(i(BASE+(us==='w'?768:788)*512),d.shl(d.add(
          d.shl(d.sub(d.abs32(h.getBoard(g('square'))),i(1)),i(2)),
          d.add(d.shl(has(them+'PawnAtk'),i(1)),has(us+'Control'))),i(9)))),
        ...lanes.map(n=>store(i(scratch),n,plus(load(g('frame'),n),load(g('feature'),n)))),
        d.set('frame',i(scratch)));
    }),
    d.set('us',d.ifVal(d.eq(G('side'),i(1)),I,g('frame'),ptr(g('frame'),256))),
    d.set('opp',d.ifVal(d.eq(G('side'),i(1)),I,ptr(g('frame'),256),g('frame'))),
    d.set('phase',d.min32(G('incPhase'),i(24))),
    d.set('a',wing(G('wk'))),d.set('z',wing(G('bk'))),
    d.set('head',d.ifVal(d.or(d.eq(g('a'),i(1)),d.eq(g('z'),i(1))),I,i(0),
      d.ifVal(d.eq(g('a'),g('z')),I,i(1),i(2)))),
    d.set('head',d.add(i(HEAD),d.shl(g('head'),i(10)))),
    ...lanes.map(n=>d.seq(
      d.set('x',op(0x96,op(0x98,load(g(n<256?'us':'opp'),n%256),d.i32x4Splat(i(0))),d.i32x4Splat(i(0x00800080)))),
      d.set('x',op(0x95,g('x'),g('x'))),
      d.set('mg',op(0xae,g('mg'),op(0xba,g('x'),load(g('head'),n)))),
      d.set('eg',op(0xae,g('eg'),op(0xba,g('x'),load(g('head'),512+n))))
    )),
    d.set('a',d.shr(sum('mg'),i(8))),d.set('z',d.shr(sum('eg'),i(8))),
    d.div(d.add(d.mul(g('a'),g('phase')),d.mul(g('z'),d.sub(i(24),g('phase')))),i(6144))
  ),true);
}
module.exports={install};
