'use strict';

const d = require('./wasm_dsl.cjs');
const { T_I32, T_I64, T_V128, T_VOID } = d;
const { M, h } = require('./wasm_v64_layout.cjs');
const { zPieceIdx, capHistIdxExpr } = require('./wasm_v64_movegen.cjs');

const MATE_SCORE = 30000;
const MATE_BOUND = 29000;
const INF = 32000;

function contBaseExpr(prevMoveExpr) {
  const prevIdx = d.or(
    d.shl(d.sub(d.and(d.shru(prevMoveExpr, d.i32(12)), d.i32(7)), d.i32(1)), d.i32(6)),
    d.and(d.shru(prevMoveExpr, d.i32(6)), d.i32(63))
  );
  return d.ifVal(d.ne(prevMoveExpr,d.i32(0)), T_I32,
    d.add(d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I32,d.i32(0),d.i32(384*M.CONT_WIDTH)),
      M.CONT_WIDTH === 64 ? d.shl(prevIdx,d.i32(6)) : d.mul(prevIdx,d.i32(M.CONT_WIDTH))),
    d.i32(-1));
}
function contIdxExpr(moveExpr, toExpr) {
  return d.add(d.get('contBase'), M.CONT_WIDTH === 64 ? toExpr :
    d.add(d.shl(d.sub(d.and(d.shru(moveExpr,d.i32(12)),d.i32(7)),d.i32(1)),d.i32(6)),toExpr));
}

function andThen(condition, predicate) {
  return d.ifVal(condition, T_I32, predicate, d.i32(0));
}

function clamp32(expr, lo, hi) {
  return d.max32(d.i32(lo), d.min32(d.i32(hi), expr));
}

function corrOffsetExpr() {
  // Stored correction targets use 1/16 units. Test a less aggressive read
  // multiplier without changing the learning rule or cache representation.
  const shift = Number(process.env.STONEFISH_V64_CORR_SHIFT || 4);
  if (![4,5,6].includes(shift)) throw Error('Invalid correction history shift');
  return clamp32(d.shr(h.ld16sA(M.corrHist, h.corrIdx()), d.i32(shift)), -120, 120);
}

