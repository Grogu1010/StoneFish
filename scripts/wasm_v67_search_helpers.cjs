'use strict';

const d = require('./wasm_dsl.cjs');
const { T_I32, T_I64, T_V128, T_VOID } = d;
const { M, h } = require('./wasm_v67_layout.cjs');
const { zPieceIdx, capHistIdxExpr } = require('./wasm_v67_movegen.cjs');

const MATE_SCORE = 30000;
const MATE_BOUND = 29000;
const INF = 32000;

function contBaseExpr(prevMoveExpr) {
  const prevIdx = d.or(
    d.shl(d.sub(d.and(d.shru(prevMoveExpr, d.i32(12)), d.i32(7)), d.i32(1)), d.i32(6)),
    d.and(d.shru(prevMoveExpr, d.i32(6)), d.i32(63))
  );
  return d.ifVal(d.ne(prevMoveExpr, d.i32(0)), T_I32,
    d.add(d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.i32(0), d.i32(384 * M.CONT_WIDTH)),
      d.mul(prevIdx, d.i32(M.CONT_WIDTH))),
    d.i32(-1));
}

function contIdxExpr(baseVar, moveExpr, toExpr) {
  return d.add(d.get(baseVar),
    d.add(d.shl(d.sub(d.and(d.shru(moveExpr, d.i32(12)), d.i32(7)), d.i32(1)), d.i32(6)), toExpr));
}

function andThen(condition, predicate) {
  return d.ifVal(condition, T_I32, predicate, d.i32(0));
}

function clamp32(expr, lo, hi) {
  return d.max32(d.i32(lo), d.min32(d.i32(hi), expr));
}

function corrOffsetExpr() {
  return clamp32(
    d.shr(
      d.add(
        h.ld16sA(M.corrHist, h.corrIdx()),
        d.add(h.ld16sA(M.corr2, h.corr2Idx()), h.ld16sA(M.corr3, h.corr3Idx()))
      ),
      d.i32(5)
    ),
    -140,
    140
  );
}

function drawAtPly() {
  return d.ifVal(
    d.ifVal(d.ge(d.gget('halfmove'), d.i32(4)), T_I32,
      d.call('isRepetitionOrFiftyMove', d.get('ply')), d.i32(0)),
    T_I32, d.i32(1),
    d.ifVal(d.i64_eqz(d.i64_or(d.gget('wPawns'), d.gget('bPawns'))), T_I32,
      d.call('isInsufficientMaterial'), d.i32(0))
  );
}

function emitTTProbe() {
  return d.seq(
    d.set('ttBucket', h.ttBucketIdx()),
    d.set('ttPtr', h.ttBucketPtr(d.get('ttBucket'))),
    d.set('ttTag', d.wrap(d.i64_shru(d.gget('hash'), d.i64(32n)))),
    d.set('ttHit', d.i32(0)),
    d.set('flag', d.i32(0)),
    d.set('ttWord2', d.i32(0)),
    d.if_(d.eq(d.ld32(d.get('ttPtr'), 0), d.get('ttTag')), [
      d.set('ttWord2', d.ld32(d.get('ttPtr'), 12)),
      d.set('flag', d.and(d.shru(d.get('ttWord2'), d.i32(8)), d.i32(255))),
      d.if_(d.ne(d.get('flag'), d.i32(0)), [
        d.set('ttHit', d.i32(1))
      ])
    ]),
    d.if_(d.eqz(d.get('ttHit')), [
      d.set('ttPtr2', d.addNoWrap(d.get('ttPtr'), d.i32(16))),
      d.if_(d.eq(d.ld32(d.get('ttPtr2'), 0), d.get('ttTag')), [
        d.set('w2', d.ld32(d.get('ttPtr2'), 12)),
        d.set('fl2', d.and(d.shru(d.get('w2'), d.i32(8)), d.i32(255))),
        d.if_(d.ne(d.get('fl2'), d.i32(0)), [
          d.set('ttPtr', d.get('ttPtr2')),
          d.set('ttWord2', d.get('w2')),
          d.set('flag', d.get('fl2')),
          d.set('ttHit', d.i32(1))
        ])
      ])
    ])
  );
}

function checkAtPly() {
  return d.call('cachedCheckState', d.get('ply'));
}

function checkChild(plyExpr) {
  return d.call('cacheCheckAfterMake', d.get('m'), plyExpr);
}

function filterEvasionList(count, inCheck, plyExpr) {
  return [d.if_(d.ne(d.get(inCheck), d.i32(0)), [d.set(count, d.call('filterEvasions', plyExpr, d.get(count)))])];
}

function ttQuality(word, flag) {
  const bound = d.and(d.get(flag), d.i32(3));
  const pvBonus = d.ifVal(d.ne(d.and(d.get(flag), d.i32(4)), d.i32(0)), T_I32, d.i32(2), d.i32(0));
  return d.add(
    d.neg(d.shl(d.and(d.sub(d.gget('searchAge'), d.shru(d.get(word), d.i32(16))), d.i32(65535)), d.i32(2))),
    d.add(d.shr(d.shl(d.get(word), d.i32(24)), d.i32(24)),
      d.add(d.ifVal(d.eq(bound, d.i32(1)), T_I32, d.i32(2), d.i32(0)), pvBonus))
  );
}

function pickHighestScoreScalar() {
  const pick = offset => [
    d.set('sc', d.ld32(d.get('p'), 0x10000 + offset)),
    d.set('betterScalar', d.gt(d.get('sc'), d.get('bestSc'))),
    d.set('bestPtr', d.select(d.add(d.get('p'), d.i32(offset)), d.get('bestPtr'), d.get('betterScalar'))),
    d.set('bestSc', d.select(d.get('sc'), d.get('bestSc'), d.get('betterScalar')))
  ];
  return d.seq(
    d.set('p', d.add(d.get('startPtr'), d.i32(4))),
    d.while_(d.leu(d.add(d.get('p'), d.i32(16)), d.get('endPtr')),
      ...pick(0), ...pick(4), ...pick(8), ...pick(12),
      d.set('p', d.add(d.get('p'), d.i32(16)))
    ),
    d.while_(d.ltu(d.get('p'), d.get('endPtr')),
      ...pick(0), d.set('p', d.add(d.get('p'), d.i32(4)))
    )
  );
}

function pickHighestScoreVector() {
  const score = offset => h.ld32A(M.scoreBuf, d.add(d.get('base'), offset));
  const lanes = d.get('maxScores');
  const load = offset => d.v128Load(d.shl(d.add(d.get('base'), offset), d.i32(2)), M.scoreBuf);
  return d.seq(
    d.set('bestIdx', d.get('start')),
    d.set('maxScores', d.i32x4Splat(d.get('bestSc'))),
    d.for_('i', d.get('start'), d.le(d.add(d.get('i'), d.i32(4)), d.get('count')), d.add(d.get('i'), d.i32(4)),
      d.set('maxScores', d.i32x4Max(lanes, load(d.get('i'))))
    ),
    d.set('bestSc', d.max32(d.max32(d.i32x4Extract(lanes, 0), d.i32x4Extract(lanes, 1)),
      d.max32(d.i32x4Extract(lanes, 2), d.i32x4Extract(lanes, 3)))),
    d.while_(d.lt(d.get('i'), d.get('count')),
      d.set('bestSc', d.max32(d.get('bestSc'), score(d.get('i')))),
      d.set('i', d.add(d.get('i'), d.i32(1)))
    ),
    d.set('maxScores', d.i32x4Splat(d.get('bestSc'))),
    d.blockL('bestScoreLocated', [
      d.if_(d.eq(d.get('bestSc'), d.get('startSc')), [d.brL('bestScoreLocated')]),
      d.while_(d.le(d.add(d.get('bestIdx'), d.i32(4)), d.get('count')),
        d.set('better', d.i32x4Mask(d.i32x4Equal(lanes, load(d.get('bestIdx'))))),
        d.if_(d.get('better'), [
          d.set('bestIdx', d.add(d.get('bestIdx'), d.ctz(d.get('better')))),
          d.brL('bestScoreLocated')
        ]),
        d.set('bestIdx', d.add(d.get('bestIdx'), d.i32(4)))
      ),
      d.while_(d.ne(score(d.get('bestIdx')), d.get('bestSc')),
        d.set('bestIdx', d.add(d.get('bestIdx'), d.i32(1)))
      )
    ]),
    d.set('bestPtr', h.addr4(M.moveBuf, d.add(d.get('base'), d.get('bestIdx'))))
  );
}

