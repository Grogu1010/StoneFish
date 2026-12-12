'use strict';
// Narrow calibration independently screened in 288 fresh positions:
// R vs one minor, no pawns, defender king interior, kings >=3 apart,
// minor within two squares of defender king, neither king checked,
// neither piece attacked. Scale static assessment only, never a draw rule.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_eval.cjs');let s=fs.readFileSync(p,'utf8');
function once(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
const dist=(a,b)=>"d.max32(d.abs32(d.sub(d.and(d.get('"+a+"'),d.i32(7)),d.and(d.get('"+b+"'),d.i32(7)))),d.abs32(d.sub(d.shru(d.get('"+a+"'),d.i32(3)),d.shru(d.get('"+b+"'),d.i32(3)))))";
once("  b.addFunc('evaluateMiss',",`  b.addFunc('compactMinorScale',[],T_I32,[
    ['strong',T_I32],['sk',T_I32],['dk',T_I32],['rook',T_I32],['minor',T_I32],
    ['f',T_I32],['rank',T_I32],['minorBB',T_I64]
  ],()=>d.seq(
    d.if_(d.or(d.ne(d.gget('incPhase'),d.i32(3)),d.eqz(d.i64_eqz(d.i64_or(d.gget('wPawns'),d.gget('bPawns'))))),[
      d.ret(d.i32(100))
    ]),
    d.if_(d.and(d.eq(d.gget('incWPhase'),d.i32(2)),d.and(d.eq(d.gget('incBPhase'),d.i32(1)),d.eq(h.getPCnt(d.i32(4)),d.i32(1)))),[
      d.set('strong',d.i32(1)),d.set('sk',d.gget('wk')),d.set('dk',d.gget('bk')),
      d.set('rook',d.ctz64(d.gget('wRooks'))),d.set('minorBB',d.i64_or(d.gget('bKnights'),d.gget('bBishops')))
    ],[
      d.if_(d.and(d.eq(d.gget('incBPhase'),d.i32(2)),d.and(d.eq(d.gget('incWPhase'),d.i32(1)),d.eq(h.getPCnt(d.i32(11)),d.i32(1)))),[
        d.set('strong',d.i32(-1)),d.set('sk',d.gget('bk')),d.set('dk',d.gget('wk')),
        d.set('rook',d.ctz64(d.gget('bRooks'))),d.set('minorBB',d.i64_or(d.gget('wKnights'),d.gget('wBishops')))
      ],[d.ret(d.i32(100))])
    ]),
    d.if_(d.ne(d.popcnt64(d.get('minorBB')),d.i32(1)),[d.ret(d.i32(100))]),
    d.set('minor',d.ctz64(d.get('minorBB'))),
    d.set('f',d.and(d.get('dk'),d.i32(7))),d.set('rank',d.shru(d.get('dk'),d.i32(3))),
    d.if_(d.or(d.or(d.eqz(d.get('f')),d.eq(d.get('f'),d.i32(7))),d.or(d.eqz(d.get('rank')),d.eq(d.get('rank'),d.i32(7)))),[
      d.ret(d.i32(100))
    ]),
    d.if_(d.or(d.lt(${dist('sk','dk')},d.i32(3)),d.gt(${dist('dk','minor')},d.i32(2))),[
      d.ret(d.i32(100))
    ]),
    d.if_(d.or(d.call('isSquareAttacked',d.get('sk'),d.neg(d.get('strong'))),
      d.or(d.call('isSquareAttacked',d.get('dk'),d.get('strong')),
        d.or(d.call('isSquareAttacked',d.get('minor'),d.get('strong')),
          d.call('isSquareAttacked',d.get('rook'),d.neg(d.get('strong')))))),[
      d.ret(d.i32(100))
    ]),
    d.i32(45)
  ),true);
  b.addFunc('evaluateMiss',`);
const a=s.indexOf("  b.addFunc('evaluateMiss',"),z=s.indexOf("  // Two adjacent entries",a);assert.ok(a>=0&&z>a);
let q=s.slice(a,z);
const marker="    ...(process.env.STONEFISH_NEURAL_RESIDUAL==='1'?";
assert.equal(q.split(marker).length,2);
q=q.replace(marker,()=>`    d.if_(d.eq(d.get('phase'),d.i32(3)),[
      d.set('val',d.div(d.mul(d.get('val'),d.call('compactMinorScale')),d.i32(100)))
    ]),
`+marker);
s=s.slice(0,a)+q+s.slice(z);
once("    d.set('cp', d.min32(d.gget('incPhase'), d.i32(24))),",`    d.if_(d.and(d.eq(d.gget('incPhase'),d.i32(3)),d.ne(d.call('compactMinorScale'),d.i32(100))),[
      d.ret(d.i32(32767))
    ]),
    d.set('cp', d.min32(d.gget('incPhase'), d.i32(24))),`);
fs.writeFileSync(p,s);