function drawAtPly() {
  // In exact mode two repetitions require eight reversible half-moves.
  // Avoid the wrapper and its redundant halfmove check in the hot path.
  const exactFast = process.env.STONEFISH_V64_FAST_DRAW === '1';
  const repeated = exactFast
    ? d.ifVal(d.gget('exactRepetition'),T_I32,
      d.ifVal(d.and(d.ge(d.gget('halfmove'),d.i32(8)),d.lt(d.gget('nullPly'),d.i32(0))),T_I32,
        d.call('isExactDraw',d.get('ply')),d.i32(0)),
      d.ifVal(d.ge(d.gget('halfmove'),d.i32(4)),T_I32,
        d.call('isRepetitionOrFiftyMove',d.get('ply')),d.i32(0)))
    : d.ifVal(d.ge(d.gget('halfmove'),d.i32(4)),T_I32,
        d.call('isRepetitionOrFiftyMove',d.get('ply')),d.i32(0));
  return d.ifVal(
    repeated,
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

function addSearchFuncs(b, vectorPicker = true, experiments = {}) {
  const filterChecks = process.env.STONEFISH_V64_EVASIONS === '1';
  const cacheChecks = process.env.STONEFISH_V64_CHECK_CACHE === '1';
  const checkAtPly = () => cacheChecks ? d.call('cachedCheckState',d.get('ply'))
    : d.call('isSquareAttacked',d.get('myKing'),d.neg(d.gget('side')));
  const checkChild = (ply) => cacheChecks ? d.call('cacheCheckAfterMake',d.get('m'),ply)
    : d.call('givesCheckAfterMake',d.get('m'));
  const filterEvasionList = (count, inCheck, ply) => filterChecks ? [d.if_(d.ne(d.get(inCheck),d.i32(0)),[d.set(count,d.call('filterEvasions',ply,d.get(count)))])] : [];
  const ttPolicy = process.env.STONEFISH_V64_TT_POLICY || 'legacy';
  if (!['legacy', 'depth-age'].includes(ttPolicy)) throw new Error('Unknown TT policy: ' + ttPolicy);
  // Score older entries by depth and age instead of automatically evicting
  // an old deep result in favor of a current shallow quiescence entry.
  const ttQuality = (word, flag) => d.add(
    ttPolicy === 'legacy'
      ? d.ifVal(d.eq(d.shru(d.get(word), d.i32(16)), d.gget('searchAge')), T_I32, d.i32(1000), d.i32(0))
      : d.neg(d.shl(d.and(d.sub(d.gget('searchAge'), d.shru(d.get(word), d.i32(16))), d.i32(65535)), d.i32(2))),
    d.add(d.shr(d.shl(d.get(word), d.i32(24)), d.i32(24)), d.ifVal(d.eq(d.get(flag), d.i32(1)), T_I32, d.i32(2), d.i32(0)))
  );
  const fastDraw = process.env.STONEFISH_V64_FAST_DRAW === '1';
  const correctionEnabled = experiments.correction !== false;
  const singularEnabled = experiments.singular !== false;
  // 0. isExactDraw(ply) -> i32
  b.addFunc('isExactDraw', [['ply', T_I32]], T_I32, [
    ['i', T_I32], ['minIdx', T_I32], ['idx', T_I32], ['count', T_I32], ['curHash', T_I64]
  ], () => d.seq(
    d.if_(d.ge(d.gget('nullPly'), d.i32(0)), [d.ret(d.i32(0))]),
    d.if_(d.ge(d.gget('halfmove'), d.i32(100)), [d.ret(d.i32(1))]),
    // Two repetitions need at least eight reversible half-moves.
    // This does not change the non-exact search-cycle policy.
    d.if_(d.lt(d.gget('halfmove'), d.i32(fastDraw ? 8 : 4)), [d.ret(d.i32(0))]),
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
  if (fastDraw) {
    // The exact same dead-material predicate, using the existing bitboards
    // rather than six piece-count reads and a per-bishop board scan.
    b.addFunc('isInsufficientMaterial', [], T_I32, [
      ['bishops', T_I64], ['knights', T_I64], ['minor', T_I64]
    ], () => d.seq(
      d.if_(d.i64_ne(d.i64_or(d.i64_or(d.gget('wPawns'),d.gget('bPawns')),
        d.i64_or(d.i64_or(d.gget('wRooks'),d.gget('bRooks')),
          d.i64_or(d.gget('wQueens'),d.gget('bQueens')))),d.i64(0n)),[d.ret(d.i32(0))]),
      d.set('bishops',d.i64_or(d.gget('wBishops'),d.gget('bBishops'))),
      d.set('knights',d.i64_or(d.gget('wKnights'),d.gget('bKnights'))),
      d.set('minor',d.i64_or(d.get('bishops'),d.get('knights'))),
      d.if_(d.i64_eqz(d.i64_and(d.get('minor'),d.i64_sub(d.get('minor'),d.i64(1n)))),[d.ret(d.i32(1))]),
      d.if_(d.i64_ne(d.get('knights'),d.i64(0n)),[d.ret(d.i32(0))]),
      d.or(d.i64_eqz(d.i64_and(d.get('bishops'),d.i64(BigInt.asIntN(64,0xAA55AA55AA55AA55n)))),
        d.i64_eqz(d.i64_and(d.get('bishops'),d.i64(BigInt.asIntN(64,0x55AA55AA55AA55AAn)))))
    ));
  } else {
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

  }
  b.addFunc('debugExactDraw', [['ply', T_I32]], T_I32, [], () => d.call('isExactDraw',d.get('ply')), true);
  b.addFunc('debugInsufficientMaterial', [], T_I32, [], () => d.call('isInsufficientMaterial'), true);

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

  // In small pawn endings a blocked pawn can coexist with a trapped
  // king. Before a stand-pat cutoff, prove there is a legal move rather
  // than scoring stalemate as a material win. This is live move generation.
  b.addFunc('sparsePawnStalemate', [['ply',T_I32],['myKing',T_I32]], T_I32, [
    ['count',T_I32],['i',T_I32],['base',T_I32],['m',T_I32]
  ], () => d.seq(
    d.if_(d.eqz(d.call('isStalemateNoMoves',d.get('myKing'))),[d.ret(d.i32(0))]),
    d.set('count',d.call('generatePseudoMoves',d.get('ply'),d.i32(0))),
    d.set('base',d.shl(d.get('ply'),d.i32(8))),
    d.for_('i',d.i32(0),d.lt(d.get('i'),d.get('count')),d.add(d.get('i'),d.i32(1)),
      d.set('m',h.ld32A(M.moveBuf,d.add(d.get('base'),d.get('i')))),
      d.if_(d.call('makeMove',d.get('m'),d.get('ply'),d.i32(0)),[
        d.call('unmakeMove',d.get('m'),d.get('ply')),
        d.ret(d.i32(0))
      ])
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
    // TT, killers and countermoves must be validated before makeMove.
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

  // 6. scoreMoves(ply, count, ttBest, prevMove, inQ) -> uses captureHist + 1-ply contHist
  b.addFunc('scoreMoves', [
    ['ply', T_I32], ['count', T_I32], ['ttBest', T_I32], ['prevMove', T_I32], ['inQ', T_I32]
  ], T_VOID, [
    ['base', T_I32], ['sideIdx', T_I32], ['k1', T_I32], ['k2', T_I32], ['cm', T_I32],
    ['contBase', T_I32],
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
            d.set('contBase', contBaseExpr(d.get('prevMove')))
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
                  d.set('hv', d.add(d.get('hv'), h.ld16sA(M.contHist, contIdxExpr(d.get('m'), d.get('to')))))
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

  // 7. scoreQuietMoves(ply, count, contBase) -> posEnd | (anyNeg << 16)
  b.addFunc('scoreQuietMoves', [['ply', T_I32], ['count', T_I32], ['contBase', T_I32]], T_I32, [
    ['base', T_I32], ['sideIdx', T_I32], ['i', T_I32], ['j', T_I32], ['m', T_I32],
    ['from', T_I32], ['to', T_I32], ['hv', T_I32], ['posEnd', T_I32], ['anyNeg', T_I32]
  ], () => d.seq(
    d.set('base', d.shl(d.get('ply'), d.i32(8))),
    d.set('sideIdx', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.i32(0), d.i32(4096))),
    d.set('posEnd', d.i32(0)),
    d.set('anyNeg', d.i32(0)),
    d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('count')), d.add(d.get('i'), d.i32(1)),
      d.set('m', h.ld32A(M.moveBuf, d.add(d.get('base'), d.get('i')))),
      d.set('from', d.and(d.get('m'), d.i32(63))),
      d.set('to', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
      d.set('hv', h.ld32A(M.historyTable, d.add(d.get('sideIdx'), d.add(d.shl(d.get('from'), d.i32(6)), d.get('to'))))),
      d.if_(d.ge(d.get('contBase'), d.i32(0)), [
        d.set('hv', d.add(d.get('hv'), h.ld16sA(M.contHist, contIdxExpr(d.get('m'), d.get('to')))))
      ]),
      d.if_(d.ne(d.and(d.shru(d.get('m'), d.i32(21)), d.i32(12)), d.i32(0)), [
        d.set('hv', d.add(d.get('hv'), d.i32(6000)))
      ]),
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
  // Inline 16-byte 2-Way bucketed replacement (32B aligned) with move preservation
  b.addFunc('storeTT', [
    ['ttBucket', T_I32], ['depth', T_I32], ['score', T_I32], ['move', T_I32],
    ['ply', T_I32], ['flag', T_I32], ['staticEvalVal', T_I32]
  ], T_VOID, [
    ['p0', T_I32], ['p1', T_I32], ['tag', T_I32],
    ['fl0', T_I32], ['fl1', T_I32], ['word0', T_I32], ['word1', T_I32], ['word', T_I32], ['q0', T_I32], ['q1', T_I32],
    ['ptr', T_I32], ['storeVal', T_I32],
    ['oldAge', T_I32], ['oldDepth', T_I32], ['oldFlag', T_I32], ['moveToStore', T_I32]
  ], () => d.seq(
    d.set('p0', h.ttBucketPtr(d.get('ttBucket'))),
    d.set('p1', d.addNoWrap(d.get('p0'), d.i32(16))),
    d.set('tag', d.wrap(d.i64_shru(d.gget('hash'), d.i64(32n)))),
    d.set('word0', d.ld32(d.get('p0'), 12)),
    d.set('word1', d.ld32(d.get('p1'), 12)),
    d.set('fl0', d.and(d.shru(d.get('word0'), d.i32(8)), d.i32(255))),
    d.set('fl1', d.and(d.shru(d.get('word1'), d.i32(8)), d.i32(255))),
    d.set('moveToStore', d.get('move')),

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
      // A PV bound without a static evaluation must not discard a previously
      // computed raw evaluation for this same position.
      d.if_(d.eq(d.get('staticEvalVal'), d.i32(32767)), [
        d.set('staticEvalVal', d.ld16s(d.get('ptr'), 10))
      ]),
      // An exact result is exact only for its own search horizon. A shallow
      // exact quiescence result must not evict a deeper exact live search
      // of the same position. Keep the existing age boundary so results
      // from earlier root histories can still be replaced.
      d.if_(d.and(d.eq(d.get('oldAge'), d.gget('searchAge')),
        d.or(
          d.and(d.eq(d.get('oldFlag'), d.i32(1)), d.or(
            d.gt(d.get('oldDepth'),d.get('depth')),
            d.and(d.ne(d.get('flag'),d.i32(1)),d.ge(d.get('oldDepth'),d.get('depth'))))),
          d.and(d.gt(d.get('oldDepth'), d.add(d.get('depth'), d.i32(1))), d.ne(d.get('flag'), d.i32(1)))
        )), [
          // Even if the search bound is retained, a missing raw static
          // evaluation can be filled independently.
          d.if_(d.and(d.eq(d.ld16s(d.get('ptr'),10),d.i32(32767)),
            d.ne(d.get('staticEvalVal'),d.i32(32767))),[
            d.st16(d.get('ptr'),d.get('staticEvalVal'),10)
          ]),
          d.ret()
        ]),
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
      d.or(d.shl(d.and(d.get('flag'), d.i32(255)), d.i32(8)), d.shl(d.gget('searchAge'), d.i32(16)))), 12)
  ));

  // 10. updateQuietCutoffStats(...)
  b.addFunc('updateQuietCutoffStats', [
    ['m', T_I32], ['ply', T_I32], ['depth', T_I32], ['prevMove', T_I32],
    ['sIdxCur', T_I32], ['contBase', T_I32], ['quietBase', T_I32], ['quietCount', T_I32]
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
    d.set('bonus', d.min32(d.i32(400), d.shl(d.mul(d.get('depth'), d.get('depth')), d.i32(2)))),
    d.set('oldV', h.ld32A(M.historyTable, d.add(d.get('sIdxCur'), d.get('sqIdx')))),
    h.st32A(M.historyTable, d.add(d.get('sIdxCur'), d.get('sqIdx')),
      d.sub(d.add(d.get('oldV'), d.get('bonus')), d.shr(d.mul(d.get('oldV'), d.get('bonus')), d.i32(14)))),
    d.if_(d.ge(d.get('contBase'), d.i32(0)), [
      d.set('oldV', h.ld16sA(M.contHist, contIdxExpr(d.get('m'), d.get('toSq')))),
      h.st16A(M.contHist, contIdxExpr(d.get('m'), d.get('toSq')),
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
        d.set('oldV', h.ld16sA(M.contHist, contIdxExpr(d.get('qm'), d.get('qTo')))),
        h.st16A(M.contHist, contIdxExpr(d.get('qm'), d.get('qTo')),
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
    d.set('bonus', d.min32(d.i32(400), d.shl(d.mul(d.get('depth'), d.get('depth')), d.i32(2)))),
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
      d.set('cm', h.ld32A(M.captureTriedBuf, d.add(d.get('quietBase'), d.get('ci')))),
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

  // 11. Use the shared bitboard-based givesCheckAfterMake kernel.

  // 12. quietGivesCheckBeforeMake(m) -> i32
  b.addFunc('quietGivesCheckBeforeMake', [['m', T_I32]], T_I32, [
    ['oppKing', T_I32], ['from', T_I32], ['to', T_I32], ['piece', T_I32],
    ['df', T_I32], ['tIdx', T_I32], ['fIdx', T_I32], ['lt', T_I32],
    ['allOcc', T_I64], ['sliders', T_I64], ['fromBit', T_I64]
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
            // The slider's origin is empty after this quiet move.
            d.i64_eqz(d.i64_and(d.i64_and(d.get('allOcc'), d.not64(d.bit64(d.get('from')))), h.ld64A(M.BETWEEN_BB, d.get('tIdx'))))
          ), [d.ret(d.i32(1))])
        ])
      ])
    ]),

    // For an ordinary quiet move, only the vacated origin can discover
    // an attack from another piece. Evaluate that ray after the move,
    // ignoring the moving piece (direct checks were tested above).
    d.set('fromBit',d.bit64(d.get('from'))),
    d.set('fIdx', d.or(d.shl(d.get('from'), d.i32(6)), d.get('oppKing'))),
    d.set('lt', h.ld8sA(M.LINE_TYPE, d.get('fIdx'))),
    d.if_(d.ne(d.get('lt'),d.i32(0)), [
      d.set('sliders', d.i64_and(d.not64(d.get('fromBit')),
        d.ifVal(d.eq(d.get('lt'),d.i32(1)),T_I64,
          d.i64_and(h.ld64A(M.DIAG_MASK,d.get('oppKing')),
            d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I64,
              d.i64_or(d.gget('wBishops'),d.gget('wQueens')),d.i64_or(d.gget('bBishops'),d.gget('bQueens')))),
          d.i64_and(h.ld64A(M.ORTH_MASK,d.get('oppKing')),
            d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I64,
              d.i64_or(d.gget('wRooks'),d.gget('wQueens')),d.i64_or(d.gget('bRooks'),d.gget('bQueens'))))))),
      d.if_(d.i64_ne(d.get('sliders'),d.i64(0n)),[
        d.set('allOcc',d.i64_or(d.i64_and(d.get('allOcc'),d.not64(d.get('fromBit'))),d.bit64(d.get('to')))),
        d.ret(d.i64_ne(d.i64_and(d.get('sliders'),
          d.ifVal(d.eq(d.get('lt'),d.i32(1)),T_I64,
            d.call('bishopAttacks',d.get('oppKing'),d.get('allOcc')),
            d.call('rookAttacks',d.get('oppKing'),d.get('allOcc')))),d.i64(0n)))
      ])
    ]),
    d.i32(0)
  ), true);

  // 13. qsearch(alpha, beta, ply, qDepth) -> i32
  b.addFunc('qsearch', [['alpha', T_I32], ['beta', T_I32], ['ply', T_I32], ['qDepth', T_I32]], T_I32, [
    ['myKing', T_I32], ['inCheck', T_I32], ['isPV', T_I32], ['origAlpha', T_I32], ['qTTDepth', T_I32],
    ['ttBucket', T_I32], ['ttPtr', T_I32], ['ttPtr2', T_I32], ['ttTag', T_I32],
    ['ttHit', T_I32], ['w2', T_I32], ['fl2', T_I32],
    ['ttWord2', T_I32], ['ttStaticEval', T_I32], ['ttBestQ', T_I32], ['ttVal', T_I32], ['flag', T_I32],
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
    d.if_(drawAtPly(), [
      d.ret(d.i32(0))
    ]),

    // A mate cannot be delivered sooner than the remaining distance from
    // root. Tightening the window is exact, not a selective depth reduction.
    d.set('alpha', d.max32(d.get('alpha'),d.add(d.i32(-MATE_SCORE),d.get('ply')))),
    d.set('beta', d.min32(d.get('beta'),d.sub(d.i32(MATE_SCORE-1),d.get('ply')))),
    d.if_(d.ge(d.get('alpha'),d.get('beta')),[d.ret(d.get('alpha'))]),
    d.set('isPV', d.gt(d.sub(d.get('beta'), d.get('alpha')), d.i32(1))),
    d.set('origAlpha', d.get('alpha')),
    d.set('qTTDepth', d.sub(d.get('qDepth'), d.i32(9))),

    emitTTProbe(),
    d.set('ttStaticEval', d.i32(32767)),
    d.set('ttBestQ', d.i32(0)),
    d.if_(d.get('ttHit'), [
      d.set('ttStaticEval', d.ld16s(d.get('ttPtr'), 10)),
      d.set('ttBestQ', d.ld32(d.get('ttPtr'), 4)),
      d.if_(d.and(d.eqz(d.get('isPV')), d.ge(d.shr(d.shl(d.get('ttWord2'), d.i32(24)), d.i32(24)), d.get('qTTDepth'))), [
        d.set('ttVal', d.ld16s(d.get('ttPtr'), 8)),
        d.if_(d.gt(d.get('ttVal'), d.i32(MATE_BOUND)), [d.set('ttVal', d.sub(d.get('ttVal'), d.get('ply')))],
          [d.if_(d.lt(d.get('ttVal'), d.i32(-MATE_BOUND)), [d.set('ttVal', d.add(d.get('ttVal'), d.get('ply')))])]),
        d.if_(d.eq(d.get('flag'), d.i32(1)), [d.ret(d.get('ttVal'))]),
        d.if_(d.and(d.eq(d.get('flag'), d.i32(2)), d.ge(d.get('ttVal'), d.get('beta'))), [d.ret(d.get('ttVal'))]),
        d.if_(d.and(d.eq(d.get('flag'), d.i32(3)), d.le(d.get('ttVal'), d.get('alpha'))), [d.ret(d.get('ttVal'))])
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
      ], [
        d.if_(d.and(d.le(d.popcnt64(d.get('ownPieces')),d.i32(3)),d.i64_eqz(d.ifVal(
          d.eq(d.gget('side'),d.i32(1)),T_I64,d.gget('wNonPawn'),d.gget('bNonPawn')))),[
          d.if_(d.call('sparsePawnStalemate',d.get('ply'),d.get('myKing')),[d.ret(d.i32(0))])
        ])
      ]),
      d.set('corr', correctionEnabled ? corrOffsetExpr() : d.i32(0)),
      d.set('evalHit', d.i32(0)),
      d.if_(d.ne(d.get('ttStaticEval'), d.i32(32767)), [
        d.set('rawStandPat', d.get('ttStaticEval')),
        d.gset('ttEvalHits',d.add(d.gget('ttEvalHits'),d.i32(1))),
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
          d.call('storeTT', d.get('ttBucket'), d.get('qTTDepth'), d.get('standPat'), d.i32(0), d.get('ply'), d.i32(2), d.get('rawStandPat'))
        ]),
        d.ret(d.get('standPat'))
      ]),
      d.if_(d.gt(d.get('standPat'), d.get('alpha')), [d.set('alpha', d.get('standPat'))]),
      d.if_(d.le(d.get('qDepth'), d.i32(0)), [d.ret(d.get('standPat'))])
    ]),
    // Even at the quiescence horizon, a checked king must find an evasion.
    // The global ply cap and node limit already bound long forcing lines.

    d.set('count', d.call('generatePseudoMoves', d.get('ply'), d.eqz(d.get('inCheck')))),
    ...filterEvasionList('count','inCheck',d.get('ply')),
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
        d.if_(d.or(d.ne(d.get('promo'), d.i32(0)),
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
        d.brIfL('qCapturesDone', d.and(d.eqz(d.get('inCheck')), d.lt(d.get('sc'), d.i32(0)))),
        d.if_(d.call('makeMove', d.get('m'), d.get('ply'), d.get('inCheck')), [
          d.set('legalCount', d.add(d.get('legalCount'), d.i32(1))),
          d.set('score', d.neg(d.call('qsearch', d.neg(d.get('beta')), d.neg(d.get('alpha')), d.add(d.get('ply'), d.i32(1)), d.sub(d.get('qDepth'), d.i32(1))))),
          d.call('unmakeMove', d.get('m'), d.get('ply')),
          d.if_(d.gget('abortSearch'), [d.ret(d.get('alpha'))]),
          d.if_(d.ge(d.get('score'), d.get('beta')), [
            d.if_(d.and(d.and(d.eqz(d.get('usedLazy')), d.eqz(d.get('isPV'))), d.lt(d.abs32(d.get('score')), d.i32(MATE_BOUND))), [
              d.call('storeTT', d.get('ttBucket'), d.get('qTTDepth'), d.get('score'), d.get('m'), d.get('ply'), d.i32(2),
                d.ifVal(d.eqz(d.get('inCheck')), T_I32, d.get('rawStandPat'), d.i32(32767)))
            ]),
            d.ret(d.get('beta'))
          ]),
          d.if_(d.gt(d.get('score'), d.get('bestQScore')), [
            d.set('bestQScore', d.get('score')),
            d.set('bestQMove', d.get('m')),
            d.if_(d.gt(d.get('score'), d.get('alpha')), [d.set('alpha', d.get('score'))])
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
      d.call('storeTT', d.get('ttBucket'), d.get('qTTDepth'), d.get('bestQScore'), d.get('bestQMove'), d.get('ply'), d.i32(3),
        d.ifVal(d.eqz(d.get('inCheck')), T_I32, d.get('rawStandPat'), d.i32(32767)))
    ]),
    d.get('alpha')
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

  // 15. alphaBeta(depth, alpha, beta, ply, allowNull, prevMove, cutNode, excludedMove) -> i32
  b.addFunc('alphaBeta', [
    ['depth', T_I32], ['alpha', T_I32], ['beta', T_I32], ['ply', T_I32],
    ['allowNull', T_I32], ['prevMove', T_I32], ['cutNode', T_I32], ['excludedMove', T_I32]
  ], T_I32, [
    ['isPV', T_I32], ['origAlpha', T_I32],
    ['ttBucket', T_I32], ['ttPtr', T_I32], ['ttPtr2', T_I32], ['ttTag', T_I32],
    ['ttHit', T_I32], ['w2', T_I32], ['fl2', T_I32],
    ['ttWord2', T_I32], ['ttBest', T_I32], ['ttStaticEval', T_I32],
    ['ttVal', T_I32], ['ttDepth', T_I32], ['ttFlag', T_I32], ['flag', T_I32], ['myKing', T_I32], ['inCheck', T_I32],
    ['rawStaticEval', T_I32], ['staticEval', T_I32], ['corr', T_I32], ['improving', T_I32], ['lazyFutility', T_I32], ['evalHit', T_I32],
    ['eIdx', T_I32], ['ePtr', T_I32], ['isNotMopup', T_I32], ['lazy', T_I32], ['lazyMargin', T_I32],
    ['R', T_I32], ['score', T_I32], ['rfpBase', T_I32], ['margin', T_I32], ['oppEvidence', T_I32],
    ['singularBeta', T_I32], ['singularDepth', T_I32], ['vScore', T_I32],
    ['legalMoves', T_I32], ['bestScore', T_I32], ['bestMove', T_I32], ['quietCount', T_I32], ['quietBase', T_I32],
    ['capTriedCount', T_I32], ['cap', T_I32],
    ['triedTT', T_I32], ['sIdxCur', T_I32], ['contBase', T_I32],
    ['ext', T_I32], ['destRank', T_I32], ['isPromo', T_I32], ['base', T_I32], ['mPtr', T_I32],
    ['futMargin', T_I32], ['canFutility', T_I32], ['lmpLimit', T_I32], ['histPruneThresh', T_I32], ['cutoff', T_I32],
    ['capCount', T_I32], ['badCapCount', T_I32], ['i', T_I32], ['m', T_I32], ['sc', T_I32],
    ['k1', T_I32], ['k2', T_I32], ['cm', T_I32], ['triedK1', T_I32], ['triedK2', T_I32], ['triedCM', T_I32],
    ['qLen', T_I32], ['qPhase', T_I32], ['qIdx', T_I32], ['qPack', T_I32], ['qPosEnd', T_I32], ['qAnyNeg', T_I32],
    ['fastCheckOnly', T_I32], ['flags', T_I32],
    ['toSq', T_I32], ['hCur', T_I32], ['preCheck', T_I32], ['preRed', T_I32], ['gc', T_I32],
    ['lmrDepthPre', T_I32], ['givesCheck', T_I32], ['reduction', T_I32],
    ['cIdx', T_I32], ['cOld', T_I32], ['cTarget', T_I32], ['cWeight', T_I32], ['bestPromo', T_I32], ['bestCap', T_I32]
  ], () => d.seq(
    d.if_(d.le(d.get('depth'), d.i32(0)), [d.ret(d.call('qsearch', d.get('alpha'), d.get('beta'), d.get('ply'), d.i32(7)))]),

    d.gset('nodeCount', d.add(d.gget('nodeCount'), d.i32(1))),
    d.if_(d.and(d.eqz(d.and(d.gget('nodeCount'), d.i32(255))), d.ge(d.gget('nodeCount'), d.gget('hardNodeLimit'))), [
      d.gset('abortSearch', d.i32(1)),
      d.ret(d.get('alpha'))
    ]),

    d.if_(d.ge(d.get('ply'), d.i32(63)), [d.ret(d.call('evaluate'))]),
    d.if_(d.and(d.gt(d.get('ply'), d.i32(0)), drawAtPly()), [
      d.if_(d.ne(d.gget('armx11Contempt'), d.i32(0)), [
        d.ret(d.ifVal(d.eq(d.gget('side'), d.gget('rootSide')), T_I32, d.neg(d.gget('armx11Contempt')), d.gget('armx11Contempt')))
      ]),
      d.ret(d.i32(0))
    ]),

    // A mate cannot be delivered sooner than the remaining distance from
    // root. Tightening the window is exact, not a selective depth reduction.
    d.set('alpha', d.max32(d.get('alpha'),d.add(d.i32(-MATE_SCORE),d.get('ply')))),
    d.set('beta', d.min32(d.get('beta'),d.sub(d.i32(MATE_SCORE-1),d.get('ply')))),
    d.if_(d.ge(d.get('alpha'),d.get('beta')),[d.ret(d.get('alpha'))]),
    d.set('isPV', d.gt(d.sub(d.get('beta'), d.get('alpha')), d.i32(1))),
    d.set('origAlpha', d.get('alpha')),

    d.set('ttBest', d.i32(0)),
    d.set('ttStaticEval', d.i32(32767)),
    d.set('ttVal', d.i32(0)),
    d.set('ttDepth', d.i32(-128)),
    d.set('ttFlag', d.i32(0)),
    d.set('oppEvidence', d.i32(0)),
    // The TT stores effective depth after extensions. Resolve check
    // before accepting a result at that depth, so a nominal depth-d
    // hit cannot silently bypass the required extra ply in check.
    d.set('myKing', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk'))),
    d.set('inCheck', d.i32(-1)),

    emitTTProbe(),
    d.if_(d.get('ttHit'), [
      d.set('ttStaticEval', d.ld16s(d.get('ttPtr'), 10)),
      d.if_(d.eqz(d.get('excludedMove')), [
        d.set('ttFlag', d.get('flag')),
        d.set('ttDepth', d.shr(d.shl(d.get('ttWord2'), d.i32(24)), d.i32(24))),
        d.set('ttBest', d.ld32(d.get('ttPtr'), 4)),
        d.set('ttVal', d.ld16s(d.get('ttPtr'), 8)),
        d.if_(d.gt(d.get('ttVal'), d.i32(MATE_BOUND)), [d.set('ttVal', d.sub(d.get('ttVal'), d.get('ply')))],
          [d.if_(d.lt(d.get('ttVal'), d.i32(-MATE_BOUND)), [d.set('ttVal', d.add(d.get('ttVal'), d.get('ply')))])]),
        d.if_(andThen(d.and(d.eq(d.get('ttFlag'), d.i32(3)), d.eq(d.shru(d.get('ttWord2'), d.i32(16)), d.gget('searchAge'))),
          d.and(d.ge(d.get('ttDepth'), d.sub(d.get('depth'), d.i32(1))),
            d.and(d.lt(d.abs32(d.get('ttVal')), d.i32(MATE_BOUND)), d.lt(d.get('ttVal'), d.get('beta'))))), [
          d.set('oppEvidence', d.i32(1))
        ]),
        // Optional exact PV reuse. Require a deeper result from this search,
        // a valid cached move, and no imminent fifty-move or mate ambiguity.
        d.if_(andThen(d.i32(process.env.STONEFISH_V64_PV_TT === '1' ? 1 : 0),
          andThen(d.and(d.get('isPV'),d.eq(d.get('ttFlag'),d.i32(1))),
            andThen(d.and(d.ge(d.get('ttDepth'),d.add(d.get('depth'),d.i32(2))),
              d.eq(d.shru(d.get('ttWord2'),d.i32(16)),d.gget('searchAge'))),
              andThen(d.and(d.lt(d.gget('halfmove'),d.i32(80)),d.lt(d.abs32(d.get('ttVal')),d.i32(MATE_BOUND))),
                andThen(d.ne(d.get('ttBest'),d.i32(0)),d.call('isPseudoLegal',d.get('ttBest'))))))),
          [d.ret(d.get('ttVal'))]),
        // Only a boundary-depth hit needs the additional check test.
        // Deeper hits already cover the maximum one-ply extension.
        d.if_(andThen(d.and(d.eqz(d.get('isPV')),d.eq(d.get('ttDepth'),d.get('depth'))),
          d.lt(d.get('ply'),d.i32(16))),[
          d.set('inCheck',checkAtPly())
        ]),
        d.if_(d.and(d.eqz(d.get('isPV')), d.ge(d.get('ttDepth'),
          d.add(d.get('depth'),d.ifVal(d.gt(d.get('inCheck'),d.i32(0)),T_I32,d.i32(1),d.i32(0))))), [
          d.if_(d.eq(d.get('ttFlag'), d.i32(1)), [d.ret(d.get('ttVal'))]),
          d.if_(d.and(d.eq(d.get('ttFlag'), d.i32(2)), d.ge(d.get('ttVal'), d.get('beta'))), [d.ret(d.get('ttVal'))]),
          d.if_(d.and(d.eq(d.get('ttFlag'), d.i32(3)), d.le(d.get('ttVal'), d.get('alpha'))), [d.ret(d.get('ttVal'))])
        ])
      ])
    ]),

    d.if_(d.lt(d.get('inCheck'),d.i32(0)),[d.set('inCheck',checkAtPly())]),
    d.if_(d.and(d.ne(d.get('inCheck'), d.i32(0)), d.lt(d.get('ply'), d.i32(16))), [d.set('depth', d.add(d.get('depth'), d.i32(1)))]),
    // Internal Iterative Reduction (skip during singular verification)
    d.if_(d.and(d.eqz(d.get('excludedMove')), d.and(d.and(d.eqz(d.get('inCheck')), d.ge(d.get('depth'), d.i32(3))),
      d.and(d.eqz(d.get('ttBest')), d.or(d.eqz(d.get('isPV')), d.ge(d.get('depth'), d.i32(4)))))), [
      d.set('depth', d.sub(d.get('depth'), d.i32(1)))
    ]),

    d.set('rawStaticEval', d.i32(32767)),
    d.set('staticEval', d.i32(0)),
    d.set('improving', d.i32(0)),
    d.set('lazyFutility', d.i32(0)),
    h.st32A(M.staticEvalStack, d.get('ply'), d.i32(-INF)),

    d.if_(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))), [
      d.set('corr', correctionEnabled ? corrOffsetExpr() : d.i32(0)),
      d.set('evalHit', d.i32(0)),
      d.if_(d.ne(d.get('ttStaticEval'), d.i32(32767)), [
        d.set('rawStaticEval', d.get('ttStaticEval')),
        d.gset('ttEvalHits',d.add(d.gget('ttEvalHits'),d.i32(1))),
        d.set('evalHit', d.i32(1))
      ], [
        d.if_(d.gget('evalCacheEnabled'), [
          d.set('eIdx', h.evalCacheIdx()),
          d.set('ePtr', h.addr16(M.evalCache, d.get('eIdx'))),
          d.if_(andThen(d.eq(d.ld32(d.get('ePtr'), 12), d.gget('evalCacheEpochCount')), d.i64_eq(d.ld64(d.get('ePtr'), 0), d.gget('hash'))), [
            d.gset('evalCacheHits', d.add(d.gget('evalCacheHits'), d.i32(1))),
            d.set('rawStaticEval', d.ld32(d.get('ePtr'), 8)),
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
            d.if_(d.and(d.eqz(d.get('excludedMove')), d.and(d.le(d.get('depth'), d.i32(6)),
              d.and(d.eqz(d.get('oppEvidence')), d.ge(d.sub(d.sub(d.get('lazy'), d.mul(d.i32(76), d.get('depth'))), d.get('lazyMargin')), d.get('beta'))))), [
              d.ret(d.sub(d.sub(d.get('lazy'), d.mul(d.i32(76), d.get('depth'))), d.get('lazyMargin')))
            ]),
            d.if_(d.and(d.eqz(d.get('excludedMove')),d.and(d.eq(d.get('depth'), d.i32(1)),
              d.and(d.le(d.add(d.add(d.get('lazy'), d.get('lazyMargin')), d.i32(150)), d.get('alpha')), d.lt(d.abs32(d.get('alpha')), d.i32(MATE_BOUND))))), [
              d.ret(d.call('qsearch', d.get('alpha'), d.add(d.get('alpha'), d.i32(1)), d.get('ply'), d.i32(6)))
            ]),
            d.if_(d.and(d.eqz(d.get('excludedMove')),d.and(d.eq(d.get('depth'), d.i32(2)),
              d.and(d.le(d.add(d.add(d.get('lazy'), d.get('lazyMargin')), d.i32(305)), d.get('alpha')), d.lt(d.abs32(d.get('alpha')), d.i32(MATE_BOUND))))), [
              d.set('score', d.call('qsearch', d.get('alpha'), d.add(d.get('alpha'), d.i32(1)), d.get('ply'), d.i32(6))),
              d.if_(d.le(d.get('score'), d.get('alpha')), [d.ret(d.get('score'))])
            ]),
            d.if_(d.and(
              d.and(d.and(d.eqz(d.get('excludedMove')), d.and(d.get('allowNull'), d.eqz(d.get('oppEvidence')))), d.ge(d.get('depth'), d.i32(3))),
              d.and(d.and(d.gt(d.gget('incPhase'), d.i32(6)), d.and(d.gt(d.gget('incWPhase'), d.i32(0)), d.gt(d.gget('incBPhase'), d.i32(0)))),
                d.and(d.ge(d.sub(d.get('lazy'), d.i32(260)), d.get('beta')), d.call('hasNonPawnMaterial', d.gget('side'))))
            ), [
              d.set('R', d.add(d.ifVal(d.ge(d.get('depth'), d.i32(6)), T_I32, d.i32(3), d.i32(2)),
                d.ifVal(d.ge(d.sub(d.sub(d.get('lazy'), d.i32(260)), d.get('beta')), d.i32(210)), T_I32, d.i32(1), d.i32(0)))),
              h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),
              d.call('makeNullMove', d.get('ply')),
              d.set('score', d.neg(d.call('alphaBeta', d.sub(d.sub(d.get('depth'), d.i32(1)), d.get('R')),
                d.neg(d.get('beta')), d.sub(d.i32(1), d.get('beta')), d.add(d.get('ply'), d.i32(1)), d.i32(0), d.i32(0), d.xor(d.get('cutNode'), d.i32(1)), d.i32(0)))),
              d.call('unmakeNullMove', d.get('ply')),
              d.if_(d.gget('abortSearch'), [d.ret(d.get('alpha'))]),
              d.if_(d.ge(d.get('score'), d.get('beta')), [
                d.if_(d.ge(d.get('depth'), d.i32(12)), [
                  d.set('vScore', d.call('alphaBeta', d.sub(d.sub(d.get('depth'), d.i32(1)), d.get('R')),
                    d.sub(d.get('beta'), d.i32(1)), d.get('beta'), d.get('ply'), d.i32(0), d.get('prevMove'), d.i32(0), d.i32(0))),
                  d.if_(d.gget('abortSearch'), [d.ret(d.get('alpha'))]),
                  d.if_(d.ge(d.get('vScore'), d.get('beta')), [d.ret(d.get('beta'))])
                ], [
                  d.ret(d.get('beta'))
                ])
              ])
            ]),
            d.if_(d.and(d.eqz(d.get('excludedMove')),d.and(d.le(d.get('depth'), d.i32(4)),
              d.and(d.lt(d.abs32(d.get('alpha')), d.i32(MATE_BOUND)),
                d.le(d.add(d.add(d.get('lazy'), d.get('lazyMargin')), d.add(d.i32(105), d.mul(d.i32(85), d.get('depth')))), d.get('alpha'))))), [
              d.set('staticEval', d.add(d.get('lazy'), d.get('lazyMargin'))),
              d.set('lazyFutility', d.i32(1))
            ])
          ])
        ]),
        d.if_(d.eqz(d.get('lazyFutility')), [d.set('rawStaticEval', d.call('evaluateMiss', d.get('ePtr')))])
      ]),

      d.if_(d.eqz(d.get('lazyFutility')), [
        d.set('staticEval', d.ifVal(d.lt(d.abs32(d.get('rawStaticEval')), d.i32(25000)),
          T_I32, d.add(d.get('rawStaticEval'), d.get('corr')), d.get('rawStaticEval'))),
        h.st32A(M.staticEvalStack, d.get('ply'), d.get('staticEval')),
        d.set('improving', d.ifVal(d.ge(d.get('ply'), d.i32(2)), T_I32,
          d.and(d.gt(h.ld32A(M.staticEvalStack, d.sub(d.get('ply'), d.i32(2))), d.i32(-INF)),
            d.gt(d.get('staticEval'), h.ld32A(M.staticEvalStack, d.sub(d.get('ply'), d.i32(2))))),
          d.i32(0)))
      ]),

      // RFP
      d.if_(d.and(d.eqz(d.get('excludedMove')),d.and(d.eqz(d.get('lazyFutility')), d.and(d.le(d.get('depth'), d.i32(6)), d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND))))), [
        d.set('rfpBase', d.ifVal(d.and(d.le(d.gget('incPhase'), d.i32(6)), d.and(d.eqz(d.get('improving')), d.eq(d.get('depth'), d.i32(1)))),
          T_I32, d.i32(52), d.ifVal(d.eqz(d.get('improving')), T_I32, d.i32(60), d.i32(76)))),
        d.set('margin', d.sub(d.mul(d.get('rfpBase'), d.get('depth')), d.ifVal(d.get('improving'), T_I32, d.i32(12), d.i32(0)))),
        d.if_(d.and(d.eqz(d.get('oppEvidence')), d.ge(d.sub(d.get('staticEval'), d.get('margin')), d.get('beta'))), [d.ret(d.sub(d.get('staticEval'), d.get('margin')))])
      ]),

      // Razoring must not use unrestricted qsearch at an excluded node.
      d.if_(d.and(d.eqz(d.get('excludedMove')),d.eqz(d.get('lazyFutility'))), [
        d.if_(d.and(d.eq(d.get('depth'), d.i32(1)),
          d.and(d.le(d.add(d.get('staticEval'), d.i32(150)), d.get('alpha')), d.lt(d.abs32(d.get('alpha')), d.i32(MATE_BOUND)))), [
          d.ret(d.call('qsearch', d.get('alpha'), d.add(d.get('alpha'), d.i32(1)), d.get('ply'), d.i32(6)))
        ]),
        d.if_(d.and(d.eq(d.get('depth'), d.i32(2)),
          d.and(d.le(d.add(d.get('staticEval'), d.i32(305)), d.get('alpha')), d.lt(d.abs32(d.get('alpha')), d.i32(MATE_BOUND)))), [
          d.set('score', d.call('qsearch', d.get('alpha'), d.add(d.get('alpha'), d.i32(1)), d.get('ply'), d.i32(6))),
          d.if_(d.le(d.get('score'), d.get('alpha')), [d.ret(d.get('score'))])
        ])
      ]),

      d.if_(d.eqz(d.get('excludedMove')), [
        // NMP with Endgame / Deep Verification
        d.if_(d.and(
          d.and(d.and(d.and(d.get('allowNull'), d.eqz(d.get('oppEvidence'))), d.ge(d.get('depth'), d.i32(2))),
            d.and(d.ge(d.get('staticEval'), d.get('beta')), d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND)))),
          d.and(d.or(d.ge(d.get('depth'), d.i32(3)),
            d.or(d.and(d.le(d.gget('incPhase'), d.i32(10)), d.ge(d.sub(d.get('staticEval'), d.get('beta')), d.i32(20))),
              d.ge(d.sub(d.get('staticEval'), d.get('beta')), d.i32(100)))),
            d.call('hasNonPawnMaterial', d.gget('side')))
        ), [
          d.set('R', d.add(d.ifVal(d.ge(d.get('depth'), d.i32(6)), T_I32, d.i32(3), d.i32(2)),
            d.ifVal(d.ge(d.sub(d.get('staticEval'), d.get('beta')), d.i32(210)), T_I32, d.i32(1), d.i32(0)))),
          h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),
          d.call('makeNullMove', d.get('ply')),
          d.set('score', d.neg(d.call('alphaBeta', d.sub(d.sub(d.get('depth'), d.i32(1)), d.get('R')),
            d.neg(d.get('beta')), d.sub(d.i32(1), d.get('beta')), d.add(d.get('ply'), d.i32(1)), d.i32(0), d.i32(0), d.xor(d.get('cutNode'), d.i32(1)), d.i32(0)))),
          d.call('unmakeNullMove', d.get('ply')),
          d.if_(d.gget('abortSearch'), [d.ret(d.get('alpha'))]),
          d.if_(d.ge(d.get('score'), d.get('beta')), [
            d.if_(d.or(d.and(d.le(d.gget('incPhase'), d.i32(6)), d.ge(d.get('depth'), d.i32(8))), d.ge(d.get('depth'), d.i32(12))), [
              d.set('vScore', d.call('alphaBeta', d.sub(d.sub(d.get('depth'), d.i32(1)), d.get('R')),
                d.sub(d.get('beta'), d.i32(1)), d.get('beta'), d.get('ply'), d.i32(0), d.get('prevMove'), d.i32(0), d.i32(0))),
              d.if_(d.gget('abortSearch'), [d.ret(d.get('alpha'))]),
              d.if_(d.ge(d.get('vScore'), d.get('beta')), [d.ret(d.get('beta'))])
            ], [
              d.ret(d.get('beta'))
            ])
          ])
        ]),

        // ProbCut
        d.if_(d.and(d.and(d.ge(d.get('depth'), d.i32(5)), d.eqz(d.get('oppEvidence'))),
          d.and(d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND)), d.ge(d.add(d.get('staticEval'), d.i32(900)), d.add(d.get('beta'), d.i32(150))))), [
          d.set('score', d.call('runProbCut', d.get('depth'), d.get('beta'), d.get('ply'), d.get('ttBest'), d.get('prevMove'), d.get('cutNode'))),
          d.if_(d.gget('abortSearch'), [d.ret(d.get('alpha'))]),
          d.if_(d.gt(d.get('score'), d.i32(-INF)), [d.ret(d.get('score'))])
        ])
      ])
    ]),

    d.set('legalMoves', d.i32(0)),
    d.set('bestScore', d.i32(-INF)),
    d.set('bestMove', d.i32(0)),
    d.set('triedTT', d.i32(0)),
    d.set('sIdxCur', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.i32(0), d.i32(4096))),
    d.set('contBase', contBaseExpr(d.get('prevMove'))),
    d.set('quietBase', d.shl(d.get('ply'), d.i32(7))),

    h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),

    // Stage 1: TT move + Singular Extensions & Multi-Cut
    d.if_(andThen(d.and(d.eqz(d.get('excludedMove')), d.ne(d.get('ttBest'), d.i32(0))), d.call('isPseudoLegal', d.get('ttBest'))), [
      d.set('ext', d.i32(0)),
      d.if_(d.and(d.i32(singularEnabled ? 1 : 0), d.and(
        d.and(d.gt(d.get('ply'), d.i32(0)), d.ge(d.get('depth'), d.i32(9))),
        d.and(d.or(d.eq(d.get('ttFlag'), d.i32(1)), d.eq(d.get('ttFlag'), d.i32(2))),
          d.and(d.ge(d.get('ttDepth'), d.sub(d.get('depth'), d.i32(3))), d.lt(d.abs32(d.get('ttVal')), d.i32(MATE_BOUND))))
      )), [
        d.set('singularBeta', d.sub(d.get('ttVal'), d.shl(d.get('depth'), d.i32(1)))),
        d.set('singularDepth', d.shr(d.sub(d.get('depth'), d.i32(1)), d.i32(1))),
        d.set('sc', d.call('alphaBeta', d.get('singularDepth'), d.sub(d.get('singularBeta'), d.i32(1)),
          d.get('singularBeta'), d.get('ply'), d.i32(0), d.get('prevMove'), d.get('cutNode'), d.get('ttBest'))),
        d.if_(d.gget('abortSearch'), [d.ret(d.get('alpha'))]),
        d.if_(d.lt(d.get('sc'), d.get('singularBeta')), [
          d.set('ext', d.ifVal(d.and(d.and(d.ge(d.get('depth'), d.i32(12)), d.eqz(d.get('isPV'))), d.and(d.lt(d.get('sc'), d.sub(d.get('singularBeta'), d.i32(48))), d.lt(d.get('ply'), d.i32(14)))),
            T_I32, d.i32(2), d.i32(1)))
        ], [
          d.if_(d.ge(d.get('singularBeta'), d.get('beta')), [d.ret(d.get('singularBeta'))]),
          d.if_(d.ge(d.get('ttVal'), d.get('beta')), [d.set('ext', d.i32(-1))])
        ])
      ]),

      d.if_(d.call('makeMove', d.get('ttBest'), d.get('ply'), d.get('inCheck')), [
        d.set('triedTT', d.get('ttBest')),
        d.set('legalMoves', d.i32(1)),
        d.set('isPromo', d.ne(d.and(d.shru(d.get('ttBest'), d.i32(18)), d.i32(7)), d.i32(0))),
        // Selective passed 7th-rank (or endgame 6th-rank) pawn push extension
        d.if_(d.and(d.eqz(d.get('ext')), d.and(d.lt(d.get('ply'), d.i32(16)), d.and(d.eq(d.and(d.shru(d.get('ttBest'), d.i32(12)), d.i32(7)), d.i32(1)), d.eqz(d.get('isPromo'))))), [
          d.set('toSq', d.and(d.shru(d.get('ttBest'), d.i32(6)), d.i32(63))),
          d.set('destRank', d.shr(d.get('toSq'), d.i32(3))),
          d.if_(d.or(
            d.and(d.and(d.eq(d.gget('side'), d.i32(-1)), d.or(d.ge(d.get('destRank'), d.i32(6)), d.and(d.eq(d.get('destRank'), d.i32(5)), d.le(d.gget('incPhase'), d.i32(6))))),
              d.i64_eqz(d.i64_and(d.gget('bPawns'), h.ld64A(M.PASSED_W, d.get('toSq'))))),
            d.and(d.and(d.eq(d.gget('side'), d.i32(1)), d.or(d.le(d.get('destRank'), d.i32(1)), d.and(d.eq(d.get('destRank'), d.i32(2)), d.le(d.gget('incPhase'), d.i32(6))))),
              d.i64_eqz(d.i64_and(d.gget('wPawns'), h.ld64A(M.PASSED_B, d.get('toSq')))))
          ), [d.set('ext', d.i32(1))])
        ]),
        d.set('score', d.neg(d.call('alphaBeta', d.add(d.sub(d.get('depth'), d.i32(1)), d.get('ext')),
          d.neg(d.get('beta')), d.neg(d.get('alpha')), d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('ttBest'),
          d.ifVal(d.get('isPV'), T_I32, d.i32(0), d.xor(d.get('cutNode'), d.i32(1))), d.i32(0)))),
        d.call('unmakeMove', d.get('ttBest'), d.get('ply')),
        d.if_(d.gget('abortSearch'), [d.ret(d.get('alpha'))]),
        d.set('bestScore', d.get('score')),
        d.set('bestMove', d.get('ttBest')),
        d.if_(d.gt(d.get('score'), d.get('alpha')), [
          d.set('alpha', d.get('score')),
          d.if_(d.ge(d.get('alpha'), d.get('beta')), [
            d.if_(d.and(d.eqz(d.and(d.shru(d.get('ttBest'), d.i32(15)), d.i32(7))), d.eqz(d.get('isPromo'))), [
              d.call('updateQuietCutoffStats', d.get('ttBest'), d.get('ply'), d.get('depth'),
                d.get('prevMove'), d.get('sIdxCur'), d.get('contBase'), d.get('quietBase'), d.i32(0))
            ], [
              d.call('updateCapCutoffStats', d.get('ttBest'), d.get('depth'), d.get('quietBase'), d.i32(0))
            ]),
            d.call('storeTT', d.get('ttBucket'), d.get('depth'), d.get('bestScore'), d.get('bestMove'), d.get('ply'), d.i32(2),
              d.ifVal(
                d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))),
                  d.and(d.eqz(d.get('lazyFutility')), d.lt(d.abs32(d.get('rawStaticEval')), d.i32(32000)))),
                T_I32, d.get('rawStaticEval'), d.i32(32767))),
            d.ret(d.get('bestScore'))
          ])
        ])
      ])
    ]),

    d.set('base', d.shl(d.get('ply'), d.i32(8))),
    d.set('cutoff', d.i32(0)),

    // Stage 2: Captures & Promotions
    d.set('capCount', d.call('generatePseudoMoves', d.get('ply'), d.i32(1))),
    ...filterEvasionList('capCount','inCheck',d.get('ply')),
    d.set('badCapCount', d.i32(0)),
    d.set('capTriedCount', d.i32(0)),
    d.if_(d.gt(d.get('capCount'), d.i32(0)), [
      d.call('scoreMoves', d.get('ply'), d.get('capCount'), d.get('triedTT'), d.get('prevMove'), d.i32(0)),
      d.set('mPtr', h.addr4(M.moveBuf, d.get('base'))),
      d.set('i', d.i32(0)),
      d.blockL('s2Done', [
        d.loopL('s2Lp', [
          d.brIfL('s2Done', d.ge(d.get('i'), d.get('capCount'))),
          d.set('m', d.ifVal(d.lt(d.add(d.get('i'), d.i32(1)), d.get('capCount')), T_I32,
            d.call('pickNextMove', d.get('ply'), d.get('i'), d.get('capCount')),
            d.ld32(d.get('mPtr'), 0))),
          d.set('sc', d.ld32(d.get('mPtr'), 0x10000)),
          d.set('mPtr', d.add(d.get('mPtr'), d.i32(4))),
          d.set('i', d.add(d.get('i'), d.i32(1))),
          d.if_(d.and(d.ne(d.get('m'), d.get('triedTT')), d.ne(d.get('m'), d.get('excludedMove'))), [
            d.set('isPromo', d.ne(d.and(d.shru(d.get('m'), d.i32(18)), d.i32(7)), d.i32(0))),
            d.if_(d.lt(d.get('sc'), d.i32(0)), [
              d.if_(d.or(
                d.or(d.ne(d.get('excludedMove'),d.i32(0)),d.or(d.ne(d.get('inCheck'), d.i32(0)), d.ne(d.get('isPV'), d.i32(0)))),
                d.or(d.or(d.gt(d.get('depth'), d.i32(4)), d.ne(d.get('isPromo'), d.i32(0))),
                  d.or(d.eqz(d.get('legalMoves')),
                    d.ge(d.get('sc'), d.sub(d.i32(-50000), d.mul(d.ifVal(d.le(d.get('depth'), d.i32(2)), T_I32, d.i32(40), d.i32(95)), d.get('depth'))))))
              ), [
                h.st32A(M.badCaptureMoves, d.add(d.get('base'), d.get('badCapCount')), d.get('m')),
                h.st32A(M.badCaptureScores, d.add(d.get('base'), d.get('badCapCount')), d.get('sc')),
                d.set('badCapCount', d.add(d.get('badCapCount'), d.i32(1)))
              ])
            ], [
              d.if_(d.call('makeMove', d.get('m'), d.get('ply'), d.get('inCheck')), [
                d.set('legalMoves', d.add(d.get('legalMoves'), d.i32(1))),
                d.if_(d.eq(d.get('legalMoves'), d.i32(1)), [
                  d.set('score', d.neg(d.call('alphaBeta', d.sub(d.get('depth'), d.i32(1)), d.neg(d.get('beta')), d.neg(d.get('alpha')),
                    d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'), d.ifVal(d.get('isPV'), T_I32, d.i32(0), d.xor(d.get('cutNode'), d.i32(1))), d.i32(0))))
                ], [
                  d.set('score', d.neg(d.call('alphaBeta', d.sub(d.get('depth'), d.i32(1)), d.sub(d.neg(d.get('alpha')), d.i32(1)), d.neg(d.get('alpha')),
                    d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'), d.i32(1), d.i32(0)))),
                  d.if_(d.and(d.and(d.gt(d.get('score'), d.get('alpha')), d.lt(d.get('score'), d.get('beta'))), d.eqz(d.gget('abortSearch'))), [
                    d.set('score', d.neg(d.call('alphaBeta', d.sub(d.get('depth'), d.i32(1)), d.neg(d.get('beta')), d.neg(d.get('alpha')),
                      d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'), d.ifVal(d.get('isPV'), T_I32, d.i32(0), d.xor(d.get('cutNode'), d.i32(1))), d.i32(0))))
                  ])
                ]),
                d.call('unmakeMove', d.get('m'), d.get('ply')),
                d.if_(d.gget('abortSearch'), [d.ret(d.get('alpha'))]),
                d.if_(d.gt(d.get('score'), d.get('bestScore')), [
                  d.set('bestScore', d.get('score')),
                  d.set('bestMove', d.get('m')),
                  d.if_(d.gt(d.get('score'), d.get('alpha')), [
                    d.set('alpha', d.get('score')),
                    d.if_(d.ge(d.get('alpha'), d.get('beta')), [
                      d.if_(d.ge(d.get('depth'), d.i32(2)), [
                        d.call('updateCapCutoffStats', d.get('m'), d.get('depth'), d.get('quietBase'), d.get('capTriedCount'))
                      ]),
                      d.set('cutoff', d.i32(1)),
                      d.brL('s2Done')
                    ])
                  ])
                ]),
                d.if_(d.and(d.ge(d.get('depth'), d.i32(2)), d.lt(d.get('capTriedCount'), d.i32(128))), [
                  h.st32A(M.captureTriedBuf, d.add(d.get('quietBase'), d.get('capTriedCount')), d.get('m')),
                  d.set('capTriedCount', d.add(d.get('capTriedCount'), d.i32(1)))
                ])
              ])
            ])
          ]),
          d.brL('s2Lp')
        ])
      ])
    ]),

    // Stages 3 & 4: Unified quiet search loop
    d.if_(d.eqz(d.get('cutoff')), [
      d.set('quietCount', d.i32(0)),
      d.set('futMargin', d.add(d.i32(105), d.mul(d.ifVal(d.get('improving'), T_I32, d.i32(85), d.i32(65)), d.get('depth')))),
      d.set('canFutility', d.and(
        d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))), d.and(d.le(d.get('depth'), d.i32(4)), d.lt(d.abs32(d.get('alpha')), d.i32(MATE_BOUND)))),
        d.or(d.get('lazyFutility'), d.le(d.add(d.get('staticEval'), d.get('futMargin')), d.get('alpha')))
      )),
      d.set('lmpLimit', d.ifVal(
        d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))), d.le(d.get('depth'), d.i32(4))),
        T_I32,
        d.add(d.get('improving'), d.shr(d.add(d.mul(d.get('depth'), d.get('depth')), d.get('depth')), d.ifVal(d.get('improving'), T_I32, d.i32(1), d.i32(2)))),
        d.i32(999)
      )),
      d.set('histPruneThresh', d.ifVal(
        d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))), d.le(d.get('depth'), d.i32(3))),
        T_I32,
        d.mul(d.i32(-2200), d.get('depth')),
        d.i32(-999999)
      )),
      d.if_(d.ne(d.get('excludedMove'),d.i32(0)), [
        d.set('canFutility',d.i32(0)),d.set('lmpLimit',d.i32(999)),d.set('histPruneThresh',d.i32(-999999))
      ]),
      d.set('k1', h.ld32A(M.killer1, d.get('ply'))),
      d.set('k2', h.ld32A(M.killer2, d.get('ply'))),
      d.set('cm', d.ifVal(d.ne(d.get('prevMove'), d.i32(0)), T_I32,
        h.ld32A(M.counterMoves, d.or(d.shl(d.and(d.get('prevMove'), d.i32(63)), d.i32(6)), d.and(d.shru(d.get('prevMove'), d.i32(6)), d.i32(63)))),
        d.i32(0))),
      d.set('triedK1', d.i32(0)),
      d.set('triedK2', d.i32(0)),
      d.set('triedCM', d.i32(0)),
      d.set('qLen', d.i32(0)),
      d.if_(andThen(d.and(d.ne(d.get('k1'), d.i32(0)), d.and(d.ne(d.get('k1'), d.get('triedTT')), d.ne(d.get('k1'), d.get('excludedMove')))),
        andThen(d.eqz(d.and(d.get('k1'), d.i32(0x1F8000))), d.call('isPseudoLegal', d.get('k1')))), [
        d.set('triedK1', d.get('k1')),
        h.st32A(M.moveBuf, d.add(d.get('base'), d.get('qLen')), d.get('k1')),
        h.st32A(M.scoreBuf, d.add(d.get('base'), d.get('qLen')), d.i32(40000000)),
        d.set('qLen', d.add(d.get('qLen'), d.i32(1)))
      ]),
      d.if_(andThen(d.and(d.ne(d.get('k2'), d.i32(0)), d.and(d.and(d.ne(d.get('k2'), d.get('triedTT')), d.ne(d.get('k2'), d.get('triedK1'))), d.ne(d.get('k2'), d.get('excludedMove')))),
        andThen(d.eqz(d.and(d.get('k2'), d.i32(0x1F8000))), d.call('isPseudoLegal', d.get('k2')))), [
        d.set('triedK2', d.get('k2')),
        h.st32A(M.moveBuf, d.add(d.get('base'), d.get('qLen')), d.get('k2')),
        h.st32A(M.scoreBuf, d.add(d.get('base'), d.get('qLen')), d.i32(35000000)),
        d.set('qLen', d.add(d.get('qLen'), d.i32(1)))
      ]),
      d.if_(andThen(d.and(d.ne(d.get('cm'), d.i32(0)), d.and(d.and(d.ne(d.get('cm'), d.get('triedTT')), d.ne(d.get('cm'), d.get('excludedMove'))),
        d.and(d.ne(d.get('cm'), d.get('triedK1')), d.ne(d.get('cm'), d.get('triedK2'))))),
        andThen(d.eqz(d.and(d.get('cm'), d.i32(0x1F8000))), d.call('isPseudoLegal', d.get('cm')))), [
        d.set('triedCM', d.get('cm')),
        h.st32A(M.moveBuf, d.add(d.get('base'), d.get('qLen')), d.get('cm')),
        h.st32A(M.scoreBuf, d.add(d.get('base'), d.get('qLen')), d.i32(30000000)),
        d.set('qLen', d.add(d.get('qLen'), d.i32(1)))
      ]),

      d.set('qPhase', d.i32(0)),
      d.set('qIdx', d.i32(0)),
      d.set('qPosEnd', d.i32(0)),
      d.set('qAnyNeg', d.i32(0)),
      d.set('fastCheckOnly', d.i32(0)),
      d.if_(d.eqz(d.get('qLen')), [
        d.set('qPhase', d.i32(1)),
        d.set('qLen', d.call('generateQuietMoves', d.get('ply'))),
        ...filterEvasionList('qLen','inCheck',d.get('ply')),
        d.set('fastCheckOnly', d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))),
          d.and(d.ge(d.get('legalMoves'), d.i32(1)), d.or(d.get('canFutility'), d.ge(d.get('legalMoves'), d.get('lmpLimit')))))),
        d.if_(d.and(d.eqz(d.get('fastCheckOnly')), d.gt(d.get('qLen'), d.i32(0))), [
          d.set('qPack', d.call('scoreQuietMoves', d.get('ply'), d.get('qLen'), d.get('contBase'))),
          d.set('qPosEnd', d.and(d.get('qPack'), d.i32(0xFFFF))),
          d.set('qAnyNeg', d.shru(d.get('qPack'), d.i32(16)))
        ])
      ]),

      d.blockL('qDone', [
        d.loopL('qLp', [
          d.if_(d.ge(d.get('qIdx'), d.get('qLen')), [
            d.brIfL('qDone', d.eq(d.get('qPhase'), d.i32(1))),
            d.set('qPhase', d.i32(1)),
            d.set('qLen', d.call('generateQuietMoves', d.get('ply'))),
        ...filterEvasionList('qLen','inCheck',d.get('ply')),
            d.brIfL('qDone', d.eqz(d.get('qLen'))),
            d.set('fastCheckOnly', d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))),
              d.and(d.ge(d.get('legalMoves'), d.i32(1)), d.or(d.get('canFutility'), d.ge(d.get('legalMoves'), d.get('lmpLimit')))))),
            d.if_(d.eqz(d.get('fastCheckOnly')), [
              d.set('qPack', d.call('scoreQuietMoves', d.get('ply'), d.get('qLen'), d.get('contBase'))),
              d.set('qPosEnd', d.and(d.get('qPack'), d.i32(0xFFFF))),
              d.set('qAnyNeg', d.shru(d.get('qPack'), d.i32(16)))
            ]),
            d.set('qIdx', d.i32(0))
          ]),
          d.if_(d.and(d.and(d.eqz(d.get('fastCheckOnly')), d.eq(d.get('qPhase'), d.i32(1))),
            d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))),
              d.and(d.ge(d.get('legalMoves'), d.i32(1)), d.or(d.get('canFutility'), d.ge(d.get('legalMoves'), d.get('lmpLimit')))))), [
            d.set('fastCheckOnly', d.i32(1))
          ]),

          d.set('mPtr', h.addr4(M.moveBuf, d.add(d.get('base'), d.get('qIdx')))),
          d.if_(d.or(
            d.or(d.eqz(d.get('qPhase')), d.ne(d.get('fastCheckOnly'), d.i32(0))),
            d.or(d.lt(d.get('qIdx'), d.get('qPosEnd')), d.or(d.eqz(d.get('qAnyNeg')), d.ge(d.add(d.get('qIdx'), d.i32(1)), d.get('qLen'))))
          ), [
            d.set('m', d.ld32(d.get('mPtr'), 0)),
            d.set('sc', d.ld32(d.get('mPtr'), 0x10000))
          ], [
            d.set('sc', d.ld32(d.get('mPtr'), 0x10000)),
            d.if_(d.lt(d.get('sc'), d.i32(0)), [
              d.set('m', d.call('pickNextMove', d.get('ply'), d.get('qIdx'), d.get('qLen'))),
              d.set('sc', d.ld32(d.get('mPtr'), 0x10000))
            ], [
              d.set('m', d.ld32(d.get('mPtr'), 0))
            ])
          ]),
          d.set('qIdx', d.add(d.get('qIdx'), d.i32(1))),

          d.blockL('qNext', [
            d.brIfL('qNext', d.eq(d.get('m'), d.get('excludedMove'))),
            d.brIfL('qNext', d.and(d.eq(d.get('qPhase'), d.i32(1)),
              d.or(d.or(d.eq(d.get('m'), d.get('triedTT')), d.eq(d.get('m'), d.get('triedK1'))),
                d.or(d.eq(d.get('m'), d.get('triedK2')), d.eq(d.get('m'), d.get('triedCM')))))),

            d.set('flags', d.and(d.shru(d.get('m'), d.i32(21)), d.i32(15))),
            d.set('preCheck',d.i32(-1)),
            d.if_(d.and(d.ne(d.get('fastCheckOnly'),d.i32(0)),d.eqz(d.and(d.get('flags'),d.i32(14)))),[
              d.set('preCheck',d.call('quietGivesCheckBeforeMake',d.get('m'))),
              d.brIfL('qNext',d.eqz(d.get('preCheck')))
            ]),

            d.set('toSq', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
            d.set('hCur', d.ifVal(
              d.or(d.eqz(d.get('qPhase')), d.ne(d.get('fastCheckOnly'), d.i32(0))),
              T_I32,
              d.add(
                h.ld32A(M.historyTable, d.add(d.get('sIdxCur'), d.or(d.shl(d.and(d.get('m'), d.i32(63)), d.i32(6)), d.get('toSq')))),
                d.ifVal(d.ge(d.get('contBase'), d.i32(0)), T_I32, h.ld16sA(M.contHist, contIdxExpr(d.get('m'), d.get('toSq'))), d.i32(0))
              ),
              d.sub(d.get('sc'),
                d.ifVal(d.ne(d.and(d.get('flags'), d.i32(12)), d.i32(0)), T_I32, d.i32(6000), d.i32(0)))
            )),

            d.if_(d.and(d.and(d.eq(d.get('qPhase'),d.i32(1)),d.ge(d.get('legalMoves'),d.i32(1))),
              d.and(d.and(d.gt(d.get('histPruneThresh'),d.i32(-900000)),d.lt(d.get('hCur'),d.get('histPruneThresh'))),
                d.eqz(d.and(d.get('flags'),d.i32(14))))),[
              d.if_(d.lt(d.get('preCheck'),d.i32(0)),[
                d.set('preCheck',d.call('quietGivesCheckBeforeMake',d.get('m')))
              ]),
              d.brIfL('qNext',d.eqz(d.get('preCheck')))
            ]),
            d.set('preRed', d.i32(0)),
            d.if_(d.and(d.eqz(d.get('excludedMove')),d.and(d.ge(d.get('legalMoves'), d.i32(1)), d.and(d.eqz(d.get('inCheck')), d.eqz(d.and(d.get('flags'), d.i32(14)))))), [
              d.if_(d.and(d.ne(d.get('preCheck'), d.i32(1)), d.or(d.get('canFutility'), d.ge(d.get('legalMoves'), d.get('lmpLimit')))), [
                d.if_(d.lt(d.get('preCheck'),d.i32(0)),[
                  d.set('preCheck',d.call('quietGivesCheckBeforeMake',d.get('m')))
                ]),
                d.brIfL('qNext',d.eqz(d.get('preCheck')))
              ]),
              d.if_(d.and(d.and(d.ge(d.get('depth'), d.i32(2)), d.ge(d.get('legalMoves'), d.i32(2))), d.ne(d.get('preCheck'), d.i32(1))), [
                d.if_(d.or(d.gt(d.get('depth'), d.i32(2)), d.or(d.ge(d.get('legalMoves'), d.i32(3)),
                  d.and(d.eqz(d.get('isPV')), d.or(d.eqz(d.get('improving')), d.lt(d.get('hCur'), d.i32(2048)))))), [
                  d.set('preRed', d.ifVal(d.eq(d.get('depth'), d.i32(2)), T_I32, d.i32(1),
                    h.ld8uA(M.LMR_TABLE, d.or(d.shl(d.min32(d.get('depth'), d.i32(31)), d.i32(6)), d.min32(d.add(d.get('legalMoves'), d.i32(1)), d.i32(63)))))),
                  d.if_(d.and(d.eqz(d.get('isPV')), d.ge(d.get('legalMoves'), d.i32(3))), [d.set('preRed', d.add(d.get('preRed'), d.i32(1)))]),
                  d.if_(d.and(d.eqz(d.get('improving')), d.ge(d.get('legalMoves'), d.i32(4))), [d.set('preRed', d.add(d.get('preRed'), d.i32(1)))]),
                  d.if_(d.and(d.eqz(d.get('isPV')), d.ne(d.get('cutNode'), d.i32(0))), [d.set('preRed', d.add(d.get('preRed'), d.i32(1)))]),
                  d.if_(d.or(d.eq(d.get('m'), d.get('k1')), d.eq(d.get('m'), d.get('k2'))), [d.set('preRed', d.max32(d.i32(0), d.sub(d.get('preRed'), d.i32(1))))]),
                  d.if_(d.gt(d.get('hCur'), d.i32(4096)), [d.set('preRed', d.max32(d.i32(0), d.sub(d.get('preRed'), d.i32(1))))],
                    [d.if_(d.lt(d.get('hCur'), d.i32(-4096)), [d.set('preRed', d.add(d.get('preRed'), d.i32(1)))])]),
                  d.if_(d.and(d.and(d.ge(d.get('depth'), d.i32(8)), d.ge(d.get('legalMoves'), d.i32(4))),
                    d.and(d.and(d.eqz(d.get('isPV')), d.le(d.get('hCur'), d.i32(0))),
                      d.and(d.ne(d.get('m'), d.get('k1')), d.ne(d.get('m'), d.get('k2'))))), [
                    d.set('preRed', d.add(d.get('preRed'), d.i32(2)))
                  ]),
                  d.if_(d.ge(d.get('preRed'), d.get('depth')), [d.set('preRed', d.sub(d.get('depth'), d.i32(1)))]),
                  d.if_(d.lt(d.get('preRed'), d.i32(0)), [d.set('preRed', d.i32(0))]),
                  d.set('lmrDepthPre', d.sub(d.sub(d.get('depth'), d.i32(1)), d.get('preRed'))),
                  d.if_(d.and(d.and(d.eqz(d.get('isPV')), d.le(d.get('lmrDepthPre'), d.i32(2))),
                    d.and(d.lt(d.abs32(d.get('alpha')), d.i32(MATE_BOUND)),
                      d.le(d.add(d.add(d.get('staticEval'), d.i32(135)), d.mul(d.i32(100), d.get('lmrDepthPre'))), d.get('alpha')))), [
                    d.if_(d.eq(d.get('preCheck'), d.i32(-1)), [
                      d.set('preCheck', d.ifVal(d.call('quietGivesCheckBeforeMake', d.get('m')), T_I32, d.i32(1), d.i32(0)))
                    ]),
                    d.brIfL('qNext', d.eqz(d.get('preCheck')))
                  ])
                ])
              ])
            ]),

            d.brIfL('qNext', d.eqz(d.call('makeMove', d.get('m'), d.get('ply'), d.get('inCheck')))),
            d.set('legalMoves', d.add(d.get('legalMoves'), d.i32(1))),
            ...(cacheChecks ? [d.if_(d.ge(d.get('preCheck'),d.i32(0)),[
              h.st32A(M.checkStack,d.add(d.get('ply'),d.i32(1)),d.get('preCheck'))
            ])] : []),

            d.set('givesCheck', d.ifVal(
              d.ge(d.get('preCheck'), d.i32(0)),
              T_I32,
              d.eq(d.get('preCheck'), d.i32(1)),
              d.ifVal(d.or(d.get('canFutility'), d.or(d.ge(d.get('legalMoves'), d.i32(2)), d.gt(d.get('legalMoves'), d.get('lmpLimit')))),
                T_I32, checkChild(d.add(d.get('ply'),d.i32(1))), d.i32(0))
            )),

            d.if_(d.and(d.or(d.get('canFutility'), d.gt(d.get('legalMoves'), d.get('lmpLimit'))),
              d.and(d.gt(d.get('legalMoves'), d.i32(1)), d.eqz(d.get('givesCheck')))), [
              d.call('unmakeMove', d.get('m'), d.get('ply')),
              d.brL('qNext')
            ]),

            // Selective passed 7th-rank (or endgame 6th-rank) pawn push extension
            d.set('ext', d.i32(0)),
            d.if_(d.and(d.lt(d.get('ply'), d.i32(16)), d.eq(d.and(d.shru(d.get('m'), d.i32(12)), d.i32(7)), d.i32(1))), [
              d.set('destRank', d.shr(d.get('toSq'), d.i32(3))),
              d.if_(d.or(
                d.and(d.and(d.eq(d.gget('side'), d.i32(-1)), d.or(d.ge(d.get('destRank'), d.i32(6)), d.and(d.eq(d.get('destRank'), d.i32(5)), d.le(d.gget('incPhase'), d.i32(6))))),
                  d.i64_eqz(d.i64_and(d.gget('bPawns'), h.ld64A(M.PASSED_W, d.get('toSq'))))),
                d.and(d.and(d.eq(d.gget('side'), d.i32(1)), d.or(d.le(d.get('destRank'), d.i32(1)), d.and(d.eq(d.get('destRank'), d.i32(2)), d.le(d.gget('incPhase'), d.i32(6))))),
                  d.i64_eqz(d.i64_and(d.gget('wPawns'), h.ld64A(M.PASSED_B, d.get('toSq')))))
              ), [d.set('ext', d.i32(1))])
            ]),

            d.if_(d.eq(d.get('legalMoves'), d.i32(1)), [
              d.set('score', d.neg(d.call('alphaBeta', d.add(d.sub(d.get('depth'), d.i32(1)), d.get('ext')),
                d.neg(d.get('beta')), d.neg(d.get('alpha')), d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'),
                d.ifVal(d.get('isPV'), T_I32, d.i32(0), d.xor(d.get('cutNode'), d.i32(1))), d.i32(0))))
            ], [
              d.set('reduction', d.i32(0)),
              d.if_(d.and(
                d.and(d.eqz(d.get('excludedMove')),d.and(d.ge(d.get('depth'), d.i32(2)), d.ge(d.get('legalMoves'), d.i32(2)))),
                d.and(d.and(d.eqz(d.get('inCheck')), d.and(d.eqz(d.get('givesCheck')), d.eqz(d.get('ext')))),
                  d.or(d.gt(d.get('depth'), d.i32(2)), d.or(d.ge(d.get('legalMoves'), d.i32(3)),
                    d.and(d.eqz(d.get('isPV')), d.or(d.eqz(d.get('improving')), d.lt(d.get('hCur'), d.i32(2048)))))))
              ), [
                d.if_(d.or(d.gt(d.get('preRed'), d.i32(0)), d.eqz(d.and(d.get('flags'), d.i32(14)))), [
                  d.set('reduction', d.get('preRed'))
                ], [
                  d.set('reduction', d.ifVal(d.eq(d.get('depth'), d.i32(2)), T_I32, d.i32(1),
                    h.ld8uA(M.LMR_TABLE, d.or(d.shl(d.min32(d.get('depth'), d.i32(31)), d.i32(6)), d.min32(d.get('legalMoves'), d.i32(63)))))),
                  d.if_(d.and(d.eqz(d.get('isPV')), d.ge(d.get('legalMoves'), d.i32(4))), [d.set('reduction', d.add(d.get('reduction'), d.i32(1)))]),
                  d.if_(d.and(d.eqz(d.get('improving')), d.ge(d.get('legalMoves'), d.i32(5))), [d.set('reduction', d.add(d.get('reduction'), d.i32(1)))]),
                  d.if_(d.and(d.eqz(d.get('isPV')), d.ne(d.get('cutNode'), d.i32(0))), [d.set('reduction', d.add(d.get('reduction'), d.i32(1)))]),
                  d.if_(d.or(d.eq(d.get('m'), d.get('k1')), d.eq(d.get('m'), d.get('k2'))), [d.set('reduction', d.max32(d.i32(0), d.sub(d.get('reduction'), d.i32(1))))]),
                  d.if_(d.gt(d.get('hCur'), d.i32(4096)), [d.set('reduction', d.max32(d.i32(0), d.sub(d.get('reduction'), d.i32(1))))],
                    [d.if_(d.lt(d.get('hCur'), d.i32(-4096)), [d.set('reduction', d.add(d.get('reduction'), d.i32(1)))])]),
                  d.if_(d.ge(d.get('reduction'), d.get('depth')), [d.set('reduction', d.sub(d.get('depth'), d.i32(1)))]),
                  d.if_(d.lt(d.get('reduction'), d.i32(0)), [d.set('reduction', d.i32(0))])
                ])
              ]),
              d.set('score', d.neg(d.call('alphaBeta', d.sub(d.add(d.sub(d.get('depth'),d.i32(1)),d.get('ext')),d.get('reduction')),
                d.sub(d.neg(d.get('alpha')), d.i32(1)), d.neg(d.get('alpha')), d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'),
                d.i32(1), d.i32(0)))),
              d.if_(d.and(d.and(d.gt(d.get('reduction'), d.i32(0)), d.gt(d.get('score'), d.get('alpha'))), d.eqz(d.gget('abortSearch'))), [
                d.if_(d.get('isPV'), [
                  d.set('score', d.neg(d.call('alphaBeta', d.add(d.sub(d.get('depth'),d.i32(1)),d.get('ext')), d.neg(d.get('beta')), d.neg(d.get('alpha')),
                    d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'), d.i32(0), d.i32(0)))),
                  d.set('reduction', d.i32(-1))
                ], [
                  d.set('score', d.neg(d.call('alphaBeta', d.add(d.sub(d.get('depth'),d.i32(1)),d.get('ext')), d.sub(d.neg(d.get('alpha')), d.i32(1)), d.neg(d.get('alpha')),
                    d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'), d.xor(d.get('cutNode'), d.i32(1)), d.i32(0))))
                ])
              ]),
              d.if_(d.and(d.ge(d.get('reduction'), d.i32(0)), d.and(d.and(d.gt(d.get('score'), d.get('alpha')), d.lt(d.get('score'), d.get('beta'))), d.eqz(d.gget('abortSearch')))), [
                d.set('score', d.neg(d.call('alphaBeta', d.add(d.sub(d.get('depth'),d.i32(1)),d.get('ext')), d.neg(d.get('beta')), d.neg(d.get('alpha')),
                  d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'), d.ifVal(d.get('isPV'), T_I32, d.i32(0), d.xor(d.get('cutNode'), d.i32(1))), d.i32(0))))
              ])
            ]),

            d.call('unmakeMove', d.get('m'), d.get('ply')),
            d.if_(d.gget('abortSearch'), [d.ret(d.get('alpha'))]),

            d.if_(d.gt(d.get('score'), d.get('bestScore')), [
              d.set('bestScore', d.get('score')),
              d.set('bestMove', d.get('m')),
              d.if_(d.gt(d.get('score'), d.get('alpha')), [
                d.set('alpha', d.get('score')),
                d.if_(d.ge(d.get('alpha'), d.get('beta')), [
                  d.call('updateQuietCutoffStats', d.get('m'), d.get('ply'), d.get('depth'),
                    d.get('prevMove'), d.get('sIdxCur'), d.get('contBase'), d.get('quietBase'), d.get('quietCount')),
                  d.set('cutoff', d.i32(1)),
                  d.brL('qDone')
                ])
              ])
            ]),
            d.if_(d.lt(d.get('quietCount'), d.i32(128)), [
              h.st32A(M.quietTriedBuf, d.add(d.get('quietBase'), d.get('quietCount')), d.get('m')),
              d.set('quietCount', d.add(d.get('quietCount'), d.i32(1)))
            ])
          ]),
          d.brL('qLp')
        ])
      ])
    ]),

    // Stage 5: Deferred losing captures
    d.if_(d.and(d.eqz(d.get('cutoff')), d.gt(d.get('badCapCount'), d.i32(0))), [
      d.set('i', d.i32(0)),
      d.blockL('s5Done', [
        d.loopL('s5Lp', [
          d.brIfL('s5Done', d.ge(d.get('i'), d.get('badCapCount'))),
          d.set('m', h.ld32A(M.badCaptureMoves, d.add(d.get('base'), d.get('i')))),
          d.set('sc', h.ld32A(M.badCaptureScores, d.add(d.get('base'), d.get('i')))),
          d.set('i', d.add(d.get('i'), d.i32(1))),
          d.set('isPromo', d.ne(d.and(d.shru(d.get('m'), d.i32(18)), d.i32(7)), d.i32(0))),
          d.if_(d.and(d.ne(d.get('m'), d.get('excludedMove')), d.or(
            d.or(d.ne(d.get('excludedMove'),d.i32(0)),d.or(d.ne(d.get('inCheck'), d.i32(0)), d.ne(d.get('isPV'), d.i32(0)))),
            d.or(d.or(d.gt(d.get('depth'), d.i32(4)), d.ne(d.get('isPromo'), d.i32(0))),
              d.or(d.eqz(d.get('legalMoves')),
                d.ge(d.get('sc'), d.sub(d.i32(-50000), d.mul(d.ifVal(d.le(d.get('depth'), d.i32(2)), T_I32, d.i32(40), d.i32(95)), d.get('depth'))))))
          )), [
            d.if_(d.call('makeMove', d.get('m'), d.get('ply'), d.get('inCheck')), [
              d.set('legalMoves', d.add(d.get('legalMoves'), d.i32(1))),
              d.if_(d.eq(d.get('legalMoves'), d.i32(1)), [
                d.set('score', d.neg(d.call('alphaBeta', d.sub(d.get('depth'), d.i32(1)), d.neg(d.get('beta')), d.neg(d.get('alpha')),
                  d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'), d.ifVal(d.get('isPV'), T_I32, d.i32(0), d.xor(d.get('cutNode'), d.i32(1))), d.i32(0))))
              ], [
                d.set('score', d.neg(d.call('alphaBeta', d.sub(d.get('depth'), d.i32(1)), d.sub(d.neg(d.get('alpha')), d.i32(1)), d.neg(d.get('alpha')),
                  d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'), d.i32(1), d.i32(0)))),
                d.if_(d.and(d.and(d.gt(d.get('score'), d.get('alpha')), d.lt(d.get('score'), d.get('beta'))), d.eqz(d.gget('abortSearch'))), [
                  d.set('score', d.neg(d.call('alphaBeta', d.sub(d.get('depth'), d.i32(1)), d.neg(d.get('beta')), d.neg(d.get('alpha')),
                    d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'), d.ifVal(d.get('isPV'), T_I32, d.i32(0), d.xor(d.get('cutNode'), d.i32(1))), d.i32(0))))
                ])
              ]),
              d.call('unmakeMove', d.get('m'), d.get('ply')),
              d.if_(d.gget('abortSearch'), [d.ret(d.get('alpha'))]),
              d.if_(d.gt(d.get('score'), d.get('bestScore')), [
                d.set('bestScore', d.get('score')),
                d.set('bestMove', d.get('m')),
                d.if_(d.gt(d.get('score'), d.get('alpha')), [
                  d.set('alpha', d.get('score')),
                  d.if_(d.ge(d.get('alpha'), d.get('beta')), [
                    d.call('updateCapCutoffStats', d.get('m'), d.get('depth'), d.get('quietBase'), d.get('capTriedCount')),
                    d.brL('s5Done')
                  ])
                ])
              ]),
              d.if_(d.and(d.ge(d.get('depth'),d.i32(2)),d.lt(d.get('capTriedCount'),d.i32(128))),[
                h.st32A(M.captureTriedBuf,d.add(d.get('quietBase'),d.get('capTriedCount')),d.get('m')),
                d.set('capTriedCount',d.add(d.get('capTriedCount'),d.i32(1)))
              ])
            ])
          ]),
          d.brL('s5Lp')
        ])
      ])
    ]),

    d.if_(d.eqz(d.get('legalMoves')), [
      d.if_(d.ne(d.get('excludedMove'), d.i32(0)), [d.ret(d.i32(-INF))]),
      d.ret(d.ifVal(d.ne(d.get('inCheck'), d.i32(0)), T_I32, d.add(d.i32(-MATE_SCORE), d.get('ply')), d.i32(0)))
    ]),

    d.if_(d.eqz(d.get('excludedMove')), [
      d.call('storeTT', d.get('ttBucket'), d.get('depth'), d.get('bestScore'), d.get('bestMove'), d.get('ply'),
        d.ifVal(d.le(d.get('bestScore'), d.get('origAlpha')), T_I32, d.i32(3),
          d.ifVal(d.ge(d.get('bestScore'), d.get('beta')), T_I32, d.i32(2), d.i32(1))),
        d.ifVal(
          d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))),
            d.and(d.eqz(d.get('lazyFutility')), d.lt(d.abs32(d.get('rawStaticEval')), d.i32(32000)))),
          T_I32, d.get('rawStaticEval'), d.i32(32767))),

      // Update Correction History on quiet/non-tactical bounds
      d.if_(d.and(d.i32(correctionEnabled ? 1 : 0), d.and(
        d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))),
        d.and(d.eqz(d.get('lazyFutility')), d.and(d.lt(d.abs32(d.get('rawStaticEval')), d.i32(25000)), d.lt(d.abs32(d.get('bestScore')), d.i32(MATE_BOUND))))
      )), [
        d.set('bestCap', d.ifVal(d.ne(d.get('bestMove'), d.i32(0)), T_I32, d.and(d.shru(d.get('bestMove'), d.i32(15)), d.i32(7)), d.i32(0))),
        d.set('bestPromo', d.ifVal(d.ne(d.get('bestMove'), d.i32(0)), T_I32, d.and(d.shru(d.get('bestMove'), d.i32(18)), d.i32(7)), d.i32(0))),
        d.if_(d.and(d.eqz(d.get('bestCap')), d.eqz(d.get('bestPromo'))), [
          d.if_(d.or(
            d.and(d.gt(d.get('bestScore'), d.get('origAlpha')), d.lt(d.get('bestScore'), d.get('beta'))),
            d.or(
              d.and(d.ge(d.get('bestScore'), d.get('beta')), d.gt(d.get('bestScore'), d.get('staticEval'))),
              d.and(d.le(d.get('bestScore'), d.get('origAlpha')), d.lt(d.get('bestScore'), d.get('staticEval')))
            )
          ), [
            d.set('cTarget', d.shl(clamp32(d.sub(d.get('bestScore'), d.get('rawStaticEval')), -120, 120), d.i32(4))),
            d.set('cWeight', d.min32(d.i32(16), d.add(d.mul(d.get('depth'), d.get('depth')), d.i32(1)))),
            d.set('cIdx', h.corrIdx()),
            d.set('cOld', h.ld16sA(M.corrHist, d.get('cIdx'))),
            h.st16A(M.corrHist, d.get('cIdx'),
              d.add(d.get('cOld'), d.div(d.mul(d.sub(d.get('cTarget'), d.get('cOld')), d.get('cWeight')), d.i32(128))))
          ])
        ])
      ])
    ]),
    d.get('bestScore')
  ));

  // 16. preparePosition(rhCount, forceCache) -> rootPieceTotal
  b.addFunc('preparePosition', [['rhCount', T_I32], ['forceCache', T_I32]], T_I32, [
    ['i', T_I32], ['p', T_I32], ['s', T_I32], ['t', T_I32], ['ps', T_I32], ['ph', T_I32],
    ['totalPieces', T_I32], ['idx', T_I32], ['hKey', T_I64], ['pKey', T_I64], ['bit', T_I64]
  ], () => d.seq(
    h.st32A(M.checkStack,d.i32(0),d.i32(-1)),
    h.st32A(M.rootResume,d.i32(0),d.i32(0)),
    h.st32A(M.rootResume,d.i32(15),d.i32(0)),
    d.gset('side', h.ld32A(M.params, d.i32(0))),
    d.gset('castling', h.ld32A(M.params, d.i32(1))),
    d.gset('ep', h.ld32A(M.params, d.i32(2))),
    d.gset('halfmove', h.ld32A(M.params, d.i32(3))),
    d.gset('wk', h.ld32A(M.params, d.i32(4))),
    d.gset('bk', h.ld32A(M.params, d.i32(5))),
    d.gset('zSide', d.ld64(d.i32(M.Z_SIDE), 0)),

    d.gset('wOcc', d.i64(0n)),
    d.gset('bOcc', d.i64(0n)),
    d.gset('wPawns', d.i64(0n)),
    d.gset('bPawns', d.i64(0n)),
    d.gset('wNonPawn', d.i64(0n)),
    d.gset('bNonPawn', d.i64(0n)),
    d.gset('wKnights', d.i64(0n)),
    d.gset('wBishops', d.i64(0n)),
    d.gset('wRooks', d.i64(0n)),
    d.gset('wQueens', d.i64(0n)),
    d.gset('bKnights', d.i64(0n)),
    d.gset('bBishops', d.i64(0n)),
    d.gset('bRooks', d.i64(0n)),
    d.gset('bQueens', d.i64(0n)),
    d.gset('incMg', d.i32(0)),
    d.gset('incEg', d.i32(0)),
    d.gset('incPhase', d.i32(0)),
    d.gset('incWPhase', d.i32(0)),
    d.gset('incBPhase', d.i32(0)),
    d.gset('incWRawMat', d.i32(0)),
    d.gset('incBRawMat', d.i32(0)),
    d.set('hKey', d.i64(0n)),
    d.set('pKey', d.i64(0n)),
    d.set('totalPieces', d.i32(0)),

    d.for_('i', d.i32(0), d.lt(d.get('i'), d.i32(14)), d.add(d.get('i'), d.i32(1)),
      h.setPCnt(d.get('i'), d.i32(0))
    ),

    d.for_('i', d.i32(0), d.lt(d.get('i'), d.i32(64)), d.add(d.get('i'), d.i32(1)),
      d.set('p', h.getBoard(d.get('i'))),
      d.if_(d.ne(d.get('p'), d.i32(0)), [
        d.set('totalPieces', d.add(d.get('totalPieces'), d.i32(1))),
        d.set('hKey', d.i64_xor(d.get('hKey'), h.ld64A(M.Z_PIECE, zPieceIdx(d.get('p'), d.get('i'))))),
        d.set('s', d.ifVal(d.gt(d.get('p'), d.i32(0)), T_I32, d.i32(1), d.i32(-1))),
        d.set('t', d.abs32(d.get('p'))),
        d.set('ps', d.ifVal(d.gt(d.get('s'), d.i32(0)), T_I32, d.get('i'), d.xor(d.get('i'), d.i32(56)))),
        d.gset('incMg', d.add(d.gget('incMg'), d.mul(d.get('s'), d.add(h.ld32A(M.MG_VAL, d.get('t')), h.ld32A(M.MG_PST, d.add(d.shl(d.get('t'), d.i32(6)), d.get('ps'))))))),
        d.gset('incEg', d.add(d.gget('incEg'), d.mul(d.get('s'), d.add(h.ld32A(M.EG_VAL, d.get('t')), h.ld32A(M.EG_PST, d.add(d.shl(d.get('t'), d.i32(6)), d.get('ps'))))))),
        d.set('ph', h.ld32A(M.PHASE_INC, d.get('t'))),
        d.gset('incPhase', d.add(d.gget('incPhase'), d.get('ph'))),
        d.set('bit', d.bit64(d.get('i'))),
        d.if_(d.gt(d.get('s'), d.i32(0)), [
          d.gset('wOcc', d.i64_or(d.gget('wOcc'), d.get('bit'))),
          h.incPCnt(d.get('t'), d.i32(1)),
          d.if_(d.eq(d.get('t'), d.i32(1)), [
            d.gset('wPawns', d.i64_or(d.gget('wPawns'), d.get('bit'))),
            d.gset('incWRawMat', d.add(d.gget('incWRawMat'), d.i32(100))),
            d.set('pKey', d.i64_xor(d.get('pKey'), h.ld64A(M.Z_PIECE, zPieceIdx(d.i32(1), d.get('i')))))
          ], [
            d.if_(d.lt(d.get('t'), d.i32(6)), [
              d.gset('wNonPawn', d.i64_or(d.gget('wNonPawn'), d.get('bit'))),
              d.gset('incWPhase', d.add(d.gget('incWPhase'), d.get('ph'))),
              d.gset('incWRawMat', d.add(d.gget('incWRawMat'), h.ld32A(M.MG_VAL, d.get('t')))),
              d.if_(d.eq(d.get('t'), d.i32(2)), [d.gset('wKnights', d.i64_or(d.gget('wKnights'), d.get('bit')))],
                [d.if_(d.eq(d.get('t'), d.i32(3)), [d.gset('wBishops', d.i64_or(d.gget('wBishops'), d.get('bit')))],
                  [d.if_(d.eq(d.get('t'), d.i32(4)), [d.gset('wRooks', d.i64_or(d.gget('wRooks'), d.get('bit')))],
                    [d.gset('wQueens', d.i64_or(d.gget('wQueens'), d.get('bit')))])])])
            ])
          ])
        ], [
          d.gset('bOcc', d.i64_or(d.gget('bOcc'), d.get('bit'))),
          h.incPCnt(d.add(d.i32(7), d.get('t')), d.i32(1)),
          d.if_(d.eq(d.get('t'), d.i32(1)), [
            d.gset('bPawns', d.i64_or(d.gget('bPawns'), d.get('bit'))),
            d.gset('incBRawMat', d.add(d.gget('incBRawMat'), d.i32(100))),
            d.set('pKey', d.i64_xor(d.get('pKey'), h.ld64A(M.Z_PIECE, zPieceIdx(d.i32(-1), d.get('i')))))
          ], [
            d.if_(d.lt(d.get('t'), d.i32(6)), [
              d.gset('bNonPawn', d.i64_or(d.gget('bNonPawn'), d.get('bit'))),
              d.gset('incBPhase', d.add(d.gget('incBPhase'), d.get('ph'))),
              d.gset('incBRawMat', d.add(d.gget('incBRawMat'), h.ld32A(M.MG_VAL, d.get('t')))),
              d.if_(d.eq(d.get('t'), d.i32(2)), [d.gset('bKnights', d.i64_or(d.gget('bKnights'), d.get('bit')))],
                [d.if_(d.eq(d.get('t'), d.i32(3)), [d.gset('bBishops', d.i64_or(d.gget('bBishops'), d.get('bit')))],
                  [d.if_(d.eq(d.get('t'), d.i32(4)), [d.gset('bRooks', d.i64_or(d.gget('bRooks'), d.get('bit')))],
                    [d.gset('bQueens', d.i64_or(d.gget('bQueens'), d.get('bit')))])])])
            ])
          ])
        ])
      ])
    ),

    d.set('hKey', d.i64_xor(d.get('hKey'), d.i64_xor(h.ld64A(M.Z_CASTLE, d.gget('castling')), h.ld64A(M.Z_EP, d.add(d.gget('ep'), d.i32(1)))))),
    d.if_(d.eq(d.gget('side'), d.i32(-1)), [d.set('hKey', d.i64_xor(d.get('hKey'), d.gget('zSide')))]),
    d.gset('hash', d.get('hKey')),
    d.gset('pawnHash', d.get('pKey')),

    d.gset('evalCacheEnabled', d.ifVal(d.ne(d.get('forceCache'), d.i32(0)), T_I32, d.i32(1),
      d.and(d.ge(d.get('totalPieces'), d.i32(12)), d.le(d.get('totalPieces'), d.i32(30))))),

    d.gset('exactRepetition', h.ld32A(M.params, d.i32(9))),
    d.gset('nullPly', d.i32(-1)),
    d.gset('rootHistLen', d.get('rhCount')),
    d.if_(d.ge(d.get('rhCount'), d.i32(8)), [
      d.memoryClear(M.rootHistHashValid, 2048),
      d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('rhCount')), d.add(d.get('i'), d.i32(1)),
        d.set('pKey', h.ld64A(M.rootHistHash, d.get('i'))),
        d.set('idx', h.hashMix32(d.get('pKey'), 2047)),
        d.whileL('rhDone', 'rhLp', h.ld8uA(M.rootHistHashValid, d.get('idx')),
          d.if_(d.i64_eq(h.ld64A(M.rootHistHashMap, d.get('idx')), d.get('pKey')), [
            d.set('idx', d.i32(-1)),
            d.brL('rhDone')
          ]),
          d.set('idx', d.and(d.add(d.get('idx'), d.i32(1)), d.i32(2047)))
        ),
        d.if_(d.ge(d.get('idx'), d.i32(0)), [
          h.st8A(M.rootHistHashValid, d.get('idx'), d.ifVal(d.gget('exactRepetition'), T_I32,
            h.ld8uA(M.rootHistCounts, d.get('i')), d.i32(1))),
          h.st64A(M.rootHistHashMap, d.get('idx'), d.get('pKey'))
        ])
      )
    ]),
    d.get('totalPieces')
  ), true);

  // 17. prepareSearch() -> rootLen
  b.addFunc('prepareSearch', [], T_I32, [
    ['rootCount', T_I32], ['rootInCheck', T_I32], ['rLen', T_I32], ['i', T_I32], ['m', T_I32],
    ['historyWord', T_I64], ['historySigns', T_I64]
  ], () => d.seq(
    d.gset('evalCacheEnabled', d.i32(1)),
    d.gset('rootSide', d.gget('side')),
    d.gset('nodeCount', d.i32(0)),
    d.gset('abortSearch', d.i32(0)),
    d.set('rootCount', d.call('generatePseudoMoves', d.i32(0), d.i32(0))),
    d.if_(d.eqz(d.get('rootCount')), [
      d.gset('rootLen', d.i32(0)),
      d.ret(d.i32(0))
    ]),
    d.set('rootInCheck', d.call('isSquareAttacked', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk')), d.neg(d.gget('side')))),
    ...filterEvasionList('rootCount','rootInCheck',d.i32(0)),
    d.set('rLen', d.i32(0)),
    d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('rootCount')), d.add(d.get('i'), d.i32(1)),
      d.set('m', h.ld32A(M.moveBuf, d.get('i'))),
      d.if_(d.call('makeMove', d.get('m'), d.i32(0), d.get('rootInCheck')), [
        d.call('unmakeMove', d.get('m'), d.i32(0)),
        h.st32A(M.rootMoveBuf, d.get('rLen'), d.get('m')),
        d.set('rLen', d.add(d.get('rLen'), d.i32(1)))
      ])
    ),
    d.gset('rootLen', d.get('rLen')),
    d.if_(d.le(d.get('rLen'), d.i32(1)), [d.ret(d.get('rLen'))]),

    d.gset('searchAge', d.and(d.add(d.gget('searchAge'), d.i32(1)), d.i32(0xFFFF))),
    d.if_(d.eqz(d.gget('searchAge')), [
      d.for_('i', d.i32(0), d.lt(d.get('i'), d.i32(M.TT_SIZE)), d.add(d.get('i'), d.i32(1)),
        d.st8(h.addr16(M.ttTable, d.get('i')), d.i32(0), 13)
      ),
      d.gset('searchAge', d.i32(1))
    ]),
    d.memoryClear(M.killer1, 64 * 4),
    d.memoryClear(M.killer2, 64 * 4),
    d.for_('i', d.i32(0), d.lt(d.get('i'), d.i32(8192)), d.add(d.get('i'), d.i32(1)),
      h.st32A(M.historyTable, d.get('i'), d.div(h.ld32A(M.historyTable, d.get('i')), d.i32(4)))
    ),
    d.for_('i', d.i32(0), d.lt(d.get('i'), d.i32(M.CONT_ENTRIES / 4)), d.add(d.get('i'), d.i32(1)),
      d.set('historyWord', h.ld64A(M.contHist, d.get('i'))),
      d.set('historySigns', d.i64_and(d.get('historyWord'), d.i64(BigInt.asIntN(64, 0x8000800080008000n)))),
      h.st64A(M.contHist, d.get('i'), d.i64_or(
        d.i64_and(d.i64_shru(d.get('historyWord'), d.i64(2n)), d.i64(0x3fff3fff3fff3fffn)),
        d.i64_or(d.get('historySigns'), d.i64_shru(d.get('historySigns'), d.i64(1n)))
      ))
    ),
    d.for_('i', d.i32(0), d.lt(d.get('i'), d.i32(4608 / 4)), d.add(d.get('i'), d.i32(1)),
      d.set('historyWord', h.ld64A(M.captureHist, d.get('i'))),
      d.set('historySigns', d.i64_and(d.get('historyWord'), d.i64(BigInt.asIntN(64, 0x8000800080008000n)))),
      h.st64A(M.captureHist, d.get('i'), d.i64_or(
        d.i64_and(d.i64_shru(d.get('historyWord'), d.i64(2n)), d.i64(0x3fff3fff3fff3fffn)),
        d.i64_or(d.get('historySigns'), d.i64_shru(d.get('historySigns'), d.i64(1n)))
      ))
    ),
    h.st64A(M.repPathHash, d.i32(0), d.gget('hash')),
    d.get('rLen')
  ), true);

  // 18. orderRootMoves(phase)
  b.addFunc('orderRootMoves', [['phase', T_I32]], T_VOID, [
    ['rLen', T_I32], ['rootCp', T_I32], ['rootSideIdx', T_I32],
    ['ttBucket', T_I32], ['ttPtr', T_I32], ['ttPtr2', T_I32], ['ttTag', T_I32],
    ['ttHit', T_I32], ['w2', T_I32], ['fl2', T_I32], ['ttWord2', T_I32], ['flag', T_I32], ['ttM', T_I32],
    ['i', T_I32], ['j', T_I32], ['m', T_I32], ['from', T_I32], ['to', T_I32], ['piece', T_I32],
    ['cap', T_I32], ['promo', T_I32], ['flags', T_I32], ['s', T_I32], ['pf', T_I32], ['pt', T_I32],
    ['placed', T_I32], ['dMg', T_I32], ['dEg', T_I32], ['us', T_I32]
  ], () => d.seq(
    d.set('rLen', d.gget('rootLen')),
    d.set('rootCp', d.min32(d.get('phase'), d.i32(24))),
    d.set('us', d.gget('side')),
    d.set('rootSideIdx', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(0), d.i32(4096))),
    emitTTProbe(),
    d.set('ttM', d.ifVal(d.get('ttHit'), T_I32, d.ld32(d.get('ttPtr'), 4), d.i32(0))),

    d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('rLen')), d.add(d.get('i'), d.i32(1)),
      d.set('m', h.ld32A(M.rootMoveBuf, d.get('i'))),
      d.if_(d.eq(d.get('m'), d.get('ttM')), [
        h.st32A(M.rootScoreBuf, d.get('i'), d.i32(100000000))
      ], [
        d.set('from', d.and(d.get('m'), d.i32(63))),
        d.set('to', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
        d.set('piece', d.and(d.shru(d.get('m'), d.i32(12)), d.i32(7))),
        d.set('cap', d.and(d.shru(d.get('m'), d.i32(15)), d.i32(7))),
        d.set('promo', d.and(d.shru(d.get('m'), d.i32(18)), d.i32(7))),
        d.set('flags', d.and(d.shru(d.get('m'), d.i32(21)), d.i32(15))),
        d.set('s', d.i32(0)),
        d.if_(d.or(d.ne(d.get('cap'), d.i32(0)), d.ne(d.get('promo'), d.i32(0))), [
          d.set('s', d.add(d.shl(d.call('seeCapture', d.get('m')), d.i32(2)), d.i32(200000))),
          d.if_(d.and(d.gt(d.get('cap'), d.i32(0)), d.le(d.get('cap'), d.i32(5))), [
            d.set('s', d.add(d.get('s'), d.shr(h.ld16sA(M.captureHist, capHistIdxExpr(d.get('us'), d.get('piece'), d.get('to'), d.get('cap'))), d.i32(3))))
          ])
        ]),
        d.if_(d.ne(d.and(d.get('flags'), d.i32(12)), d.i32(0)), [d.set('s', d.add(d.get('s'), d.i32(3000)))]),
        d.set('pf', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.get('from'), d.xor(d.get('from'), d.i32(56)))),
        d.set('pt', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.get('to'), d.xor(d.get('to'), d.i32(56)))),
        d.set('placed', d.ifVal(d.ne(d.get('promo'), d.i32(0)), T_I32, d.get('promo'), d.get('piece'))),
        d.set('dMg', d.sub(h.ld32A(M.MG_PST, d.add(d.shl(d.get('placed'), d.i32(6)), d.get('pt'))),
          h.ld32A(M.MG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('pf'))))),
        d.set('dEg', d.sub(h.ld32A(M.EG_PST, d.add(d.shl(d.get('placed'), d.i32(6)), d.get('pt'))),
          h.ld32A(M.EG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('pf'))))),
        d.set('s', d.add(d.get('s'), d.div(d.add(d.mul(d.get('dMg'), d.get('rootCp')), d.mul(d.get('dEg'), d.sub(d.i32(24), d.get('rootCp')))), d.i32(24)))),
        d.set('s', d.add(d.get('s'), d.shr(h.ld32A(M.historyTable, d.add(d.get('rootSideIdx'), d.add(d.shl(d.get('from'), d.i32(6)), d.get('to')))), d.i32(4)))),
        h.st32A(M.rootScoreBuf, d.get('i'), d.get('s'))
      ])
    ),

    d.for_('i', d.i32(1), d.lt(d.get('i'), d.get('rLen')), d.add(d.get('i'), d.i32(1)),
      d.set('m', h.ld32A(M.rootMoveBuf, d.get('i'))),
      d.set('s', h.ld32A(M.rootScoreBuf, d.get('i'))),
      d.set('j', d.sub(d.get('i'), d.i32(1))),
      d.while_(d.ifVal(d.ge(d.get('j'), d.i32(0)), T_I32, d.lt(h.ld32A(M.rootScoreBuf, d.get('j')), d.get('s')), d.i32(0)),
        h.st32A(M.rootMoveBuf, d.add(d.get('j'), d.i32(1)), h.ld32A(M.rootMoveBuf, d.get('j'))),
        h.st32A(M.rootScoreBuf, d.add(d.get('j'), d.i32(1)), h.ld32A(M.rootScoreBuf, d.get('j'))),
        d.set('j', d.sub(d.get('j'), d.i32(1)))
      ),
      h.st32A(M.rootMoveBuf, d.add(d.get('j'), d.i32(1)), d.get('m')),
      h.st32A(M.rootScoreBuf, d.add(d.get('j'), d.i32(1)), d.get('s'))
    )
  ), true);

  // Return only a depth hint from a previous exact TT result whose move
  // survived legal root generation. Never use the old score to select a move.
  b.addFunc('rootDepthHint', [], T_I32, [
    ['ttBucket', T_I32], ['ttPtr', T_I32], ['ttPtr2', T_I32], ['ttTag', T_I32],
    ['ttHit', T_I32], ['w2', T_I32], ['fl2', T_I32], ['ttWord2', T_I32], ['flag', T_I32]
  ], () => d.seq(
    emitTTProbe(),
    d.if_(d.eqz(d.get('ttHit')), [d.ret(d.i32(0))]),
    d.if_(d.ne(d.get('flag'),d.i32(1)),[d.ret(d.i32(0))]),
    d.if_(d.ne(d.ld32(d.get('ttPtr'),4),h.ld32A(M.rootMoveBuf,d.i32(0))),[d.ret(d.i32(0))]),
    d.max32(d.i32(0),d.shr(d.shl(d.get('ttWord2'),d.i32(24)),d.i32(24)))
  ), true);

  // 19. searchDepth(depth, alpha, beta, hardLimit) -> abortFlag
  b.addFunc('searchDepth', [
    ['depth', T_I32], ['alpha', T_I32], ['beta', T_I32], ['hardLimit', T_I32], ['resume', T_I32]
  ], T_I32, [
    ['rLen', T_I32], ['curAlpha', T_I32], ['bestSc', T_I32], ['secSc', T_I32], ['bestM', T_I32],
    ['i', T_I32], ['m', T_I32], ['sc', T_I32], ['bIdx', T_I32], ['ri', T_I32], ['reduceRootMoves', T_I32],
    ['replyDepth', T_I32], ['reduction', T_I32], ['rootInCheck', T_I32], ['rankRoot', T_I32],
    ['leaderSc', T_I32], ['nodesBeforeRoot', T_I32], ['effortRank', T_I32]
  ], () => d.seq(
    d.gset('hardNodeLimit', d.get('hardLimit')),
    d.gset('abortSearch', d.i32(0)),
    d.set('rLen', d.gget('rootLen')),
    d.set('reduceRootMoves', h.ld32A(M.params, d.i32(11))),
    d.set('rankRoot', h.ld32A(M.params, d.i32(12))),
    d.set('rootInCheck', d.call('isSquareAttacked',
      d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk')), d.neg(d.gget('side')))),
    d.set('replyDepth', d.sub(d.get('depth'), d.i32(1))),
    d.set('curAlpha', d.get('alpha')),
    d.set('bestSc', d.i32(-INF)),
    d.set('secSc', d.i32(-INF)),
    d.set('leaderSc', d.i32(-INF)),
    d.set('bestM', h.ld32A(M.rootMoveBuf, d.i32(0))),

    d.set('i', d.i32(0)),
    // Only resume a stopped sweep with identical root, search window and
    // reduction settings. Its completed siblings need not be searched twice.
    d.if_([
      d.ne(d.get('resume'),d.i32(0)),
      h.ld32A(M.rootResume,d.i32(0)),
      d.eq(h.ld32A(M.rootResume,d.i32(1)),d.get('depth')),
      d.eq(h.ld32A(M.rootResume,d.i32(2)),d.get('alpha')),
      d.eq(h.ld32A(M.rootResume,d.i32(3)),d.get('beta')),
      d.eq(h.ld32A(M.rootResume,d.i32(10)),d.get('reduceRootMoves')),
      d.eq(h.ld32A(M.rootResume,d.i32(11)),d.get('rankRoot')),
      d.eq(h.ld32A(M.rootResume,d.i32(12)),h.ld32A(M.params,d.i32(14))),
      d.eq(h.ld32A(M.rootResume,d.i32(13)),d.get('rLen')),
      d.eq(h.ld32A(M.rootResume,d.i32(14)),d.gget('searchAge')),
      d.lt(h.ld32A(M.rootResume,d.i32(4)),d.get('rLen'))
    ].reduce((a,b)=>d.and(a,b)), [
      ...['i','curAlpha','bestSc','secSc','bestM','leaderSc'].map((name,i)=>
        d.set(name,h.ld32A(M.rootResume,d.i32(i+4)))),
      h.st32A(M.rootResume,d.i32(15),d.add(h.ld32A(M.rootResume,d.i32(15)),d.get('i')))
    ]),
    h.st32A(M.rootResume,d.i32(0),d.i32(0)),
    d.blockL('sdDone', [
      d.loopL('sdLp', [
        d.brIfL('sdDone', d.ge(d.get('i'), d.get('rLen'))),
        d.set('m', h.ld32A(M.rootMoveBuf, d.get('i'))),
        d.set('nodesBeforeRoot', d.gget('nodeCount')),
        d.drop(d.call('makeMove', d.get('m'), d.i32(0), d.i32(1))),
        d.if_(d.eqz(d.get('i')), [
          d.set('sc', d.neg(d.call('alphaBeta', d.sub(d.get('depth'), d.i32(1)), d.neg(d.get('beta')), d.neg(d.get('curAlpha')), d.i32(1), d.i32(1), d.get('m'), d.i32(0), d.i32(0))))
        ], [
          d.set('reduction', d.i32(0)),
          d.if_(andThen(
            d.and(d.and(d.get('reduceRootMoves'), d.eqz(d.get('rootInCheck'))),
              d.and(d.and(d.ge(d.get('depth'), d.i32(9)), d.ge(d.get('i'), d.max32(d.i32(2), h.ld32A(M.params, d.i32(14))))),
                d.eqz(d.and(d.get('m'), d.i32(0x1f8000))))),
            d.eqz(checkChild(d.i32(1)))),
            [d.set('reduction', d.min32(d.i32(4), d.shr(d.sub(d.get('depth'), d.i32(5)), d.i32(1))))]),
          d.set('sc', d.neg(d.call('alphaBeta', d.sub(d.get('replyDepth'), d.get('reduction')), d.sub(d.neg(d.get('curAlpha')), d.i32(1)), d.neg(d.get('curAlpha')), d.i32(1), d.i32(1), d.get('m'), d.i32(1), d.i32(0)))),
          d.if_(d.and(d.gt(d.get('reduction'), d.i32(0)),
            d.and(d.gt(d.get('sc'), d.get('curAlpha')), d.eqz(d.gget('abortSearch')))), [
            d.set('sc', d.neg(d.call('alphaBeta', d.get('replyDepth'), d.sub(d.neg(d.get('curAlpha')), d.i32(1)), d.neg(d.get('curAlpha')), d.i32(1), d.i32(1), d.get('m'), d.i32(1), d.i32(0))))
          ]),
          d.if_(d.and(d.and(d.gt(d.get('sc'), d.get('curAlpha')), d.lt(d.get('sc'), d.get('beta'))), d.eqz(d.gget('abortSearch'))), [
            d.set('sc', d.neg(d.call('alphaBeta', d.sub(d.get('depth'), d.i32(1)), d.neg(d.get('beta')), d.neg(d.get('curAlpha')), d.i32(1), d.i32(1), d.get('m'), d.i32(0), d.i32(0))))
          ])
        ]),
        d.call('unmakeMove', d.get('m'), d.i32(0)),
        d.brIfL('sdDone', d.gget('abortSearch')),
        d.if_(d.eqz(d.get('i')), [d.set('leaderSc', d.get('sc'))]),
        d.if_(d.get('rankRoot'), [
          d.set('effortRank', d.min32(d.i32(127), d.shru(d.sub(d.gget('nodeCount'), d.get('nodesBeforeRoot')), d.i32(7)))),
          h.st32A(M.rootScoreBuf, d.get('i'), d.ifVal(d.ge(d.get('rankRoot'), d.i32(2)), T_I32,
            d.add(d.shl(d.get('sc'), d.i32(7)), d.get('effortRank')), d.get('sc')))
        ]),
        d.if_(d.gt(d.get('sc'), d.get('bestSc')), [
          d.set('secSc', d.get('bestSc')),
          d.set('bestSc', d.get('sc')),
          d.set('bestM', d.get('m')),
          d.if_(d.gt(d.get('sc'), d.get('curAlpha')), [
            d.set('curAlpha', d.get('sc')),
            d.brIfL('sdDone', d.ge(d.get('curAlpha'), d.get('beta')))
          ])
        ], [
          d.if_(d.gt(d.get('sc'), d.get('secSc')), [d.set('secSc', d.get('sc'))])
        ]),
        d.set('i', d.add(d.get('i'), d.i32(1))),
        d.brL('sdLp')
      ])
    ]),

    // Aborted child is never recorded as complete. Preserve the current
    // sibling index and results only after its board has been unmade.
    d.if_(d.and(d.gget('abortSearch'),d.lt(d.get('i'),d.get('rLen'))), [
      h.st32A(M.rootResume,d.i32(0),d.i32(1)),
      ...['depth','alpha','beta','i','curAlpha','bestSc','secSc','bestM','leaderSc','reduceRootMoves','rankRoot'].map((name,i)=>
        h.st32A(M.rootResume,d.i32(i+1),d.get(name))),
      h.st32A(M.rootResume,d.i32(12),h.ld32A(M.params,d.i32(14))),
      h.st32A(M.rootResume,d.i32(13),d.get('rLen')),
      h.st32A(M.rootResume,d.i32(14),d.gget('searchAge'))
    ]),
    h.st32A(M.out, d.i32(0), d.get('bestM')),
    h.st32A(M.out, d.i32(1), d.get('bestSc')),
    h.st32A(M.out, d.i32(2), d.get('secSc')),
    h.st32A(M.out, d.i32(3), d.get('leaderSc')),
    h.st32A(M.out, d.i32(4), d.get('i')),

    d.if_(d.and(d.eqz(d.gget('abortSearch')), d.gt(d.get('bestSc'), d.get('alpha'))), [
      d.if_(d.and(d.lt(d.get('bestSc'), d.get('beta')), d.and(d.ne(d.get('rankRoot'), d.i32(0)), d.ge(d.get('i'), d.get('rLen')))), [
        d.for_('i', d.i32(1), d.lt(d.get('i'), d.get('rLen')), d.add(d.get('i'), d.i32(1)),
          d.set('m', h.ld32A(M.rootMoveBuf, d.get('i'))),
          d.set('sc', h.ld32A(M.rootScoreBuf, d.get('i'))),
          d.set('ri', d.sub(d.get('i'), d.i32(1))),
          d.while_(d.ifVal(d.ge(d.get('ri'), d.i32(0)), T_I32, d.lt(h.ld32A(M.rootScoreBuf, d.get('ri')), d.get('sc')), d.i32(0)),
            h.st32A(M.rootMoveBuf, d.add(d.get('ri'), d.i32(1)), h.ld32A(M.rootMoveBuf, d.get('ri'))),
            h.st32A(M.rootScoreBuf, d.add(d.get('ri'), d.i32(1)), h.ld32A(M.rootScoreBuf, d.get('ri'))),
            d.set('ri', d.sub(d.get('ri'), d.i32(1)))
          ),
          h.st32A(M.rootMoveBuf, d.add(d.get('ri'), d.i32(1)), d.get('m')),
          h.st32A(M.rootScoreBuf, d.add(d.get('ri'), d.i32(1)), d.get('sc'))
        )
      ]),
      d.set('bIdx', d.i32(-1)),
      d.for_('ri', d.i32(0), d.lt(d.get('ri'), d.get('rLen')), d.add(d.get('ri'), d.i32(1)),
        d.if_(d.eq(h.ld32A(M.rootMoveBuf, d.get('ri')), d.get('bestM')), [d.set('bIdx', d.get('ri'))])
      ),
      d.if_(d.gt(d.get('bIdx'), d.i32(0)), [
        d.set('sc', h.ld32A(M.rootScoreBuf, d.get('bIdx'))),
        d.for_('ri', d.get('bIdx'), d.gt(d.get('ri'), d.i32(0)), d.sub(d.get('ri'), d.i32(1)),
          h.st32A(M.rootMoveBuf, d.get('ri'), h.ld32A(M.rootMoveBuf, d.sub(d.get('ri'), d.i32(1)))),
          h.st32A(M.rootScoreBuf, d.get('ri'), h.ld32A(M.rootScoreBuf, d.sub(d.get('ri'), d.i32(1))))
        ),
        h.st32A(M.rootMoveBuf, d.i32(0), d.get('bestM')),
        h.st32A(M.rootScoreBuf, d.i32(0), d.get('sc'))
      ])
    ]),
    d.gget('abortSearch')
  ), true);

  // 20. evalCandidate(moveIdx, reviewDepth, alpha, beta, hardLimit) -> score
  b.addFunc('evalCandidate', [
    ['moveIdx', T_I32], ['reviewDepth', T_I32], ['alpha', T_I32], ['beta', T_I32], ['hardLimit', T_I32]
  ], T_I32, [['m', T_I32], ['sc', T_I32]], () => d.seq(
    h.st32A(M.rootResume,d.i32(0),d.i32(0)),
    d.gset('hardNodeLimit', d.get('hardLimit')),
    d.gset('abortSearch', d.i32(0)),
    d.set('m', h.ld32A(M.rootMoveBuf, d.get('moveIdx'))),
    d.drop(d.call('makeMove', d.get('m'), d.i32(0), d.i32(1))),
    d.set('sc', d.neg(d.call('alphaBeta', d.get('reviewDepth'), d.get('alpha'), d.get('beta'), d.i32(1), d.i32(1), d.get('m'), d.i32(0), d.i32(0)))),
    d.call('unmakeMove', d.get('m'), d.i32(0)),
    d.ifVal(d.gget('abortSearch'), T_I32, d.i32(-INF), d.get('sc'))
  ), true);

  // 21. Utility / stats / reset exports
  // Diagnostic only: compare incremental globals with a freshly rebuilt board.
  const state32 = ['side','castling','ep','halfmove','wk','bk','incMg','incEg','incPhase','incWPhase','incBPhase','incWRawMat','incBRawMat'];
  const state64 = ['hash','pawnHash','wOcc','bOcc','wPawns','bPawns','wNonPawn','bNonPawn','wKnights','wBishops','wRooks','wQueens','bKnights','bBishops','bRooks','bQueens'];
  b.addFunc('debugState', [['index', T_I32]], T_I64, [], () => d.seq(
    ...state32.map((name,i)=>d.if_(d.eq(d.get('index'),d.i32(i)),[d.ret(d.ext_s(d.gget(name)))])),
    ...state64.map((name,i)=>d.if_(d.eq(d.get('index'),d.i32(state32.length+i)),[d.ret(d.gget(name))])),
    d.i64(0n)
  ), true);
  // Diagnostic for the singular-extension exclusion contract. The normal
  // engine never calls this export from its production entry point.
  b.addFunc('debugExcludedSearch', [['m',T_I32],['depth',T_I32],['alpha',T_I32],['beta',T_I32]], T_I32, [], () => d.seq(
    d.gset('hardNodeLimit',d.add(d.gget('nodeCount'),d.i32(2000000))),
    d.gset('abortSearch',d.i32(0)),
    d.call('alphaBeta',d.get('depth'),d.get('alpha'),d.get('beta'),d.i32(0),d.i32(0),d.i32(0),d.i32(0),d.get('m'))
  ),true);
  b.addFunc('debugQsearch', [], T_I32, [], () => d.seq(
    d.gset('hardNodeLimit',d.add(d.gget('nodeCount'),d.i32(2000000))),
    d.gset('abortSearch',d.i32(0)),
    d.call('qsearch',d.i32(-INF),d.i32(INF),d.i32(0),d.i32(4))
  ),true);
  // Test hook only: construct entries for the current runtime position,
  // then inspect their packed score, static evaluation and depth.
  b.addFunc('debugSearchWindow',[['depth',T_I32],['alpha',T_I32],['beta',T_I32]],T_I32,[],()=>d.seq(
    d.gset('hardNodeLimit',d.add(d.gget('nodeCount'),d.i32(2000000))),
    d.gset('abortSearch',d.i32(0)),
    d.call('alphaBeta',d.get('depth'),d.get('alpha'),d.get('beta'),d.i32(0),d.i32(0),d.i32(0),d.i32(0),d.i32(0))
  ),true);
  b.addFunc('debugStoreTT', [['depth',T_I32],['score',T_I32],['flag',T_I32],['ev',T_I32]],T_VOID,[],()=>d.call(
    'storeTT',h.ttBucketIdx(),d.get('depth'),d.get('score'),d.i32(0),d.i32(0),d.get('flag'),d.get('ev')),true);
  b.addFunc('debugReadTT', [['field',T_I32]], T_I32,[
    ['ttBucket',T_I32],['ttPtr',T_I32],['ttPtr2',T_I32],['ttTag',T_I32],['ttHit',T_I32],
    ['w2',T_I32],['fl2',T_I32],['ttWord2',T_I32],['flag',T_I32]
  ],()=>d.seq(
    emitTTProbe(),
    d.if_(d.eqz(d.get('ttHit')),[d.ret(d.i32(32767))]),
    d.if_(d.eq(d.get('field'),d.i32(0)),[d.ret(d.shr(d.shl(d.get('ttWord2'),d.i32(24)),d.i32(24)))]),
    d.if_(d.eq(d.get('field'),d.i32(1)),[d.ret(d.ld16s(d.get('ttPtr'),8))]),
    d.if_(d.eq(d.get('field'),d.i32(2)),[d.ret(d.ld16s(d.get('ttPtr'),10))]),
    d.get('flag')
  ),true);
  b.addFunc('getNodeCount', [], T_I32, [], () => d.gget('nodeCount'), true);
  b.addFunc('getResumedRoots', [], T_I32, [], () => h.ld32A(M.rootResume,d.i32(15)), true);
  b.addFunc('setContempt', [['c', T_I32]], T_VOID, [], () => d.gset('armx11Contempt', d.get('c')), true);
  b.addFunc('getPhaseInfo', [], T_I32, [['ph', T_I32], ['nkp', T_I32], ['t', T_I32]], () => d.seq(
    d.set('ph', d.min32(d.i32(24), d.add(
      d.add(d.add(h.getPCnt(d.i32(2)), h.getPCnt(d.i32(3))), d.add(h.getPCnt(d.i32(9)), h.getPCnt(d.i32(10)))),
      d.add(d.shl(d.add(h.getPCnt(d.i32(4)), h.getPCnt(d.i32(11))), d.i32(1)), d.shl(d.add(h.getPCnt(d.i32(5)), h.getPCnt(d.i32(12))), d.i32(2)))
    ))),
    d.set('nkp', d.i32(0)),
    d.for_('t', d.i32(1), d.le(d.get('t'), d.i32(5)), d.add(d.get('t'), d.i32(1)),
      d.set('nkp', d.add(d.get('nkp'), d.add(h.getPCnt(d.get('t')), h.getPCnt(d.add(d.get('t'), d.i32(7))))))
    ),
    d.or(d.get('ph'), d.shl(d.get('nkp'), d.i32(8)))
  ), true);

  b.addFunc('getEvalHits', [], T_I32, [], () => d.gget('evalCacheHits'), true);
  b.addFunc('getTTEvalHits', [], T_I32, [], () => d.gget('ttEvalHits'), true);
  b.addFunc('getEvalCacheSize', [], T_I32, [], () => d.i32(M.EVAL_CACHE_SIZE), true);
  b.addFunc('getEvalMisses', [], T_I32, [], () => d.gget('evalCacheMisses'), true);

  b.addFunc('clearEvalCache', [], T_VOID, [['i', T_I32]], () => d.seq(
    d.gset('evalCacheEpochCount', d.and(d.add(d.gget('evalCacheEpochCount'), d.i32(1)), d.i32(0xFFFF))),
    d.if_(d.eqz(d.gget('evalCacheEpochCount')), [
      d.for_('i', d.i32(0), d.lt(d.get('i'), d.i32(M.EVAL_CACHE_SIZE)), d.add(d.get('i'), d.i32(1)),
        d.st32(h.addr16(M.evalCache, d.get('i')), d.i32(0), 12)
      ),
      d.gset('evalCacheEpochCount', d.i32(1))
    ]),
    d.gset('evalCacheHits', d.i32(0)),
    d.gset('ttEvalHits', d.i32(0)),
    d.gset('evalCacheMisses', d.i32(0))
  ), true);

  b.addFunc('clearSearchTables', [], T_VOID, [], () => d.seq(
    d.memoryClear(M.ttTable, M.TT_SIZE * 16),
    d.memoryClear(M.pawnTTValid, M.PAWN_TT_SIZE),
    d.memoryClear(M.historyTable, 8192 * 4),
    d.memoryClear(M.contHist, M.CONT_ENTRIES * 2),
    d.memoryClear(M.captureHist, 4608 * 2),
    d.memoryClear(M.corrHist, 2 * M.CORR_SIZE * 2),
    d.memoryClear(M.counterMoves, 4096 * 4)
  ), true);

  // 22. perftNode(depth, ply) -> i64 & perft(depth) -> i64
  b.addFunc('perftNode', [['depth', T_I32], ['ply', T_I32]], T_I64, [
    ['cnt', T_I32], ['base', T_I32], ['inChk', T_I32], ['i', T_I32], ['m', T_I32], ['nodes', T_I64]
  ], () => d.seq(
    d.set('cnt', d.call('generatePseudoMoves', d.get('ply'), d.i32(0))),
    d.set('base', d.shl(d.get('ply'), d.i32(8))),
    d.set('inChk', d.call('isSquareAttacked', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk')), d.neg(d.gget('side')))),
    d.set('nodes', d.i64(0n)),
    d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('cnt')), d.add(d.get('i'), d.i32(1)),
      d.set('m', h.ld32A(M.moveBuf, d.add(d.get('base'), d.get('i')))),
      d.if_(d.call('makeMove', d.get('m'), d.get('ply'), d.get('inChk')), [
        d.if_(d.le(d.get('depth'), d.i32(1)), [
          d.set('nodes', d.i64_add(d.get('nodes'), d.i64(1n)))
        ], [
          d.set('nodes', d.i64_add(d.get('nodes'), d.call('perftNode', d.sub(d.get('depth'), d.i32(1)), d.add(d.get('ply'), d.i32(1)))))
        ]),
        d.call('unmakeMove', d.get('m'), d.get('ply'))
      ])
    ),
    d.get('nodes')
  ));

  b.addFunc('perft', [['depth', T_I32]], T_I64, [], () =>
    d.ifVal(d.le(d.get('depth'), d.i32(0)), T_I64, d.i64(1n), d.call('perftNode', d.get('depth'), d.i32(0))),
    true
  );
}

module.exports = { addSearchFuncs };