function addSearchHelperFuncs(b, vectorPicker = true, forge = false, compass = false, forcing = false) {
  const policy = compass ? require('./compass.cjs') : null;
  if (policy) policy.build(b);
  if (forge) b.addFunc('learnQuietSwing', [['move',T_I32],['parent',T_I32],['child',T_I32]],T_VOID,
    [['idx',T_I32],['old',T_I32],['delta',T_I32]],()=>d.seq(
      d.if_(d.and(d.lt(d.abs32(d.get('parent')),d.i32(1500)),d.lt(d.abs32(d.get('child')),d.i32(1500))),[
        // History belongs to the previous mover. Offset both tempo bonuses.
        d.set('idx',d.add(d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I32,d.i32(4096),d.i32(0)),
          d.or(d.shl(d.and(d.get('move'),d.i32(63)),d.i32(6)),d.and(d.shru(d.get('move'),d.i32(6)),d.i32(63))))),
        d.set('old',h.ld32A(M.historyTable,d.get('idx'))),
        d.set('delta',clamp32(d.sub(d.i32(24),d.add(d.get('parent'),d.get('child'))),-96,96)),
        h.st32A(M.historyTable,d.get('idx'),d.sub(d.add(d.get('old'),d.get('delta')),
          d.shr(d.mul(d.get('old'),d.abs32(d.get('delta'))),d.i32(14))))
      ])
    ));
  // 0. isExactDraw(ply) -> i32
  b.addFunc('isExactDraw', [['ply', T_I32]], T_I32, [
    ['i', T_I32], ['minIdx', T_I32], ['idx', T_I32], ['count', T_I32], ['curHash', T_I64]
  ], () => d.seq(
    d.if_(d.ge(d.gget('nullPly'), d.i32(0)), [d.ret(d.i32(0))]),
    d.if_(d.ge(d.gget('halfmove'), d.i32(100)), [d.ret(d.i32(1))]),
    d.if_(d.lt(d.gget('halfmove'), d.i32(4)), [d.ret(d.i32(0))]),
    d.set('curHash', d.gget('hash')),
    d.set('minIdx', d.max32(d.i32(1), d.sub(d.get('ply'), d.gget('halfmove')))),
    d.set('count', d.i32(0)),
    d.set('i', d.sub(d.get('ply'), d.i32(2))),
    d.while_(d.ge(d.get('i'), d.get('minIdx')),
      d.if_(d.i64_eq(h.ld64A(M.repPathHash, d.get('i')), d.get('curHash')), [
        d.set('count', d.add(d.get('count'), d.i32(1))),
        d.if_(d.ge(d.get('count'), d.i32(2)), [d.ret(d.i32(1))])
      ]),
      d.set('i', d.sub(d.get('i'), d.i32(2)))
    ),
    d.if_(d.lt(d.gget('halfmove'), d.get('ply')), [d.ret(d.i32(0))]),
    d.if_(d.lt(d.gget('rootHistLen'), d.i32(8)), [
      d.for_('i', d.i32(0), d.lt(d.get('i'), d.gget('rootHistLen')), d.add(d.get('i'), d.i32(1)),
        d.if_(d.i64_eq(h.ld64A(M.rootHistHash, d.get('i')), d.get('curHash')), [
          d.ret(d.ge(d.add(d.get('count'), h.ld8uA(M.rootHistCounts, d.get('i'))), d.i32(2)))
        ])
      ),
      d.ret(d.i32(0))
    ]),
    d.set('idx', h.hashMix32(d.get('curHash'), 2047)),
    d.while_(h.ld8uA(M.rootHistHashValid, d.get('idx')),
      d.if_(d.i64_eq(h.ld64A(M.rootHistHashMap, d.get('idx')), d.get('curHash')), [
        d.ret(d.ge(d.add(d.get('count'), h.ld8uA(M.rootHistHashValid, d.get('idx'))), d.i32(2)))
      ]),
      d.set('idx', d.and(d.add(d.get('idx'), d.i32(1)), d.i32(2047)))
    ),
    d.i32(0)
  ));

  // 1. isRepetitionOrFiftyMove(ply) -> i32
  b.addFunc('isRepetitionOrFiftyMove', [['ply', T_I32]], T_I32, [
    ['minIdx', T_I32], ['i', T_I32], ['idx', T_I32], ['cnt', T_I32], ['curHash', T_I64]
  ], () => d.seq(
    d.if_(d.gget('exactRepetition'), [d.ret(d.call('isExactDraw', d.get('ply')))]),
    d.if_(d.ge(d.gget('halfmove'), d.i32(100)), [d.ret(d.i32(1))]),
    d.if_(d.lt(d.gget('halfmove'), d.i32(4)), [d.ret(d.i32(0))]),
    d.set('curHash', d.gget('hash')),
    d.set('minIdx', d.ifVal(d.gt(d.get('ply'), d.gget('halfmove')), T_I32, d.sub(d.get('ply'), d.gget('halfmove')), d.i32(0))),
    d.set('i', d.sub(d.get('ply'), d.i32(2))),
    d.while_(d.ge(d.get('i'), d.get('minIdx')),
      d.if_(d.i64_eq(h.ld64A(M.repPathHash, d.get('i')), d.get('curHash')), [d.ret(d.i32(1))]),
      d.set('i', d.sub(d.get('i'), d.i32(2)))
    ),
    d.set('cnt', d.gget('rootHistLen')),
    d.if_(d.eqz(d.get('cnt')), [d.ret(d.i32(0))]),
    d.if_(d.lt(d.get('cnt'), d.i32(8)), [
      d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('cnt')), d.add(d.get('i'), d.i32(1)),
        d.if_(d.i64_eq(h.ld64A(M.rootHistHash, d.get('i')), d.get('curHash')), [d.ret(d.i32(1))])
      ),
      d.ret(d.i32(0))
    ]),
    d.set('idx', h.hashMix32(d.get('curHash'), 2047)),
    d.while_(h.ld8uA(M.rootHistHashValid, d.get('idx')),
      d.if_(d.i64_eq(h.ld64A(M.rootHistHashMap, d.get('idx')), d.get('curHash')), [d.ret(d.i32(1))]),
      d.set('idx', d.and(d.add(d.get('idx'), d.i32(1)), d.i32(2047)))
    ),
    d.i32(0)
  ));

  // 2. hasNonPawnMaterial(s) -> i32
  b.addFunc('hasNonPawnMaterial', [['s', T_I32]], T_I32, [], () =>
    d.eqz(d.i64_eqz(d.ifVal(
      d.eq(d.get('s'), d.i32(1)), T_I64, d.gget('wNonPawn'), d.gget('bNonPawn')
    ))),
    false, { inline: true }
  );

  // 3. isInsufficientMaterial() -> i32
  b.addFunc('isInsufficientMaterial', [], T_I32, [
    ['wm', T_I32], ['bm', T_I32], ['color', T_I32], ['sq', T_I32], ['p', T_I32], ['c', T_I32], ['bits', T_I64]
  ], () => d.seq(
    d.if_(d.ne(
      d.or(d.or(h.getPCnt(d.i32(1)), h.getPCnt(d.i32(8))),
        d.or(d.or(h.getPCnt(d.i32(4)), h.getPCnt(d.i32(11))),
          d.or(h.getPCnt(d.i32(5)), h.getPCnt(d.i32(12))))),
      d.i32(0)
    ), [d.ret(d.i32(0))]),
    d.set('wm', d.add(h.getPCnt(d.i32(2)), h.getPCnt(d.i32(3)))),
    d.set('bm', d.add(h.getPCnt(d.i32(9)), h.getPCnt(d.i32(10)))),
    d.if_(d.and(d.eqz(d.get('wm')), d.eqz(d.get('bm'))), [d.ret(d.i32(1))]),
    d.if_(d.eq(d.add(d.get('wm'), d.get('bm')), d.i32(1)), [d.ret(d.i32(1))]),
    d.if_(d.or(d.ne(h.getPCnt(d.i32(2)), d.i32(0)), d.ne(h.getPCnt(d.i32(9)), d.i32(0))), [d.ret(d.i32(0))]),
    d.set('color', d.i32(-1)),
    d.set('bits', d.i64_or(d.gget('wNonPawn'), d.gget('bNonPawn'))),
    d.while_(d.eqz(d.i64_eqz(d.get('bits'))),
      h.popLsb('bits', 'sq'),
      d.set('p', h.getBoard(d.get('sq'))),
      d.if_(d.or(d.eq(d.get('p'), d.i32(3)), d.eq(d.get('p'), d.i32(-3))), [
        d.set('c', d.and(d.add(d.and(d.get('sq'), d.i32(7)), d.shr(d.get('sq'), d.i32(3))), d.i32(1))),
        d.if_(d.eq(d.get('color'), d.i32(-1)), [
          d.set('color', d.get('c'))
        ], [
          d.if_(d.ne(d.get('color'), d.get('c')), [d.ret(d.i32(0))])
        ])
      ])
    ),
    d.i32(1)
  ));

  // 4. isStalemateNoMoves(myKing) -> i32
  b.addFunc('isStalemateNoMoves', [['myKing', T_I32]], T_I32, [
    ['nsq', T_I32], ['us', T_I32], ['cMask', T_I64]
  ], () => d.seq(
    d.set('us', d.gget('side')),
    d.set('cMask', d.i64_and(
      h.ld64A(M.KING_ATK, d.get('myKing')),
      d.not64(d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I64, d.gget('wOcc'), d.gget('bOcc')))
    )),
    d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
      h.popLsb('cMask', 'nsq'),
      d.if_(d.eqz(d.call('isSquareAttacked', d.get('nsq'), d.neg(d.get('us')))), [d.ret(d.i32(0))])
    ),
    d.i32(1)
  ));

  // 5. isPseudoLegal(m) -> i32
  b.addFunc('isPseudoLegal', [['m', T_I32]], T_I32, [
    ['from', T_I32], ['to', T_I32], ['piece', T_I32], ['cap', T_I32], ['flags', T_I32],
    ['us', T_I32], ['target', T_I32], ['df', T_I32], ['dr', T_I32], ['promo', T_I32], ['idx', T_I32]
  ], () => d.seq(
    d.set('from', d.and(d.get('m'), d.i32(63))),
    d.set('to', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
    d.set('piece', d.and(d.shru(d.get('m'), d.i32(12)), d.i32(7))),
    d.set('cap', d.and(d.shru(d.get('m'), d.i32(15)), d.i32(7))),
    d.set('flags', d.and(d.shru(d.get('m'), d.i32(21)), d.i32(15))),
    d.set('us', d.gget('side')),
    d.if_(d.or(d.or(d.eqz(d.get('piece')), d.gt(d.get('piece'), d.i32(6))),
      d.or(d.eq(d.get('from'), d.get('to')), d.ge(d.get('cap'), d.i32(6)))), [d.ret(d.i32(0))]),
    d.if_(d.ne(h.getBoard(d.get('from')), d.mul(d.get('us'), d.get('piece'))), [d.ret(d.i32(0))]),

    d.if_(d.ne(d.and(d.get('flags'), d.i32(14)), d.i32(0)), [
      d.if_(d.ne(d.and(d.get('flags'), d.i32(2)), d.i32(0)), [
        d.if_(d.and(d.and(d.eq(d.get('to'), d.gget('ep')), d.eq(d.get('piece'), d.i32(1))),
          d.and(d.eq(d.get('cap'), d.i32(1)),
            d.i64_eqz(d.i64_and(d.not64(d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I64,
              h.ld64A(M.W_PAWN_ATK_TO, d.get('to')), h.ld64A(M.B_PAWN_ATK_TO, d.get('to')))), d.bit64(d.get('from')))))), [
          d.ret(d.and(d.eqz(h.getBoard(d.get('to'))), d.eq(h.getBoard(d.add(d.get('to'), d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(-8), d.i32(8)))), d.neg(d.get('us')))))
        ]),
        d.ret(d.i32(0))
      ]),
      d.if_(d.ne(d.and(d.get('flags'), d.i32(4)), d.i32(0)), [
        d.if_(d.ne(d.get('piece'), d.i32(6)), [d.ret(d.i32(0))]),
        d.if_(d.eq(d.get('us'), d.i32(1)), [
          d.ret(d.and(
            d.and(d.ne(d.and(d.gget('castling'), d.i32(1)), d.i32(0)), d.and(d.eq(d.get('from'), d.i32(4)), d.eq(d.get('to'), d.i32(6)))),
            d.and(d.and(d.eq(h.getBoard(d.i32(7)), d.i32(4)), d.and(d.eqz(h.getBoard(d.i32(5))), d.eqz(h.getBoard(d.i32(6))))),
              d.and(d.eqz(d.call('isSquareAttacked', d.i32(4), d.i32(-1))),
                d.and(d.eqz(d.call('isSquareAttacked', d.i32(5), d.i32(-1))), d.eqz(d.call('isSquareAttacked', d.i32(6), d.i32(-1))))))
          ))
        ], [
          d.ret(d.and(
            d.and(d.ne(d.and(d.gget('castling'), d.i32(4)), d.i32(0)), d.and(d.eq(d.get('from'), d.i32(60)), d.eq(d.get('to'), d.i32(62)))),
            d.and(d.and(d.eq(h.getBoard(d.i32(63)), d.i32(-4)), d.and(d.eqz(h.getBoard(d.i32(61))), d.eqz(h.getBoard(d.i32(62))))),
              d.and(d.eqz(d.call('isSquareAttacked', d.i32(60), d.i32(1))),
                d.and(d.eqz(d.call('isSquareAttacked', d.i32(61), d.i32(1))), d.eqz(d.call('isSquareAttacked', d.i32(62), d.i32(1))))))
          ))
        ])
      ]),
      d.if_(d.ne(d.and(d.get('flags'), d.i32(8)), d.i32(0)), [
        d.if_(d.ne(d.get('piece'), d.i32(6)), [d.ret(d.i32(0))]),
        d.if_(d.eq(d.get('us'), d.i32(1)), [
          d.ret(d.and(
            d.and(d.ne(d.and(d.gget('castling'), d.i32(2)), d.i32(0)), d.and(d.eq(d.get('from'), d.i32(4)), d.eq(d.get('to'), d.i32(2)))),
            d.and(d.and(d.eq(h.getBoard(d.i32(0)), d.i32(4)), d.and(d.eqz(h.getBoard(d.i32(1))), d.and(d.eqz(h.getBoard(d.i32(2))), d.eqz(h.getBoard(d.i32(3)))))),
              d.and(d.eqz(d.call('isSquareAttacked', d.i32(4), d.i32(-1))),
                d.and(d.eqz(d.call('isSquareAttacked', d.i32(3), d.i32(-1))), d.eqz(d.call('isSquareAttacked', d.i32(2), d.i32(-1))))))
          ))
        ], [
          d.ret(d.and(
            d.and(d.ne(d.and(d.gget('castling'), d.i32(8)), d.i32(0)), d.and(d.eq(d.get('from'), d.i32(60)), d.eq(d.get('to'), d.i32(58)))),
            d.and(d.and(d.eq(h.getBoard(d.i32(56)), d.i32(-4)), d.and(d.eqz(h.getBoard(d.i32(57))), d.and(d.eqz(h.getBoard(d.i32(58))), d.eqz(h.getBoard(d.i32(59)))))),
              d.and(d.eqz(d.call('isSquareAttacked', d.i32(60), d.i32(1))),
                d.and(d.eqz(d.call('isSquareAttacked', d.i32(59), d.i32(1))), d.eqz(d.call('isSquareAttacked', d.i32(58), d.i32(1))))))
          ))
        ])
      ])
    ]),

    d.set('target', h.getBoard(d.get('to'))),
    d.if_(d.ne(d.get('cap'), d.i32(0)), [
      d.if_(d.or(d.ge(d.mul(d.get('target'), d.get('us')), d.i32(0)), d.ne(d.abs32(d.get('target')), d.get('cap'))), [d.ret(d.i32(0))])
    ], [
      d.if_(d.ne(d.get('target'), d.i32(0)), [d.ret(d.i32(0))])
    ]),

    d.if_(d.eq(d.get('piece'), d.i32(1)), [
      d.set('df', d.sub(d.and(d.get('to'), d.i32(7)), d.and(d.get('from'), d.i32(7)))),
      d.set('dr', d.sub(d.shr(d.get('to'), d.i32(3)), d.shr(d.get('from'), d.i32(3)))),
      d.if_(d.and(d.ne(d.get('dr'), d.get('us')), d.eqz(d.and(d.get('flags'), d.i32(1)))), [d.ret(d.i32(0))]),
      d.set('promo', d.and(d.shru(d.get('m'), d.i32(18)), d.i32(7))),
      d.if_(d.and(d.ne(d.get('promo'), d.i32(0)), d.ne(d.shr(d.get('to'), d.i32(3)), d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(7), d.i32(0)))), [d.ret(d.i32(0))]),
      d.if_(d.and(d.eqz(d.get('promo')), d.eq(d.shr(d.get('to'), d.i32(3)), d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(7), d.i32(0)))), [d.ret(d.i32(0))]),
      d.if_(d.ne(d.get('cap'), d.i32(0)), [d.ret(d.or(d.eq(d.get('df'), d.i32(1)), d.eq(d.get('df'), d.i32(-1))))]),
      d.if_(d.ne(d.get('df'), d.i32(0)), [d.ret(d.i32(0))]),
      d.if_(d.ne(d.and(d.get('flags'), d.i32(1)), d.i32(0)), [
        d.if_(d.or(d.ne(d.get('dr'), d.shl(d.get('us'), d.i32(1))),
          d.ne(d.shr(d.get('from'), d.i32(3)), d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(1), d.i32(6)))), [d.ret(d.i32(0))]),
        d.ret(d.and(d.eqz(h.getBoard(d.shr(d.add(d.get('from'), d.get('to')), d.i32(1)))), d.eqz(h.getBoard(d.get('to')))))
      ]),
      d.ret(d.i32(1))
    ]),

    d.if_(d.eq(d.get('piece'), d.i32(2)), [
      d.ret(d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.KNIGHT_ATK, d.get('from')), d.bit64(d.get('to'))))))
    ]),
    d.if_(d.eq(d.get('piece'), d.i32(6)), [
      d.ret(d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.KING_ATK, d.get('from')), d.bit64(d.get('to'))))))
    ]),
    d.if_(d.and(d.ge(d.get('piece'), d.i32(3)), d.le(d.get('piece'), d.i32(5))), [
      d.set('idx', d.or(d.shl(d.get('from'), d.i32(6)), d.get('to'))),
      d.set('df', h.ld8sA(M.LINE_TYPE, d.get('idx'))),
      d.if_(d.or(d.eqz(d.get('df')), d.or(
        d.and(d.eq(d.get('piece'), d.i32(3)), d.ne(d.get('df'), d.i32(1))),
        d.and(d.eq(d.get('piece'), d.i32(4)), d.ne(d.get('df'), d.i32(2))))), [d.ret(d.i32(0))]),
      d.if_(d.eqz(d.i64_eqz(d.i64_and(d.i64_or(d.gget('wOcc'), d.gget('bOcc')), h.ld64A(M.BETWEEN_BB, d.get('idx'))))), [d.ret(d.i32(0))])
    ]),
    d.i32(1)
  ));

  // 6. scoreMoves(ply, count, ttBest, prevMove, inQ) -> uses captureHist + 1-ply contHist + 2-ply cont2Hist
  b.addFunc('scoreMoves', [
    ['ply', T_I32], ['count', T_I32], ['ttBest', T_I32], ['prevMove', T_I32], ['inQ', T_I32]
  ], T_VOID, [
    ['base', T_I32], ['sideIdx', T_I32], ['k1', T_I32], ['k2', T_I32], ['cm', T_I32],
    ['contBase', T_I32], ['cont2Base', T_I32], ['prev2Move', T_I32],
    ['quietInit', T_I32], ['us', T_I32], ['slot', T_I32],
    ['i', T_I32], ['m', T_I32], ['promo', T_I32], ['cap', T_I32], ['piece', T_I32],
    ['to', T_I32], ['from', T_I32], ['pawnDef', T_I32],
    ['see', T_I32], ['hv', T_I32], ['ch', T_I32]
  ], () => d.seq(
    d.set('base', d.shl(d.get('ply'), d.i32(8))),
    d.set('us', d.gget('side')),
    d.set('quietInit', d.i32(0)),

    d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('count')), d.add(d.get('i'), d.i32(1)),
      d.set('slot', d.add(d.get('base'), d.get('i'))),
      d.set('m', h.ld32A(M.moveBuf, d.get('slot'))),
      d.if_(d.eq(d.get('m'), d.get('ttBest')), [
        h.st32A(M.scoreBuf, d.get('slot'), d.i32(100000000))
      ], [
        d.set('promo', d.and(d.shru(d.get('m'), d.i32(18)), d.i32(7))),
        d.set('cap', d.and(d.shru(d.get('m'), d.i32(15)), d.i32(7))),
        d.set('piece', d.and(d.shru(d.get('m'), d.i32(12)), d.i32(7))),
        d.if_(d.or(d.ne(d.get('cap'), d.i32(0)), d.ne(d.get('promo'), d.i32(0))), [
          d.set('to', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
          d.set('ch', d.ifVal(d.and(d.gt(d.get('cap'), d.i32(0)), d.le(d.get('cap'), d.i32(5))), T_I32,
            d.shr(h.ld16sA(M.captureHist, capHistIdxExpr(d.get('us'), d.get('piece'), d.get('to'), d.get('cap'))), d.i32(3)),
            d.i32(0))),
          d.if_(d.or(d.ge(d.get('cap'), d.get('piece')), d.and(d.gt(d.get('cap'), d.i32(0)), d.gt(d.get('promo'), d.i32(0)))), [
            d.set('hv', d.add(d.i32(50000000), d.add(
              d.add(d.ifVal(d.ne(d.get('promo'), d.i32(0)), T_I32, d.shl(h.ld32A(M.MG_VAL, d.get('promo')), d.i32(2)), d.i32(0)), d.get('ch')),
              d.sub(d.mul(d.get('cap'), d.i32(1600)), d.shl(d.get('piece'), d.i32(4)))
            ))),
            h.st32A(M.scoreBuf, d.get('slot'), d.get('hv'))
          ], [
            d.set('pawnDef', d.ifVal(
              d.eqz(d.get('promo')),
              T_I32,
              d.eqz(d.i64_eqz(d.i64_and(
                d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I64,
                  h.ld64A(M.B_PAWN_ATK_TO, d.get('to')),
                  h.ld64A(M.W_PAWN_ATK_TO, d.get('to'))),
                d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I64, d.gget('bPawns'), d.gget('wPawns'))
              ))),
              d.i32(0)
            )),
            d.if_(d.get('pawnDef'), [
              d.set('see', d.sub(h.ld32A(M.SEE_VAL, d.get('cap')), h.ld32A(M.SEE_VAL, d.get('piece')))),
              h.st32A(M.scoreBuf, d.get('slot'),
                d.add(d.ifVal(d.get('inQ'), T_I32, d.i32(-1000000), d.i32(-50000)), d.get('see')))
            ], [
              d.set('see', d.call('seeCapture', d.get('m'))),
              d.if_(d.ge(d.get('see'), d.i32(0)), [
                d.set('hv', d.add(d.i32(48000000), d.add(d.add(d.shl(d.get('see'), d.i32(4)), d.get('ch')), d.add(
                  d.ifVal(d.ne(d.get('promo'), d.i32(0)), T_I32, d.shl(h.ld32A(M.MG_VAL, d.get('promo')), d.i32(2)), d.i32(0)),
                  d.sub(d.shl(d.get('cap'), d.i32(7)), d.get('piece'))
                )))),
                h.st32A(M.scoreBuf, d.get('slot'), d.get('hv'))
              ], [
                h.st32A(M.scoreBuf, d.get('slot'),
                  d.add(d.ifVal(d.get('inQ'), T_I32, d.i32(-1000000), d.i32(-50000)), d.get('see')))
              ])
            ])
          ])
        ], [
          d.if_(d.eqz(d.get('quietInit')), [
            d.set('quietInit', d.i32(1)),
            d.set('sideIdx', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(0), d.i32(4096))),
            d.set('k1', h.ld32A(M.killer1, d.get('ply'))),
            d.set('k2', h.ld32A(M.killer2, d.get('ply'))),
            d.set('cm', d.ifVal(d.ne(d.get('prevMove'), d.i32(0)), T_I32,
              h.ld32A(M.counterMoves, d.or(d.shl(d.and(d.get('prevMove'), d.i32(63)), d.i32(6)), d.and(d.shru(d.get('prevMove'), d.i32(6)), d.i32(63)))),
              d.i32(0))),
            d.set('contBase', contBaseExpr(d.get('prevMove'))),
            d.set('prev2Move', d.ifVal(d.ge(d.get('ply'), d.i32(2)), T_I32, h.ld32A(M.moveStack, d.sub(d.get('ply'), d.i32(2))), d.i32(0))),
            d.set('cont2Base', contBaseExpr(d.get('prev2Move')))
          ]),
          d.if_(d.eq(d.get('m'), d.get('k1')), [
            h.st32A(M.scoreBuf, d.get('slot'), d.i32(40000000))
          ], [
            d.if_(d.eq(d.get('m'), d.get('k2')), [
              h.st32A(M.scoreBuf, d.get('slot'), d.i32(35000000))
            ], [
              d.if_(d.eq(d.get('m'), d.get('cm')), [
                h.st32A(M.scoreBuf, d.get('slot'), d.i32(30000000))
              ], [
                d.set('from', d.and(d.get('m'), d.i32(63))),
                d.set('to', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
                d.set('hv', h.ld32A(M.historyTable, d.add(d.get('sideIdx'), d.add(d.shl(d.get('from'), d.i32(6)), d.get('to'))))),
                d.if_(d.ge(d.get('contBase'), d.i32(0)), [
                  d.set('hv', d.add(d.get('hv'), h.ld16sA(M.contHist, contIdxExpr('contBase', d.get('m'), d.get('to')))))
                ]),
                d.if_(d.ge(d.get('cont2Base'), d.i32(0)), [
                  d.set('hv', d.add(d.get('hv'), h.ld16sA(M.cont2Hist, contIdxExpr('cont2Base', d.get('m'), d.get('to')))))
                ]),
                d.if_(d.ne(d.and(d.shru(d.get('m'), d.i32(21)), d.i32(12)), d.i32(0)), [
                  d.set('hv', d.add(d.get('hv'), d.i32(6000)))
                ]),
                h.st32A(M.scoreBuf, d.get('slot'), d.get('hv'))
              ])
            ])
          ])
        ])
      ])
    )
  ));

  // 7. scoreQuietMoves(ply, count, contBase, cont2Base) -> posEnd | (anyNeg << 16)
  b.addFunc('scoreQuietMoves', [['ply', T_I32], ['count', T_I32], ['contBase', T_I32], ['cont2Base', T_I32], ...(policy ? [['depth',T_I32]] : [])], T_I32, [
    ['base', T_I32], ['sideIdx', T_I32], ['i', T_I32], ['j', T_I32], ['m', T_I32],
    ['from', T_I32], ['to', T_I32], ['hv', T_I32], ...(policy ? [['usePrior',T_I32],['control',T_I64],['hostile',T_I64],['cover',T_I64]] : []), ['posEnd', T_I32], ['anyNeg', T_I32]
  ], () => d.seq(
    d.set('base', d.shl(d.get('ply'), d.i32(8))),
    d.set('sideIdx', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.i32(0), d.i32(4096))),
    ...(policy ? policy.init() : []),
    d.set('posEnd', d.i32(0)),
    d.set('anyNeg', d.i32(0)),
    d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('count')), d.add(d.get('i'), d.i32(1)),
      d.set('m', h.ld32A(M.moveBuf, d.add(d.get('base'), d.get('i')))),
      d.set('from', d.and(d.get('m'), d.i32(63))),
      d.set('to', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
      d.set('hv', h.ld32A(M.historyTable, d.add(d.get('sideIdx'), d.add(d.shl(d.get('from'), d.i32(6)), d.get('to'))))),
      d.if_(d.ge(d.get('contBase'), d.i32(0)), [
        d.set('hv', d.add(d.get('hv'), h.ld16sA(M.contHist, contIdxExpr('contBase', d.get('m'), d.get('to')))))
      ]),
      d.if_(d.ge(d.get('cont2Base'), d.i32(0)), [
        d.set('hv', d.add(d.get('hv'), h.ld16sA(M.cont2Hist, contIdxExpr('cont2Base', d.get('m'), d.get('to')))))
      ]),
      d.if_(d.ne(d.and(d.shru(d.get('m'), d.i32(21)), d.i32(12)), d.i32(0)), [
        d.set('hv', d.add(d.get('hv'), d.i32(6000)))
      ]),
      ...(policy ? policy.apply() : []),
      d.if_(d.gt(d.get('hv'), d.i32(0)), [
        d.if_(d.lt(d.get('posEnd'), d.get('i')), [
          h.st32A(M.moveBuf, d.add(d.get('base'), d.get('i')), h.ld32A(M.moveBuf, d.add(d.get('base'), d.get('posEnd')))),
          h.st32A(M.scoreBuf, d.add(d.get('base'), d.get('i')), h.ld32A(M.scoreBuf, d.add(d.get('base'), d.get('posEnd'))))
        ]),
        d.set('j', d.sub(d.get('posEnd'), d.i32(1))),
        d.while_(andThen(d.ge(d.get('j'), d.i32(1)), d.lt(h.ld32A(M.scoreBuf, d.add(d.get('base'), d.sub(d.get('j'), d.i32(1)))), d.get('hv'))),
          d.st64(h.addr4(M.moveBuf, d.add(d.get('base'), d.get('j'))), d.ld64(h.addr4(M.moveBuf, d.add(d.get('base'), d.sub(d.get('j'), d.i32(1)))))),
          d.st64(h.addr4(M.scoreBuf, d.add(d.get('base'), d.get('j'))), d.ld64(h.addr4(M.scoreBuf, d.add(d.get('base'), d.sub(d.get('j'), d.i32(1)))))),
          d.set('j', d.sub(d.get('j'), d.i32(2)))
        ),
        d.while_(d.ifVal(d.ge(d.get('j'), d.i32(0)), T_I32, d.lt(h.ld32A(M.scoreBuf, d.add(d.get('base'), d.get('j'))), d.get('hv')), d.i32(0)),
          h.st32A(M.moveBuf, d.add(d.add(d.get('base'), d.get('j')), d.i32(1)), h.ld32A(M.moveBuf, d.add(d.get('base'), d.get('j')))),
          h.st32A(M.scoreBuf, d.add(d.add(d.get('base'), d.get('j')), d.i32(1)), h.ld32A(M.scoreBuf, d.add(d.get('base'), d.get('j')))),
          d.set('j', d.sub(d.get('j'), d.i32(1)))
        ),
        h.st32A(M.moveBuf, d.add(d.add(d.get('base'), d.get('j')), d.i32(1)), d.get('m')),
        h.st32A(M.scoreBuf, d.add(d.add(d.get('base'), d.get('j')), d.i32(1)), d.get('hv')),
        d.set('posEnd', d.add(d.get('posEnd'), d.i32(1)))
      ], [
        h.st32A(M.scoreBuf, d.add(d.get('base'), d.get('i')), d.get('hv')),
        d.if_(d.lt(d.get('hv'), d.i32(0)), [d.set('anyNeg', d.i32(1))])
      ])
    ),
    d.or(d.get('posEnd'), d.shl(d.get('anyNeg'), d.i32(16)))
  ));

  // 8. pickNextMove(ply, start, count) -> i32
  b.addFunc('pickNextMove', [['ply', T_I32], ['start', T_I32], ['count', T_I32]], T_I32, [
    ['base', T_I32], ['startPtr', T_I32], ['endPtr', T_I32], ['bestPtr', T_I32], ['p', T_I32],
    ['bestSc', T_I32], ['startSc', T_I32], ['sc', T_I32], ['tm', T_I32], ['bm', T_I32], ['betterScalar', T_I32],
    ...(vectorPicker ? [['bestIdx', T_I32], ['i', T_I32], ['better', T_I32], ['maxScores', T_V128]] : [])
  ], () => d.seq(
    d.set('base', d.shl(d.get('ply'), d.i32(8))),
    d.set('startPtr', h.addr4(M.moveBuf, d.add(d.get('base'), d.get('start')))),
    d.set('endPtr', h.addr4(M.moveBuf, d.add(d.get('base'), d.get('count')))),
    d.set('bestPtr', d.get('startPtr')),
    d.set('startSc', d.ld32(d.get('startPtr'), 0x10000)),
    d.set('bestSc', d.get('startSc')),
    vectorPicker
      ? d.if_(d.ge(d.sub(d.get('count'), d.get('start')), d.i32(16)), [pickHighestScoreVector()], [pickHighestScoreScalar()])
      : pickHighestScoreScalar(),
    d.set('tm', d.ld32(d.get('startPtr'), 0)),
    d.if_(d.ne(d.get('bestPtr'), d.get('startPtr')), [
      d.set('bm', d.ld32(d.get('bestPtr'), 0)),
      d.st32(d.get('startPtr'), d.get('bm'), 0),
      d.st32(d.get('bestPtr'), d.get('tm'), 0),
      d.st32(d.get('bestPtr'), d.get('startSc'), 0x10000),
      d.st32(d.get('startPtr'), d.get('bestSc'), 0x10000),
      d.ret(d.get('bm'))
    ]),
    d.get('tm')
  ));

  // 9. storeTT(ttBucket, depth, score, move, ply, flag, staticEvalVal)
  // flag encodes bound (bits 0..1: 1=EXACT, 2=LOWER, 3=UPPER) and ttPv bit (bit 2 = 4).
  b.addFunc('storeTT', [
    ['ttBucket', T_I32], ['depth', T_I32], ['score', T_I32], ['move', T_I32],
    ['ply', T_I32], ['flag', T_I32], ['staticEvalVal', T_I32]
  ], T_VOID, [
    ['p0', T_I32], ['p1', T_I32], ['tag', T_I32],
    ['fl0', T_I32], ['fl1', T_I32], ['word0', T_I32], ['word1', T_I32], ['word', T_I32], ['q0', T_I32], ['q1', T_I32],
    ['ptr', T_I32], ['storeVal', T_I32],
    ['oldAge', T_I32], ['oldDepth', T_I32], ['oldFlag', T_I32], ['moveToStore', T_I32],
    ['inBound', T_I32], ['inPv', T_I32], ['oldBound', T_I32], ['oldPv', T_I32], ['outFlag', T_I32]
  ], () => d.seq(
    d.set('p0', h.ttBucketPtr(d.get('ttBucket'))),
    d.set('p1', d.addNoWrap(d.get('p0'), d.i32(16))),
    d.set('tag', d.wrap(d.i64_shru(d.gget('hash'), d.i64(32n)))),
    d.set('word0', d.ld32(d.get('p0'), 12)),
    d.set('word1', d.ld32(d.get('p1'), 12)),
    d.set('fl0', d.and(d.shru(d.get('word0'), d.i32(8)), d.i32(255))),
    d.set('fl1', d.and(d.shru(d.get('word1'), d.i32(8)), d.i32(255))),
    d.set('moveToStore', d.get('move')),
    d.set('inBound', d.and(d.get('flag'), d.i32(3))),
    d.set('inPv', d.and(d.get('flag'), d.i32(4))),
    d.set('outFlag', d.get('flag')),

    d.if_(andThen(d.ne(d.get('fl0'), d.i32(0)), d.eq(d.ld32(d.get('p0'), 0), d.get('tag'))), [
      d.set('ptr', d.get('p0'))
    ], [
      d.if_(andThen(d.ne(d.get('fl1'), d.i32(0)), d.eq(d.ld32(d.get('p1'), 0), d.get('tag'))), [
        d.set('ptr', d.get('p1'))
      ], [
        d.if_(d.eqz(d.get('fl0')), [
          d.set('ptr', d.get('p0'))
        ], [
          d.if_(d.eqz(d.get('fl1')), [
            d.set('ptr', d.get('p1'))
          ], [
            d.set('q0', ttQuality('word0', 'fl0')),
            d.set('q1', ttQuality('word1', 'fl1')),
            d.if_(d.le(d.get('q0'), d.get('q1')), [
              d.set('ptr', d.get('p0'))
            ], [
              d.set('ptr', d.get('p1'))
            ])
          ])
        ])
      ])
    ]),

    d.set('word', d.select(d.get('word0'), d.get('word1'), d.eq(d.get('ptr'), d.get('p0')))),
    d.set('oldFlag', d.and(d.shru(d.get('word'), d.i32(8)), d.i32(255))),
    d.if_(andThen(d.ne(d.get('oldFlag'), d.i32(0)), d.eq(d.ld32(d.get('ptr'), 0), d.get('tag'))), [
      d.set('oldAge', d.shru(d.get('word'), d.i32(16))),
      d.set('oldDepth', d.shr(d.shl(d.get('word'), d.i32(24)), d.i32(24))),
      d.set('oldBound', d.and(d.get('oldFlag'), d.i32(3))),
      d.set('oldPv', d.ifVal(d.eq(d.get('oldAge'), d.gget('searchAge')), T_I32, d.and(d.get('oldFlag'), d.i32(4)), d.i32(0))),
      d.set('outFlag', d.or(d.get('inBound'), d.or(d.get('inPv'), d.get('oldPv')))),
      d.if_(d.eq(d.get('staticEvalVal'), d.i32(32767)), [
        d.set('staticEvalVal', d.ld16s(d.get('ptr'), 10))
      ]),
      d.if_(d.and(
        d.and(d.eq(d.get('oldAge'), d.gget('searchAge')), d.eqz(d.and(d.ne(d.get('inPv'), d.i32(0)), d.eqz(d.get('oldPv'))))),
        d.or(
          d.and(d.eq(d.get('oldBound'), d.i32(1)), d.and(d.ne(d.get('inBound'), d.i32(1)), d.ge(d.get('oldDepth'), d.get('depth')))),
          d.and(d.gt(d.get('oldDepth'), d.add(d.get('depth'), d.i32(1))), d.ne(d.get('inBound'), d.i32(1)))
        )), [d.ret()]),
      d.if_(d.eqz(d.get('moveToStore')), [
        d.set('moveToStore', d.ld32(d.get('ptr'), 4))
      ])
    ]),

    d.set('storeVal', d.get('score')),
    d.if_(d.gt(d.get('storeVal'), d.i32(MATE_BOUND)), [
      d.set('storeVal', d.add(d.get('storeVal'), d.get('ply')))
    ], [
      d.if_(d.lt(d.get('storeVal'), d.i32(-MATE_BOUND)), [
        d.set('storeVal', d.sub(d.get('storeVal'), d.get('ply')))
      ])
    ]),
    d.st32(d.get('ptr'), d.get('tag'), 0),
    d.st32(d.get('ptr'), d.get('moveToStore'), 4),
    d.st32(d.get('ptr'), d.or(d.and(d.get('storeVal'), d.i32(65535)),
      d.shl(d.and(d.get('staticEvalVal'), d.i32(65535)), d.i32(16))), 8),
    d.st32(d.get('ptr'), d.or(d.and(d.get('depth'), d.i32(255)),
      d.or(d.shl(d.and(d.get('outFlag'), d.i32(255)), d.i32(8)), d.shl(d.gget('searchAge'), d.i32(16)))), 12)
  ));

  // 10. updateQuietCutoffStats(...)
  b.addFunc('updateQuietCutoffStats', [
    ['m', T_I32], ['ply', T_I32], ['depth', T_I32], ['prevMove', T_I32],
    ['sIdxCur', T_I32], ['contBase', T_I32], ['cont2Base', T_I32], ['quietBase', T_I32], ['quietCount', T_I32]
  ], T_VOID, [
    ['k1', T_I32], ['toSq', T_I32], ['sqIdx', T_I32], ['bonus', T_I32],
    ['oldV', T_I32], ['qi', T_I32], ['qm', T_I32], ['qTo', T_I32]
  ], () => d.seq(
    d.set('k1', h.ld32A(M.killer1, d.get('ply'))),
    d.if_(d.ne(d.get('k1'), d.get('m')), [
      h.st32A(M.killer2, d.get('ply'), d.get('k1')),
      h.st32A(M.killer1, d.get('ply'), d.get('m'))
    ]),
    d.set('toSq', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
    d.set('sqIdx', d.or(d.shl(d.and(d.get('m'), d.i32(63)), d.i32(6)), d.get('toSq'))),
    d.set('bonus', forge ? d.min32(d.i32(1350),d.mul(d.i32(28),d.mul(d.get('depth'),d.get('depth')))) : d.min32(d.i32(400), d.shl(d.mul(d.get('depth'), d.get('depth')), d.i32(2)))),
    d.set('oldV', h.ld32A(M.historyTable, d.add(d.get('sIdxCur'), d.get('sqIdx')))),
    h.st32A(M.historyTable, d.add(d.get('sIdxCur'), d.get('sqIdx')),
      d.sub(d.add(d.get('oldV'), d.get('bonus')), d.shr(d.mul(d.get('oldV'), d.get('bonus')), d.i32(14)))),
    d.if_(d.ge(d.get('contBase'), d.i32(0)), [
      d.set('oldV', h.ld16sA(M.contHist, contIdxExpr('contBase', d.get('m'), d.get('toSq')))),
      h.st16A(M.contHist, contIdxExpr('contBase', d.get('m'), d.get('toSq')),
        d.sub(d.add(d.get('oldV'), d.get('bonus')), d.shr(d.mul(d.get('oldV'), d.get('bonus')), d.i32(14))))
    ]),
    d.if_(d.ge(d.get('cont2Base'), d.i32(0)), [
      d.set('oldV', h.ld16sA(M.cont2Hist, contIdxExpr('cont2Base', d.get('m'), d.get('toSq')))),
      h.st16A(M.cont2Hist, contIdxExpr('cont2Base', d.get('m'), d.get('toSq')),
        d.sub(d.add(d.get('oldV'), d.get('bonus')), d.shr(d.mul(d.get('oldV'), d.get('bonus')), d.i32(14))))
    ]),
    d.for_('qi', d.i32(0), d.lt(d.get('qi'), d.get('quietCount')), d.add(d.get('qi'), d.i32(1)),
      d.set('qm', h.ld32A(M.quietTriedBuf, d.add(d.get('quietBase'), d.get('qi')))),
      d.set('qTo', d.and(d.shru(d.get('qm'), d.i32(6)), d.i32(63))),
      d.set('sqIdx', d.or(d.shl(d.and(d.get('qm'), d.i32(63)), d.i32(6)), d.get('qTo'))),
      d.set('oldV', h.ld32A(M.historyTable, d.add(d.get('sIdxCur'), d.get('sqIdx')))),
      h.st32A(M.historyTable, d.add(d.get('sIdxCur'), d.get('sqIdx')),
        d.sub(d.sub(d.get('oldV'), d.get('bonus')), d.shr(d.mul(d.get('oldV'), d.get('bonus')), d.i32(14)))),
      d.if_(d.ge(d.get('contBase'), d.i32(0)), [
        d.set('oldV', h.ld16sA(M.contHist, contIdxExpr('contBase', d.get('qm'), d.get('qTo')))),
        h.st16A(M.contHist, contIdxExpr('contBase', d.get('qm'), d.get('qTo')),
          d.sub(d.sub(d.get('oldV'), d.get('bonus')), d.shr(d.mul(d.get('oldV'), d.get('bonus')), d.i32(14))))
      ]),
      d.if_(d.ge(d.get('cont2Base'), d.i32(0)), [
        d.set('oldV', h.ld16sA(M.cont2Hist, contIdxExpr('cont2Base', d.get('qm'), d.get('qTo')))),
        h.st16A(M.cont2Hist, contIdxExpr('cont2Base', d.get('qm'), d.get('qTo')),
          d.sub(d.sub(d.get('oldV'), d.get('bonus')), d.shr(d.mul(d.get('oldV'), d.get('bonus')), d.i32(14))))
      ])
    ),
    d.if_(d.ne(d.get('prevMove'), d.i32(0)), [
      h.st32A(M.counterMoves, d.or(d.shl(d.and(d.get('prevMove'), d.i32(63)), d.i32(6)), d.and(d.shru(d.get('prevMove'), d.i32(6)), d.i32(63))), d.get('m'))
    ])
  ));

  // 10b. updateCapCutoffStats(m, depth, quietBase, capTriedCount)
  b.addFunc('updateCapCutoffStats', [
    ['m', T_I32], ['depth', T_I32], ['quietBase', T_I32], ['capTriedCount', T_I32]
  ], T_VOID, [
    ['us', T_I32], ['cap', T_I32], ['piece', T_I32], ['to', T_I32], ['idx', T_I32],
    ['bonus', T_I32], ['oldV', T_I32], ['ci', T_I32], ['cm', T_I32]
  ], () => d.seq(
    d.set('us', d.gget('side')),
    d.set('bonus', forge ? d.min32(d.i32(1350),d.mul(d.i32(28),d.mul(d.get('depth'),d.get('depth')))) : d.min32(d.i32(400), d.shl(d.mul(d.get('depth'), d.get('depth')), d.i32(2)))),
    d.set('cap', d.and(d.shru(d.get('m'), d.i32(15)), d.i32(7))),
    d.if_(d.and(d.gt(d.get('cap'), d.i32(0)), d.le(d.get('cap'), d.i32(5))), [
      d.set('piece', d.and(d.shru(d.get('m'), d.i32(12)), d.i32(7))),
      d.set('to', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
      d.set('idx', capHistIdxExpr(d.get('us'), d.get('piece'), d.get('to'), d.get('cap'))),
      d.set('oldV', h.ld16sA(M.captureHist, d.get('idx'))),
      h.st16A(M.captureHist, d.get('idx'),
        d.sub(d.add(d.get('oldV'), d.get('bonus')), d.shr(d.mul(d.get('oldV'), d.get('bonus')), d.i32(14))))
    ]),
    d.for_('ci', d.i32(0), d.lt(d.get('ci'), d.get('capTriedCount')), d.add(d.get('ci'), d.i32(1)),
      d.set('cm', h.ld32A(M.quietTriedBuf, d.add(d.get('quietBase'), d.get('ci')))),
      d.set('cap', d.and(d.shru(d.get('cm'), d.i32(15)), d.i32(7))),
      d.if_(d.and(d.gt(d.get('cap'), d.i32(0)), d.le(d.get('cap'), d.i32(5))), [
        d.set('piece', d.and(d.shru(d.get('cm'), d.i32(12)), d.i32(7))),
        d.set('to', d.and(d.shru(d.get('cm'), d.i32(6)), d.i32(63))),
        d.set('idx', capHistIdxExpr(d.get('us'), d.get('piece'), d.get('to'), d.get('cap'))),
        d.set('oldV', h.ld16sA(M.captureHist, d.get('idx'))),
        h.st16A(M.captureHist, d.get('idx'),
          d.sub(d.sub(d.get('oldV'), d.get('bonus')), d.shr(d.mul(d.get('oldV'), d.get('bonus')), d.i32(14))))
      ])
    )
  ));

  // 12. quietGivesCheckBeforeMake(m) -> i32
  b.addFunc('quietGivesCheckBeforeMake', [['m', T_I32]], T_I32, [
    ['oppKing', T_I32], ['from', T_I32], ['to', T_I32], ['piece', T_I32],
    ['df', T_I32], ['tIdx', T_I32], ['fIdx', T_I32], ['lt', T_I32],
    ['allOcc', T_I64], ['myNp', T_I64]
  ], () => d.seq(
    d.set('oppKing', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.gget('bk'), d.gget('wk'))),
    d.set('from', d.and(d.get('m'), d.i32(63))),
    d.set('to', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
    d.set('piece', d.and(d.shru(d.get('m'), d.i32(12)), d.i32(7))),
    d.set('allOcc', d.i64_or(d.gget('wOcc'), d.gget('bOcc'))),

    d.if_(d.eq(d.get('piece'), d.i32(1)), [
      d.set('df', d.sub(d.and(d.get('to'), d.i32(7)), d.and(d.get('oppKing'), d.i32(7)))),
      d.if_(d.and(d.eq(d.sub(d.shr(d.get('to'), d.i32(3)), d.shr(d.get('oppKing'), d.i32(3))), d.neg(d.gget('side'))),
        d.or(d.eq(d.get('df'), d.i32(1)), d.eq(d.get('df'), d.i32(-1)))), [d.ret(d.i32(1))])
    ], [
      d.if_(d.eq(d.get('piece'), d.i32(2)), [
        d.if_(d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.KNIGHT_ATK, d.get('oppKing')), d.bit64(d.get('to'))))), [d.ret(d.i32(1))])
      ], [
        d.if_(d.lt(d.get('piece'), d.i32(6)), [
          d.set('tIdx', d.or(d.shl(d.get('to'), d.i32(6)), d.get('oppKing'))),
          d.set('lt', h.ld8sA(M.LINE_TYPE, d.get('tIdx'))),
          d.if_(d.and(
            d.or(d.and(d.eq(d.get('piece'), d.i32(5)), d.ne(d.get('lt'), d.i32(0))),
              d.or(d.and(d.eq(d.get('piece'), d.i32(3)), d.eq(d.get('lt'), d.i32(1))),
                d.and(d.eq(d.get('piece'), d.i32(4)), d.eq(d.get('lt'), d.i32(2))))),
            d.i64_eqz(d.i64_and(d.i64_and(d.get('allOcc'), d.not64(d.bit64(d.get('from')))), h.ld64A(M.BETWEEN_BB, d.get('tIdx'))))
          ), [d.ret(d.i32(1))])
        ])
      ])
    ]),

    d.set('fIdx', d.or(d.shl(d.get('from'), d.i32(6)), d.get('oppKing'))),
    d.set('lt', h.ld8sA(M.LINE_TYPE, d.get('fIdx'))),
    ...(forge ? [
      // Trace the real line after vacating the origin and occupying the
      // destination. Only a matching friendly slider can give discovery.
      d.if_(d.ne(d.get('lt'),d.i32(0)),[
        d.set('allOcc',d.i64_or(d.i64_and(d.get('allOcc'),d.not64(d.bit64(d.get('from')))),d.bit64(d.get('to')))),
        ...['Bishops','Rooks'].map((type,i)=>d.if_(d.eq(d.get('lt'),d.i32(i+1)),[
          d.set('myNp',d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I64,
            d.i64_or(d.gget('w'+type),d.gget('wQueens')),d.i64_or(d.gget('b'+type),d.gget('bQueens')))),
          d.ret(d.eqz(d.i64_eqz(d.i64_and(d.get('myNp'),
            d.call(i?'rookAttacks':'bishopAttacks',d.get('oppKing'),d.get('allOcc'))))))
        ]))
      ])
    ] : [
    d.if_(d.and(d.ne(d.get('lt'), d.i32(0)), d.i64_eqz(d.i64_and(d.get('allOcc'), h.ld64A(M.BETWEEN_BB, d.get('fIdx'))))), [
      d.set('myNp', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I64, d.gget('wNonPawn'), d.gget('bNonPawn'))),
      d.if_(d.eqz(d.i64_eqz(d.i64_and(
        d.ifVal(d.eq(d.get('lt'), d.i32(1)), T_I64, h.ld64A(M.DIAG_MASK, d.get('oppKing')), h.ld64A(M.ORTH_MASK, d.get('oppKing'))),
        d.get('myNp')
      ))), [
        d.if_(d.ne(h.ld8sA(M.LINE_TYPE, d.or(d.shl(d.get('to'), d.i32(6)), d.get('oppKing'))), d.get('lt')), [d.ret(d.i32(1))])
      ])
    ]),
    ]),
    d.i32(0)
  ), forge);

  // 13. qsearch(alpha, beta, ply, qDepth) -> i32
  b.addFunc('qsearch', [['alpha', T_I32], ['beta', T_I32], ['ply', T_I32], ['qDepth', T_I32]], T_I32, [
    ['myKing', T_I32], ['inCheck', T_I32], ['isPV', T_I32], ['isTtPv', T_I32], ['origAlpha', T_I32], ['qTTDepth', T_I32], ...(forcing ? [['quietChecks', T_I32]] : []),
    ['ttBucket', T_I32], ['ttPtr', T_I32], ['ttPtr2', T_I32], ['ttTag', T_I32],
    ['ttHit', T_I32], ['w2', T_I32], ['fl2', T_I32],
    ['ttWord2', T_I32], ['ttStaticEval', T_I32], ['ttBestQ', T_I32], ['ttVal', T_I32], ['flag', T_I32], ['bound', T_I32],
    ['rawStandPat', T_I32], ['standPat', T_I32], ['corr', T_I32], ['lazyStandPatOnly', T_I32], ['usedLazy', T_I32], ['ownPieces', T_I64], ['evalHit', T_I32],
    ['eIdx', T_I32], ['ePtr', T_I32], ['isNotMopup', T_I32], ['lazy', T_I32], ['lazyMargin', T_I32],
    ['count', T_I32], ['base', T_I32], ['mPtr', T_I32], ['mEnd', T_I32], ['wPtr', T_I32], ['filtered', T_I32], ['deltaBase', T_I32],
    ['i', T_I32], ['m', T_I32], ['promo', T_I32], ['sc', T_I32],
    ['legalCount', T_I32], ['bestQScore', T_I32], ['bestQMove', T_I32], ['score', T_I32]
  ], () => d.seq(
    d.gset('nodeCount', d.add(d.gget('nodeCount'), d.i32(1))),
    d.if_(d.and(d.eqz(d.and(d.gget('nodeCount'), d.i32(255))), d.ge(d.gget('nodeCount'), d.gget('hardNodeLimit'))), [
      d.gset('abortSearch', d.i32(1)),
      d.ret(d.get('alpha'))
    ]),
    d.if_(d.ge(d.get('ply'), d.i32(63)), [d.ret(d.call('evaluate'))]),
    // Use the same root-relative draw value on both sides of the horizon.
    d.if_(drawAtPly(), [
      d.ret(d.ifVal(d.eq(d.gget('side'), d.gget('rootSide')), T_I32,
        d.neg(d.gget('armx11Contempt')), d.gget('armx11Contempt')))
    ]),

    // Leave late fifty-move claims to the normal search.
    d.if_(d.eqz(d.gget('incPhase')), [
      d.if_(d.and(d.le(d.gget('halfmove'), d.i32(62)),
        d.eq(d.popcnt64(d.i64_or(d.gget('wPawns'), d.gget('bPawns'))), d.i32(1))), [
        d.ret(d.call('probeKPK'))
      ])
    ]),
    d.set('alpha', d.max32(d.get('alpha'), d.add(d.i32(-MATE_SCORE), d.get('ply')))),
    d.set('beta', d.min32(d.get('beta'), d.sub(d.i32(MATE_SCORE - 1), d.get('ply')))),
    d.if_(d.ge(d.get('alpha'), d.get('beta')), [d.ret(d.get('alpha'))]),
    d.set('isPV', d.gt(d.sub(d.get('beta'), d.get('alpha')), d.i32(1))),
    d.set('origAlpha', d.get('alpha')),
    d.set('qTTDepth', d.sub(d.get('qDepth'), d.i32(9))),

    emitTTProbe(),
    d.set('ttStaticEval', d.i32(32767)),
    d.set('ttBestQ', d.i32(0)),
    d.set('isTtPv', d.get('isPV')),
    d.if_(d.get('ttHit'), [
      d.set('ttStaticEval', d.ld16s(d.get('ttPtr'), 10)),
      d.set('ttBestQ', d.ld32(d.get('ttPtr'), 4)),
      d.set('bound', d.and(d.get('flag'), d.i32(3))),
      d.set('isTtPv', d.or(d.get('isPV'), d.and(d.shru(d.get('flag'), d.i32(2)), d.i32(1)))),
      d.if_(d.and(d.eqz(d.get('isPV')), d.ge(d.shr(d.shl(d.get('ttWord2'), d.i32(24)), d.i32(24)), d.get('qTTDepth'))), [
        d.set('ttVal', d.ld16s(d.get('ttPtr'), 8)),
        d.if_(d.gt(d.get('ttVal'), d.i32(MATE_BOUND)), [d.set('ttVal', d.sub(d.get('ttVal'), d.get('ply')))],
          [d.if_(d.lt(d.get('ttVal'), d.i32(-MATE_BOUND)), [d.set('ttVal', d.add(d.get('ttVal'), d.get('ply')))])]),
        d.if_(d.eq(d.get('bound'), d.i32(1)), [d.ret(d.get('ttVal'))]),
        d.if_(d.and(d.eq(d.get('bound'), d.i32(2)), d.ge(d.get('ttVal'), d.get('beta'))), [d.ret(d.get('ttVal'))]),
        d.if_(d.and(d.eq(d.get('bound'), d.i32(3)), d.le(d.get('ttVal'), d.get('alpha'))), [d.ret(d.get('ttVal'))])
      ])
    ]),

    d.set('myKing', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk'))),
    d.set('inCheck', checkAtPly()),

    d.set('rawStandPat', d.i32(32767)),
    d.set('standPat', d.i32(-INF)),
    d.set('lazyStandPatOnly', d.i32(0)),
    d.set('usedLazy', d.i32(0)),

    d.if_(d.eqz(d.get('inCheck')), [
      d.set('ownPieces', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I64, d.gget('wOcc'), d.gget('bOcc'))),
      d.if_(d.i64_eq(d.get('ownPieces'), d.bit64(d.get('myKing'))), [
        d.if_(d.call('isStalemateNoMoves', d.get('myKing')), [d.ret(d.i32(0))])
      ]),
      d.set('corr', corrOffsetExpr()),
      d.set('evalHit', d.i32(0)),
      d.if_(d.ne(d.get('ttStaticEval'), d.i32(32767)), [
        d.set('rawStandPat', d.get('ttStaticEval')),
        d.gset('ttEvalHits', d.add(d.gget('ttEvalHits'), d.i32(1))),
        d.set('evalHit', d.i32(1))
      ], [
        d.if_(d.gget('evalCacheEnabled'), [
          d.set('eIdx', h.evalCacheIdx()),
          d.set('ePtr', h.addr16(M.evalCache, d.get('eIdx'))),
          d.if_(andThen(d.eq(d.ld32(d.get('ePtr'), 12), d.gget('evalCacheEpochCount')), d.i64_eq(d.ld64(d.get('ePtr'), 0), d.gget('hash'))), [
            d.gset('evalCacheHits', d.add(d.gget('evalCacheHits'), d.i32(1))),
            d.set('rawStandPat', d.ld32(d.get('ePtr'), 8)),
            d.set('evalHit', d.i32(1))
          ])
        ])
      ]),
      d.if_(d.eqz(d.get('evalHit')), [
        d.set('isNotMopup', d.or(
          d.and(d.gt(d.gget('incWPhase'), d.i32(0)), d.gt(d.gget('incBPhase'), d.i32(0))),
          d.and(d.gt(h.getPCnt(d.i32(1)), d.i32(0)), d.gt(h.getPCnt(d.i32(8)), d.i32(0)))
        )),
        d.if_(d.and(d.get('isNotMopup'), d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND))), [
          d.set('lazy', d.call('computeLazyEval')),
          d.if_(d.ne(d.get('lazy'), d.i32(32767)), [
            d.set('lazy', d.add(d.get('lazy'), d.get('corr'))),
            d.set('lazyMargin', d.ifVal(d.le(d.gget('incPhase'), d.i32(6)), T_I32, d.i32(180), d.i32(250))),
            d.if_(d.ge(d.sub(d.get('lazy'), d.get('lazyMargin')), d.get('beta')), [
              d.ret(d.sub(d.get('lazy'), d.get('lazyMargin')))
            ]),
            d.if_(d.and(d.le(d.add(d.get('lazy'), d.get('lazyMargin')), d.get('alpha')), d.lt(d.abs32(d.get('alpha')), d.i32(MATE_BOUND))), [
              d.if_(d.le(d.get('qDepth'), d.i32(0)), [d.ret(d.add(d.get('lazy'), d.get('lazyMargin')))]),
              d.set('standPat', d.add(d.get('lazy'), d.get('lazyMargin'))),
              d.set('usedLazy', d.i32(1)),
              d.set('lazyStandPatOnly', d.i32(1))
            ])
          ])
        ]),
        d.if_(d.eqz(d.get('usedLazy')), [d.set('rawStandPat', d.call('evaluateMiss', d.get('ePtr')))])
      ]),
      d.if_(d.eqz(d.get('usedLazy')), [
        d.set('standPat', d.ifVal(d.lt(d.abs32(d.get('rawStandPat')), d.i32(25000)),
          T_I32, d.add(d.get('rawStandPat'), d.get('corr')), d.get('rawStandPat')))
      ]),
      d.if_(d.ge(d.get('standPat'), d.get('beta')), [
        d.if_(d.and(
          d.and(d.eqz(d.get('usedLazy')), d.eqz(d.get('isPV'))),
          d.and(d.lt(d.abs32(d.get('standPat')), d.i32(MATE_BOUND)),
            d.or(d.eqz(d.get('ttHit')), d.ne(d.ld16u(d.get('ttPtr'), 14), d.gget('searchAge'))))
        ), [
          d.call('storeTT', d.get('ttBucket'), d.get('qTTDepth'), d.get('standPat'), d.i32(0), d.get('ply'),
            d.or(d.i32(2), d.shl(d.get('isTtPv'), d.i32(2))), d.get('rawStandPat'))
        ]),
        d.ret(d.get('standPat'))
      ]),
      d.if_(d.gt(d.get('standPat'), d.get('alpha')), [d.set('alpha', d.get('standPat'))]),
      d.if_(d.le(d.get('qDepth'), d.i32(0)), [d.ret(d.get('standPat'))])
    ]),

    // Include quiet checking moves on the first quiescence ply only.
    // All evasions remain mandatory. Avoid generating quiets on distant fail-lows.
    ...(forcing ? [
      d.set('quietChecks', d.and(d.eq(d.get('qDepth'), d.i32(7)),
        d.and(d.eqz(d.get('inCheck')), d.and(d.eqz(d.get('usedLazy')),
          d.or(d.get('isPV'), d.ge(d.get('standPat'), d.sub(d.get('alpha'), d.i32(100)))))))),
      d.set('count', d.call('generatePseudoMoves', d.get('ply'),
        d.eqz(d.or(d.get('inCheck'), d.get('quietChecks')))))
    ] : [
    d.set('count', d.call('generatePseudoMoves', d.get('ply'), d.eqz(d.get('inCheck')))),
    ]),
    ...filterEvasionList('count', 'inCheck', d.get('ply')),
    d.set('base', h.addr4(M.moveBuf, d.shl(d.get('ply'), d.i32(8)))),
    d.set('filtered', d.get('count')),
    d.if_(d.and(d.eqz(d.get('inCheck')), d.gt(d.get('count'), d.i32(0))), [
      d.set('wPtr', d.get('base')),
      d.set('mEnd', d.add(d.get('base'), d.shl(d.get('count'), d.i32(2)))),
      d.set('deltaBase', d.add(d.get('standPat'),
        d.ifVal(d.gt(d.gget('incPhase'), d.i32(4)), T_I32, d.ifVal(d.le(d.get('qDepth'), d.i32(4)), T_I32, d.i32(95), d.i32(115)), d.i32(150)))),
      d.for_('mPtr', d.get('base'), d.ltu(d.get('mPtr'), d.get('mEnd')), d.add(d.get('mPtr'), d.i32(4)),
        d.set('m', d.ld32(d.get('mPtr'), 0)),
        d.set('promo', d.and(d.shru(d.get('m'), d.i32(18)), d.i32(7))),
        d.if_(forcing ? d.ifVal(d.and(d.get('quietChecks'), d.eqz(d.and(d.shru(d.get('m'), d.i32(15)), d.i32(63)))),
          T_I32, d.call('quietGivesCheckBeforeMake', d.get('m')), d.or(d.ne(d.get('promo'), d.i32(0)),
          d.ge(d.add(d.get('deltaBase'), h.ld32A(M.MG_VAL, d.and(d.shru(d.get('m'), d.i32(15)), d.i32(7)))), d.get('alpha')))) : d.or(d.ne(d.get('promo'), d.i32(0)),
          d.ge(d.add(d.get('deltaBase'), h.ld32A(M.MG_VAL, d.and(d.shru(d.get('m'), d.i32(15)), d.i32(7)))), d.get('alpha'))), [
          d.st32(d.get('wPtr'), d.get('m'), 0),
          d.set('wPtr', d.add(d.get('wPtr'), d.i32(4)))
        ])
      ),
      d.set('filtered', d.shru(d.sub(d.get('wPtr'), d.get('base')), d.i32(2))),
      d.if_(d.eqz(d.get('filtered')), [d.ret(d.get('alpha'))])
    ]),
    d.if_(d.and(d.get('lazyStandPatOnly'), d.eqz(d.get('filtered'))), [d.ret(d.get('alpha'))]),

    d.if_(d.gt(d.get('filtered'), d.i32(0)), [
      d.call('scoreMoves', d.get('ply'), d.get('filtered'), d.get('ttBestQ'), d.i32(0), d.i32(1))
    ]),
    d.set('legalCount', d.i32(0)),
    d.set('bestQScore', d.ifVal(d.eqz(d.get('inCheck')), T_I32, d.get('standPat'), d.i32(-INF))),
    d.set('bestQMove', d.i32(0)),
    h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),

    d.blockL('qCapturesDone', [
      d.set('mPtr', d.get('base')),
      d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('filtered')), d.add(d.get('i'), d.i32(1)),
        d.set('m', d.ifVal(d.lt(d.add(d.get('i'), d.i32(1)), d.get('filtered')), T_I32,
          d.call('pickNextMove', d.get('ply'), d.get('i'), d.get('filtered')),
          d.ld32(d.get('mPtr'), 0))),
        d.set('sc', d.ld32(d.get('mPtr'), 0x10000)),
        d.set('mPtr', d.add(d.get('mPtr'), d.i32(4))),
        ((body)=>forge ? d.blockL('qNextCapture',body) : d.seq(...body))([
        ...(forge ? [
          d.if_(d.and(d.eqz(d.get('inCheck')),d.lt(d.get('sc'),d.i32(0))),[
            d.brIfL('qCapturesDone',d.lt(d.get('qDepth'),d.i32(6))),
            d.brIfL('qNextCapture',d.eqz(d.call('quietGivesCheckBeforeMake',d.get('m'))))
          ])
        ] : [d.brIfL('qCapturesDone', d.and(d.eqz(d.get('inCheck')), d.lt(d.get('sc'), d.i32(0))))]),
        d.if_(d.call('makeMove', d.get('m'), d.get('ply'), d.get('inCheck')), [
          d.set('legalCount', d.add(d.get('legalCount'), d.i32(1))),
          d.set('score', d.neg(d.call('qsearch', d.neg(d.get('beta')), d.neg(d.get('alpha')), d.add(d.get('ply'), d.i32(1)), d.sub(d.get('qDepth'), d.i32(1))))),
          d.call('unmakeMove', d.get('m'), d.get('ply')),
          d.if_(d.gget('abortSearch'), [d.ret(d.get('alpha'))]),
          d.if_(d.ge(d.get('score'), d.get('beta')), [
            d.if_(d.and(d.and(d.eqz(d.get('usedLazy')), d.eqz(d.get('isPV'))), d.lt(d.abs32(d.get('score')), d.i32(MATE_BOUND))), [
              d.call('storeTT', d.get('ttBucket'), d.get('qTTDepth'), d.get('score'), d.get('m'), d.get('ply'),
                d.or(d.i32(2), d.shl(d.get('isTtPv'), d.i32(2))),
                d.ifVal(d.eqz(d.get('inCheck')), T_I32, d.get('rawStandPat'), d.i32(32767)))
            ]),
            d.ret(d.get('score'))
          ]),
          d.if_(d.gt(d.get('score'), d.get('bestQScore')), [
            d.set('bestQScore', d.get('score')),
            d.set('bestQMove', d.get('m')),
            d.if_(d.gt(d.get('score'), d.get('alpha')), [d.set('alpha', d.get('score'))])
          ])
        ])
        ])
      )
    ]),

    d.if_(d.and(d.ne(d.get('inCheck'), d.i32(0)), d.eqz(d.get('legalCount'))), [d.ret(d.add(d.i32(-MATE_SCORE), d.get('ply')))]),
    d.if_(d.and(
      d.and(d.and(d.eqz(d.get('usedLazy')), d.eqz(d.get('isPV'))), d.le(d.get('bestQScore'), d.get('origAlpha'))),
      d.and(d.lt(d.abs32(d.get('bestQScore')), d.i32(MATE_BOUND)),
        d.or(d.eqz(d.get('ttHit')), d.or(d.ne(d.ld16u(d.get('ttPtr'), 14), d.gget('searchAge')), d.le(d.shr(d.shl(d.get('ttWord2'), d.i32(24)), d.i32(24)), d.get('qTTDepth')))))
    ), [
      d.call('storeTT', d.get('ttBucket'), d.get('qTTDepth'), d.get('bestQScore'), d.get('bestQMove'), d.get('ply'),
        d.or(d.i32(3), d.shl(d.get('isTtPv'), d.i32(2))),
        d.ifVal(d.eqz(d.get('inCheck')), T_I32, d.get('rawStandPat'), d.i32(32767)))
    ]),
    d.get('bestQScore')
  ));

  // 14. runProbCut(depth, beta, ply, ttBest, prevMove, cutNode) -> i32
  b.addFunc('runProbCut', [
    ['depth', T_I32], ['beta', T_I32], ['ply', T_I32], ['ttBest', T_I32], ['prevMove', T_I32], ['cutNode', T_I32]
  ], T_I32, [
    ['probBeta', T_I32], ['pcCount', T_I32], ['pcBase', T_I32], ['pi', T_I32], ['pm', T_I32], ['pScore', T_I32]
  ], () => d.seq(
    d.set('probBeta', d.add(d.get('beta'), d.i32(150))),
    d.set('pcCount', d.call('generatePseudoMoves', d.get('ply'), d.i32(1))),
    d.call('scoreMoves', d.get('ply'), d.get('pcCount'), d.get('ttBest'), d.get('prevMove'), d.i32(1)),
    d.set('pcBase', d.shl(d.get('ply'), d.i32(8))),
    h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),
    d.set('pi', d.i32(0)),
    d.blockL('pcDone', [
      d.loopL('pcLp', [
        d.brIfL('pcDone', d.ge(d.get('pi'), d.get('pcCount'))),
        d.set('pm', d.ifVal(d.lt(d.add(d.get('pi'), d.i32(1)), d.get('pcCount')), T_I32,
          d.call('pickNextMove', d.get('ply'), d.get('pi'), d.get('pcCount')),
          h.ld32A(M.moveBuf, d.add(d.get('pcBase'), d.get('pi'))))),
        d.brIfL('pcDone', d.lt(h.ld32A(M.scoreBuf, d.add(d.get('pcBase'), d.get('pi'))), d.i32(48000000))),
        d.if_(d.call('makeMove', d.get('pm'), d.get('ply'), d.i32(0)), [
          h.st32A(M.moveStack, d.get('ply'), d.get('pm')),
          d.set('pScore', d.neg(d.call('qsearch', d.neg(d.get('probBeta')), d.sub(d.i32(1), d.get('probBeta')), d.add(d.get('ply'), d.i32(1)), d.i32(5)))),
          d.if_(d.and(d.ge(d.get('pScore'), d.get('probBeta')), d.eqz(d.gget('abortSearch'))), [
            d.set('pScore', d.neg(d.call('alphaBeta', d.sub(d.get('depth'), d.i32(4)), d.neg(d.get('probBeta')), d.sub(d.i32(1), d.get('probBeta')),
              d.add(d.get('ply'), d.i32(1)), d.i32(0), d.get('pm'), d.xor(d.get('cutNode'), d.i32(1)), d.i32(0))))
          ]),
          d.call('unmakeMove', d.get('pm'), d.get('ply')),
          d.if_(d.gget('abortSearch'), [d.ret(d.i32(-INF))]),
          d.if_(d.ge(d.get('pScore'), d.get('probBeta')), [d.ret(d.get('probBeta'))])
        ]),
        d.set('pi', d.add(d.get('pi'), d.i32(1))),
        d.brL('pcLp')
      ])
    ]),
    d.i32(-INF)
  ));
}

module.exports = {
  MATE_SCORE,
  MATE_BOUND,
  INF,
  contBaseExpr,
  contIdxExpr,
  andThen,
  clamp32,
  corrOffsetExpr,
  drawAtPly,
  emitTTProbe,
  checkAtPly,
  checkChild,
  filterEvasionList,
  addSearchHelperFuncs
};
