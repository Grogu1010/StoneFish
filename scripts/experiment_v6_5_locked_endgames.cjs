'use strict';
// Narrow drawish-structure calibration. No terminal draw classification,
// tablebase, stored move or altered search horizon.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const file=path.join(__dirname,'wasm_v64_eval.cjs');let s=fs.readFileSync(file,'utf8');
function patch(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
const hint=`  b.addFunc('lockedEndgameScale',[],T_I32,[
    ['wp',T_I64],['bp',T_I64],['all',T_I64],['locked',T_I64],['other',T_I64],
    ['wn',T_I32],['bn',T_I32],['sq',T_I32],['king',T_I32],['front',T_I32],['step',T_I32],
    ['wB',T_I32],['bB',T_I32],['wColor',T_I32],['bColor',T_I32]
  ],()=>d.seq(
    d.if_(d.gt(d.gget('incPhase'),d.i32(4)),[d.ret(d.i32(100))]),
    d.set('wp',d.gget('wPawns')),d.set('bp',d.gget('bPawns')),
    d.set('wn',d.popcnt64(d.get('wp'))),d.set('bn',d.popcnt64(d.get('bp'))),
    d.if_(d.or(d.eqz(d.get('wn')),d.eqz(d.get('bn'))),[d.ret(d.i32(100))]),
    d.set('locked',d.i64_and(d.get('wp'),d.i64_shru(d.get('bp'),d.i64(8n)))),
    d.if_(d.eqz(d.i64_eqz(d.get('locked'))),[
      // One rook apiece, <=4 pawns, all on one edge pair of files.
      d.if_(d.and(d.eq(h.getPCnt(d.i32(4)),d.i32(1)),d.and(d.eq(h.getPCnt(d.i32(11)),d.i32(1)),d.eq(d.gget('incPhase'),d.i32(4)))),[
        d.set('all',d.i64_or(d.get('wp'),d.get('bp'))),
        d.if_(d.and(d.le(d.add(d.get('wn'),d.get('bn')),d.i32(4)),
          d.and(d.eq(d.abs32(d.sub(d.get('wn'),d.get('bn'))),d.i32(1)),
            d.or(d.i64_eqz(d.i64_and(d.get('all'),d.i64(-217020518514230020n))),
                 d.i64_eqz(d.i64_and(d.get('all'),d.i64(4557430888798830399n)))))),[
          d.if_(d.gt(d.get('wn'),d.get('bn')),[
            d.set('other',d.i64_and(d.get('wp'),d.not64(d.get('locked')))),
            d.set('king',d.gget('bk')),d.set('step',d.i32(8))
          ],[
            d.set('other',d.i64_and(d.get('bp'),d.not64(d.i64_shl(d.get('locked'),d.i64(8n))))),
            d.set('king',d.gget('wk')),d.set('step',d.i32(-8))
          ]),
          d.if_(d.eq(d.popcnt64(d.get('other')),d.i32(1)),[
            d.set('sq',d.ctz64(d.get('other'))),
            d.set('front',d.add(d.get('sq'),d.get('step'))),
            d.if_(d.and(d.ge(d.get('front'),d.i32(0)),d.lt(d.get('front'),d.i32(64))),[
              d.if_(d.and(d.le(d.abs32(d.sub(d.and(d.get('front'),d.i32(7)),d.and(d.get('king'),d.i32(7)))),d.i32(1)),
                d.le(d.abs32(d.sub(d.shru(d.get('front'),d.i32(3)),d.shru(d.get('king'),d.i32(3)))),d.i32(1))),[
                d.ret(d.i32(55))
              ])
            ])
          ])
        ])
      ]),
      // Opposite-colored bishops, no other nonpawn pieces, two or more
      // locked pawn pairs, and no more than two pawns' material difference.
      d.if_(d.and(d.eq(d.gget('incPhase'),d.i32(2)),
        d.and(d.eq(h.getPCnt(d.i32(3)),d.i32(1)),
          d.and(d.eq(h.getPCnt(d.i32(10)),d.i32(1)),
            d.and(d.ge(d.popcnt64(d.get('locked')),d.i32(2)),
              d.le(d.abs32(d.sub(d.get('wn'),d.get('bn'))),d.i32(2)))))),[
        d.set('wB',d.ctz64(d.gget('wBishops'))),d.set('bB',d.ctz64(d.gget('bBishops'))),
        d.set('wColor',d.and(d.add(d.and(d.get('wB'),d.i32(7)),d.shru(d.get('wB'),d.i32(3))),d.i32(1))),
        d.set('bColor',d.and(d.add(d.and(d.get('bB'),d.i32(7)),d.shru(d.get('bB'),d.i32(3))),d.i32(1))),
        d.if_(d.ne(d.get('wColor'),d.get('bColor')),[d.ret(d.i32(60))])
      ])
    ]),
    d.i32(100)
  ),true);
`;
// Explicit masks for all squares outside a/b and g/h files.
const mask=files=>BigInt.asIntN(64,Array.from({length:64},(_,i)=>i).filter(i=>files.includes(i%8)).reduce((a,i)=>a|(1n<<BigInt(i)),0n));
const fixed=hint.replace('-217020518514230020n',mask([2,3,4,5,6,7])+'n').replace('4557430888798830399n',mask([0,1,2,3,4,5])+'n');
patch("  b.addFunc('evaluateMiss',",fixed+"  b.addFunc('evaluateMiss',");
const a=s.indexOf("  b.addFunc('evaluateMiss',"),z=s.indexOf("  // Two adjacent entries",a);
assert.ok(a>=0&&z>a);let q=s.slice(a,z);
const marker="    ...(process.env.STONEFISH_NEURAL_RESIDUAL==='1'?";
assert.equal(q.split(marker).length,2);
q=q.replace(marker,()=>`    d.if_(d.le(d.get('phase'),d.i32(4)),[
      d.set('val',d.div(d.mul(d.get('val'),d.call('lockedEndgameScale')),d.i32(100)))
    ]),
`+marker);
s=s.slice(0,a)+q+s.slice(z);
patch("    d.set('cp', d.min32(d.gget('incPhase'), d.i32(24))),",`    d.if_(d.and(d.le(d.gget('incPhase'),d.i32(4)),d.ne(d.call('lockedEndgameScale'),d.i32(100))),[
      d.ret(d.i32(32767))
    ]),
    d.set('cp', d.min32(d.gget('incPhase'), d.i32(24))),`);
fs.writeFileSync(file,s);
