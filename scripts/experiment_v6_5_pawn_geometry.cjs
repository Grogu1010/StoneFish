'use strict';
// One-pawn bare-king geometry replaces the inappropriate mate-confinement
// score only in K+P vs K. No tablebase, stored move, or extra ply.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const file=path.join(__dirname,'wasm_v64_eval.cjs');let s=fs.readFileSync(file,'utf8');
function once(a,b){assert.equal(s.split(a).length,2,'anchor '+a);s=s.replace(a,b);}
const helpers=`  const kpkDist=(a,b)=>d.max32(d.abs32(d.sub(d.and(a,d.i32(7)),d.and(b,d.i32(7)))),d.abs32(d.sub(d.shru(a,d.i32(3)),d.shru(b,d.i32(3)))));
  b.addFunc('evaluatePawnGeometry',[],T_I32,[
    ['sign',T_I32],['turn',T_I32],['p',T_I32],['ak',T_I32],['dk',T_I32],['mirror',T_I32],
    ['f',T_I32],['r',T_I32],['ar',T_I32],['dr',T_I32],['df',T_I32],['promo',T_I32],
    ['j',T_I32],['sq',T_I32],['safe',T_I32],['keyRank',T_I32],['keyMin',T_I32],['keyMax',T_I32],
    ['keyDist',T_I32],['fileDist',T_I32],['score',T_I32]
  ],()=>d.seq(
    d.set('sign',d.ifVal(d.i64_eqz(d.gget('wPawns')),T_I32,d.i32(-1),d.i32(1))),
    d.set('mirror',d.ifVal(d.lt(d.get('sign'),d.i32(0)),T_I32,d.i32(56),d.i32(0))),
    d.set('turn',d.eq(d.gget('side'),d.get('sign'))),
    d.set('p',d.xor(d.wrap(d.ctz64(d.i64_or(d.gget('wPawns'),d.gget('bPawns')))),d.get('mirror'))),
    d.set('ak',d.xor(d.ifVal(d.get('mirror'),T_I32,d.gget('bk'),d.gget('wk')),d.get('mirror'))),
    d.set('dk',d.xor(d.ifVal(d.get('mirror'),T_I32,d.gget('wk'),d.gget('bk')),d.get('mirror'))),
    d.set('f',d.and(d.get('p'),d.i32(7))),d.set('r',d.shru(d.get('p'),d.i32(3))),
    d.set('ar',d.shru(d.get('ak'),d.i32(3))),d.set('dr',d.shru(d.get('dk'),d.i32(3))),d.set('df',d.and(d.get('dk'),d.i32(7))),
    d.set('promo',d.add(d.get('f'),d.i32(56))),
    // A defender to move can take the unprotected pawn immediately.
    d.if_(d.and(d.eqz(d.get('turn')),d.and(d.eq(kpkDist(d.get('dk'),d.get('p')),d.i32(1)),d.gt(kpkDist(d.get('ak'),d.get('p')),d.i32(1)))),[d.ret(d.i32(0))]),
    // Classic rook-pawn corner fortress: no large winning bonus.
    d.if_(d.and(d.or(d.eqz(d.get('f')),d.eq(d.get('f'),d.i32(7))),d.eq(d.get('dk'),d.get('promo'))),[d.ret(d.i32(0))]),
    // Conservative safe-push corridor: king distances are lower bounds
    // on defender travel time. Protected squares cannot be occupied by it.
    d.set('safe',d.i32(1)),
    d.for_('j',d.i32(1),d.le(d.get('j'),d.sub(d.i32(7),d.get('r'))),d.add(d.get('j'),d.i32(1)),
      d.set('sq',d.add(d.get('p'),d.shl(d.get('j'),d.i32(3)))),
      d.if_(d.or(d.eq(d.get('sq'),d.get('ak')),
        d.and(d.gt(kpkDist(d.get('ak'),d.get('sq')),d.i32(1)),
          d.le(kpkDist(d.get('dk'),d.get('sq')),d.add(d.get('j'),d.eqz(d.get('turn')))))),[d.set('safe',d.i32(0))])
    ),
    d.if_(d.get('safe'),[d.ret(d.mul(d.mul(d.get('sign'),d.gget('side')),d.add(d.i32(620),d.mul(d.get('r'),d.i32(25)))))]),
    // Otherwise use key-square approach, relative king rank, and opposition
    // as modest heuristics, never declare an unsupported position won.
    d.set('keyRank',d.min32(d.i32(7),d.add(d.get('r'),d.ifVal(d.le(d.get('r'),d.i32(3)),T_I32,d.i32(2),d.i32(1))))),
    d.set('keyMin',d.max32(d.i32(0),d.sub(d.get('f'),d.i32(1)))),
    d.set('keyMax',d.min32(d.i32(7),d.add(d.get('f'),d.i32(1)))),
    d.set('fileDist',d.max32(d.i32(0),d.max32(d.sub(d.get('keyMin'),d.and(d.get('ak'),d.i32(7))),d.sub(d.and(d.get('ak'),d.i32(7)),d.get('keyMax'))))),
    d.set('keyDist',d.max32(d.get('fileDist'),d.abs32(d.sub(d.get('keyRank'),d.get('ar'))))),
    d.set('score',d.add(d.add(d.i32(45),d.mul(d.get('r'),d.i32(18))),
      d.add(d.mul(d.max32(d.i32(0),d.sub(d.get('ar'),d.get('r'))),d.i32(22)),
        d.add(d.mul(d.get('keyDist'),d.i32(-28)),d.mul(d.sub(kpkDist(d.get('dk'),d.get('promo')),kpkDist(d.get('ak'),d.get('promo'))),d.i32(12))))),
    d.if_(d.and(d.eq(d.get('df'),d.get('f')),d.and(d.gt(d.get('dr'),d.get('r')),d.le(d.get('ar'),d.get('r')))),[
      d.set('score',d.min32(d.get('score'),d.i32(45)))
    ]),
    d.if_(d.and(d.eq(kpkDist(d.get('ak'),d.get('dk')),d.i32(2)),d.or(d.eq(d.get('ar'),d.get('dr')),d.eq(d.and(d.get('ak'),d.i32(7)),d.get('df')))),[
      d.set('score',d.add(d.get('score'),d.ifVal(d.get('turn'),T_I32,d.i32(-18),d.i32(18))))
    ]),
    d.set('score',d.max32(d.i32(0),d.min32(d.i32(240),d.get('score')))),
    d.mul(d.mul(d.get('sign'),d.gget('side')),d.get('score'))
  ),true);
`;
once("  b.addFunc('evaluateMiss',",helpers+"  b.addFunc('evaluateMiss',");
once('    // Mopup branch',`    // Cheap geometry only for a single pawn versus bare king.
    d.if_(d.and(d.eqz(d.get('phase')),d.eq(d.add(d.get('wpc'),d.get('bpc')),d.i32(1))),[
      d.set('val',d.call('evaluatePawnGeometry')),
      d.if_(d.gget('evalCacheEnabled'),[
        d.st64(d.get('entryPtr'),d.gget('hash'),0),
        d.st32(d.get('entryPtr'),d.get('val'),8),
        d.st32(d.get('entryPtr'),d.gget('evalCacheEpochCount'),12)
      ]),
      d.ret(d.get('val'))
    ]),
    // Mopup branch`);
fs.writeFileSync(file,s);console.log('Single-pawn geometry evaluator installed; all other evaluation paths unchanged.');
