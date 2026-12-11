'use strict';

const d = require('./wasm_dsl.cjs');
const { T_I32, T_I64, T_F64, T_VOID } = d;
const { M, h } = require('./wasm_v64_layout.cjs');
const { NOT_A_64, NOT_H_64 } = require('./wasm_v64_movegen.cjs');

const EVEN_SQ_64 = BigInt.asIntN(64, 0xAA55AA55AA55AA55n);
const ODD_SQ_64 = 0x55AA55AA55AA55AAn;
const A_FILE_64 = 0x0101010101010101n;
const H_FILE_64 = BigInt.asIntN(64, 0x8080808080808080n);

function mathRoundF64ToI32(exprF64) {
  return d.i32_from_f64(d.f64_floor(d.f64_add(exprF64, d.f64(0.5))));
}

function pawnShield(side) {
  const white = side === 1;
  const pawns = d.gget(white ? 'wPawns' : 'bPawns');
  const files = d.get(white ? 'wFiles' : 'bFiles');
  const queen = d.get(white ? 'bQueenSq' : 'wQueenSq');
  const rank = offset => d.wrap(d.i64_shru(pawns,
    d.ext_u(d.shl(d.add(d.get('kr'), d.i32(offset * side)), d.i32(3)))));
  const window = (fileMask, shift, next) => d.or(
    d.shl(d.i32(next), shift), d.shru(d.shl(d.i32(1), shift), d.i32(fileMask)));
  return d.if_(white ? d.lt(d.get('kr'), d.i32(7)) : d.gt(d.get('kr'), d.i32(0)), [
    d.set('window', d.and(window(1, d.get('kf'), 3), d.i32(255))),
    d.set('first', d.and(rank(1), d.get('window'))),
    d.set('second', d.ifVal(white ? d.lt(d.get('kr'), d.i32(6)) : d.gt(d.get('kr'), d.i32(1)),
      T_I32, d.and(rank(2), d.and(d.get('window'), d.xor(d.get('first'), d.i32(-1)))), d.i32(0))),
    d.set('shield', d.add(d.mul(d.popcnt(d.get('first')), d.i32(14)), d.mul(d.popcnt(d.get('second')), d.i32(6)))),
    d.if_(d.ge(queen, d.i32(0)), [
      d.set('nonempty', d.or(files, d.shru(files, d.i32(1)))),
      d.set('nonempty', d.or(d.get('nonempty'), d.shru(d.get('nonempty'), d.i32(2)))),
      d.set('shield', d.sub(d.get('shield'), d.mul(d.i32(10), d.popcnt(
        d.and(window(4, d.shl(d.get('kf'), d.i32(2)), 0x11), d.xor(d.get('nonempty'), d.i32(-1)))))))
    ]),
    d.set('mg', white ? d.add(d.get('mg'), d.get('shield')) : d.sub(d.get('mg'), d.get('shield')))
  ]);
}

function addEvalFuncs(b, experiments = {}) {
  const branchlessEval=process.env.STONEFISH_FULLWASM_BRANCHLESS_EVAL==='1';
  // Exact signed term, predicate is an i32 0/1. No speculative memory access
  // beyond the already evaluated condition in the original code.
  const scoreIf=(condition,delta)=>branchlessEval
    ? d.set('mg',d.add(d.get('mg'),d.mul(condition,d.i32(delta))))
    : d.if_(condition,[d.set('mg',delta>=0?d.add(d.get('mg'),d.i32(delta)):d.sub(d.get('mg'),d.i32(-delta)))]);

  const typedPinRays = process.env.STONEFISH_V64_TYPED_PINS === '1';
  const pinRay = (sq, enemy) => typedPinRays
    ? d.i64_or(d.i64_and(h.ld64A(M.DIAG_MASK,sq),d.i64_or(d.gget(enemy+'Bishops'),d.gget(enemy+'Queens'))),
      d.i64_and(h.ld64A(M.ORTH_MASK,sq),d.i64_or(d.gget(enemy+'Rooks'),d.gget(enemy+'Queens'))))
    : h.ld64A(M.QUEEN_MASK,sq);
  // All pawn structure data for one hash lives in a 36-byte record.
  // The separate validity array stays at 0x110000, so reset cost is unchanged.
  const packedPawn = process.env.STONEFISH_V64_PACKED_PAWN === '1';
  const pawnOffset = {pawnTTKey:0,pawnTTWPass:8,pawnTTBPass:16,pawnTTMg:24,pawnTTEg:26,pawnTTWFiles:28,pawnTTBFiles:32};
  const pawnAddr = index => d.add(d.i32(0x80000), d.mul(index,d.i32(36)));
  const pawnLoad = (name,index,type) => packedPawn
    ? d[type](pawnAddr(index),pawnOffset[name])
    : h[type+'A'](M[name],index);
  const pawnStore = (name,index,value,type) => packedPawn
    ? d[type](pawnAddr(index),value,pawnOffset[name])
    : h[type+'A'](M[name],index,value);
  const spaceEnabled = experiments.space !== false;

  // 1. evaluateMopup(wmc, bmc, bpc, bPhase, wRawMat, bRawMat) -> i32
  b.addFunc('evaluateMopup', [
    ['wmc', T_I32], ['bmc', T_I32], ['bpc', T_I32], ['bPhase', T_I32], ['wRawMat', T_I32], ['bRawMat', T_I32]
  ], T_I32, [
    ['winner', T_I32], ['winKing', T_I32], ['loseKing', T_I32],
    ['wf', T_I32], ['wr', T_I32], ['lf', T_I32], ['lr', T_I32],
    ['edge', T_I32], ['corner', T_I32], ['kingMan', T_I32], ['kingCheb', T_I32], ['mop', T_I32],
    ['winCount', T_I32], ['i', T_I32], ['pt', T_I32], ['psq', T_I32],
    ['hasHeavy', T_I32], ['bishopSq', T_I32], ['hasKnight', T_I32],
    ['pf', T_I32], ['pr', T_I32], ['bw', T_I32], ['bh', T_I32], ['pkd', T_I32],
    ['bColor', T_I32], ['mcd', T_I32], ['sq', T_I32], ['r', T_I32], ['totalScore', T_I32],
    ['pBits', T_I64], ['winPieces', T_I64]
  ], () => d.seq(
    d.set('winner', d.ifVal(d.and(d.eqz(d.get('bPhase')), d.eqz(d.get('bpc'))), T_I32, d.i32(1), d.i32(-1))),
    d.set('winKing', d.ifVal(d.gt(d.get('winner'), d.i32(0)), T_I32, d.gget('wk'), d.gget('bk'))),
    d.set('loseKing', d.ifVal(d.gt(d.get('winner'), d.i32(0)), T_I32, d.gget('bk'), d.gget('wk'))),
    d.set('wf', d.and(d.get('winKing'), d.i32(7))),
    d.set('wr', d.shr(d.get('winKing'), d.i32(3))),
    d.set('lf', d.and(d.get('loseKing'), d.i32(7))),
    d.set('lr', d.shr(d.get('loseKing'), d.i32(3))),
    d.set('edge', d.max32(d.abs32(d.sub(d.shl(d.get('lf'), d.i32(1)), d.i32(7))), d.abs32(d.sub(d.shl(d.get('lr'), d.i32(1)), d.i32(7))))),
    d.set('corner', d.add(d.abs32(d.sub(d.shl(d.get('lf'), d.i32(1)), d.i32(7))), d.abs32(d.sub(d.shl(d.get('lr'), d.i32(1)), d.i32(7))))),
    d.set('kingMan', d.add(d.abs32(d.sub(d.get('wf'), d.get('lf'))), d.abs32(d.sub(d.get('wr'), d.get('lr'))))),
    d.set('kingCheb', d.max32(d.abs32(d.sub(d.get('wf'), d.get('lf'))), d.abs32(d.sub(d.get('wr'), d.get('lr'))))),

    d.set('mop', d.add(
      d.add(d.mul(d.get('edge'), d.i32(42)), d.mul(d.get('corner'), d.i32(26))),
      d.add(d.mul(d.sub(d.i32(14), d.get('kingMan')), d.i32(26)), d.mul(d.sub(d.i32(7), d.get('kingCheb')), d.i32(22)))
    )),

    d.set('winCount', d.ifVal(d.gt(d.get('winner'), d.i32(0)), T_I32, d.get('wmc'), d.get('bmc'))),
    d.set('hasHeavy', d.i32(0)),
    d.set('bishopSq', d.i32(-1)),
    d.set('hasKnight', d.i32(0)),

    d.set('winPieces', d.ifVal(d.gt(d.get('winner'), d.i32(0)), T_I64, d.gget('wNonPawn'), d.gget('bNonPawn'))),
    d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('winCount')), d.add(d.get('i'), d.i32(1)),
      h.popLsb('winPieces', 'psq'),
      d.set('pt', d.abs32(h.getBoard(d.get('psq')))),
      d.if_(d.or(d.eq(d.get('pt'), d.i32(4)), d.eq(d.get('pt'), d.i32(5))), [
        d.set('hasHeavy', d.i32(1)),
        d.set('pf', d.and(d.get('psq'), d.i32(7))),
        d.set('pr', d.shr(d.get('psq'), d.i32(3))),
        d.set('bw', d.ifVal(d.gt(d.get('pf'), d.get('lf')), T_I32, d.get('pf'),
          d.ifVal(d.lt(d.get('pf'), d.get('lf')), T_I32, d.sub(d.i32(7), d.get('pf')), d.i32(8)))),
        d.set('bh', d.ifVal(d.gt(d.get('pr'), d.get('lr')), T_I32, d.get('pr'),
          d.ifVal(d.lt(d.get('pr'), d.get('lr')), T_I32, d.sub(d.i32(7), d.get('pr')), d.i32(8)))),
        d.set('mop', d.add(d.get('mop'), d.mul(d.sub(d.i32(64), d.mul(d.get('bw'), d.get('bh'))),
          d.ifVal(d.eq(d.get('pt'), d.i32(4)), T_I32, d.i32(7), d.i32(5))))),
        d.set('pkd', d.max32(d.abs32(d.sub(d.get('pf'), d.get('lf'))), d.abs32(d.sub(d.get('pr'), d.get('lr'))))),
        d.if_(d.and(d.eq(d.get('pkd'), d.i32(1)), d.gt(d.get('kingCheb'), d.i32(2))), [
          d.set('mop', d.sub(d.get('mop'), d.i32(35)))
        ])
      ], [
        d.if_(d.eq(d.get('pt'), d.i32(3)), [
          d.set('bishopSq', d.get('psq'))
        ], [
          d.if_(d.eq(d.get('pt'), d.i32(2)), [d.set('hasKnight', d.i32(1))])
        ])
      ])
    ),

    d.if_(d.and(d.eq(d.get('kingCheb'), d.i32(2)), d.or(d.eq(d.get('wf'), d.get('lf')), d.eq(d.get('wr'), d.get('lr')))), [
      d.set('mop', d.add(d.get('mop'), d.i32(38)))
    ]),

    d.if_(d.and(
      d.and(d.eqz(d.get('hasHeavy')), d.ge(d.get('bishopSq'), d.i32(0))),
      d.and(d.ne(d.get('hasKnight'), d.i32(0)), d.eq(d.get('winCount'), d.i32(2)))
    ), [
      d.set('bColor', d.and(d.add(d.and(d.get('bishopSq'), d.i32(7)), d.shr(d.get('bishopSq'), d.i32(3))), d.i32(1))),
      d.set('mcd', d.ifVal(d.eqz(d.get('bColor')), T_I32,
        d.min32(d.add(d.get('lf'), d.get('lr')), d.add(d.sub(d.i32(7), d.get('lf')), d.sub(d.i32(7), d.get('lr')))),
        d.min32(d.add(d.get('lf'), d.sub(d.i32(7), d.get('lr'))), d.add(d.sub(d.i32(7), d.get('lf')), d.get('lr'))))),
      d.set('mop', d.add(d.get('mop'), d.mul(d.sub(d.i32(14), d.get('mcd')), d.i32(45))))
    ]),

    d.set('pBits', d.ifVal(d.gt(d.get('winner'), d.i32(0)), T_I64, d.gget('wPawns'), d.gget('bPawns'))),
    d.while_(d.eqz(d.i64_eqz(d.get('pBits'))),
      h.popLsb('pBits', 'sq'),
      d.set('r', d.ifVal(d.gt(d.get('winner'), d.i32(0)), T_I32, d.shr(d.get('sq'), d.i32(3)), d.sub(d.i32(7), d.shr(d.get('sq'), d.i32(3))))),
      d.set('mop', d.add(d.get('mop'), d.mul(d.mul(d.get('r'), d.get('r')), d.i32(12))))
    ),

    d.set('totalScore', d.mul(d.get('winner'), d.add(d.add(d.abs32(d.sub(d.get('wRawMat'), d.get('bRawMat'))), d.i32(500)), d.get('mop')))),
    d.add(d.mul(d.get('totalScore'), d.gget('side')), d.i32(12))
  ));

  // 2. evaluatePawnStruct(pIdx, wPawnAtk, bPawnAtk)
  b.addFunc('evaluatePawnStruct', [['pIdx', T_I32], ['wPawnAtk', T_I64], ['bPawnAtk', T_I64]], T_VOID, [
    ['pMg', T_I32], ['pEg', T_I32], ['wi', T_I32], ['bi', T_I32],
    ['wFiles', T_I32], ['bFiles', T_I32], ['sq', T_I32], ['f', T_I32], ['r', T_I32], ['i', T_I32],
    ['phalanx', T_I32], ['stopSq', T_I32], ['absR', T_I32],
    ['isOppOpen', T_I32], ['tmp', T_I64], ['wPassHi', T_I64], ['bPassHi', T_I64],
    ['wPawnsL', T_I64], ['bPawnsL', T_I64], ['sqBit', T_I64]
  ], () => d.seq(
    d.set('pMg', d.i32(0)),
    d.set('pEg', d.i32(0)),
    d.set('wi', d.i32(0)),
    d.set('bi', d.i32(0)),
    d.set('wFiles', d.i32(0)),
    d.set('bFiles', d.i32(0)),
    d.set('wPassHi', d.i64(0n)),
    d.set('bPassHi', d.i64(0n)),
    d.set('wPawnsL', d.gget('wPawns')),
    d.set('bPawnsL', d.gget('bPawns')),

    d.set('tmp', d.get('wPawnsL')),
    d.while_(d.eqz(d.i64_eqz(d.get('tmp'))),
      h.popLsb('tmp', 'sq'),
      d.if_(d.lt(d.get('wi'), d.i32(16)), [
        h.st32A(M.evalWPawnSqs, d.get('wi'), d.get('sq')),
        d.set('wi', d.add(d.get('wi'), d.i32(1)))
      ]),
      d.set('wFiles', d.add(d.get('wFiles'), d.shl(d.i32(1), d.shl(d.and(d.get('sq'), d.i32(7)), d.i32(2)))))
    ),
    d.set('tmp', d.get('bPawnsL')),
    d.while_(d.eqz(d.i64_eqz(d.get('tmp'))),
      h.popLsb('tmp', 'sq'),
      d.if_(d.lt(d.get('bi'), d.i32(16)), [
        h.st32A(M.evalBPawnSqs, d.get('bi'), d.get('sq')),
        d.set('bi', d.add(d.get('bi'), d.i32(1)))
      ]),
      d.set('bFiles', d.add(d.get('bFiles'), d.shl(d.i32(1), d.shl(d.and(d.get('sq'), d.i32(7)), d.i32(2)))))
    ),

    // White pawns
    d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('wi')), d.add(d.get('i'), d.i32(1)),
      d.set('sq', h.ld32A(M.evalWPawnSqs, d.get('i'))),
      d.set('sqBit', d.bit64(d.get('sq'))),
      d.set('f', d.and(d.get('sq'), d.i32(7))),
      d.set('r', d.shr(d.get('sq'), d.i32(3))),
      d.set('isOppOpen', d.eqz(d.and(d.shru(d.get('bFiles'), d.shl(d.get('f'), d.i32(2))), d.i32(15)))),
      d.if_(d.gt(d.and(d.shru(d.get('wFiles'), d.shl(d.get('f'), d.i32(2))), d.i32(15)), d.i32(1)), [
        d.set('pMg', d.sub(d.get('pMg'), d.i32(12))),
        d.set('pEg', d.sub(d.get('pEg'), d.i32(17)))
      ]),
      d.set('phalanx', d.eqz(d.i64_eqz(d.i64_and(d.get('wPawnsL'),
        d.i64_or(
          d.i64_shru(d.i64_and(d.get('sqBit'), d.i64(NOT_A_64)), d.i64(1n)),
          d.i64_shl(d.i64_and(d.get('sqBit'), d.i64(NOT_H_64)), d.i64(1n))
        ))))),
      d.if_(d.i64_eqz(d.i64_and(d.get('wPawnsL'), h.ld64A(M.ADJ_FILE, d.get('f')))), [
        d.set('pMg', d.sub(d.get('pMg'), d.ifVal(d.get('isOppOpen'), T_I32, d.i32(16), d.i32(11)))),
        d.set('pEg', d.sub(d.get('pEg'), d.i32(16)))
      ], [
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('wPawnAtk'), d.get('sqBit')))), [
          d.set('pMg', d.add(d.get('pMg'), d.i32(7))),
          d.set('pEg', d.add(d.get('pEg'), d.i32(9)))
        ], [
          d.if_(d.get('phalanx'), [
            d.set('pMg', d.add(d.get('pMg'), d.i32(6))),
            d.set('pEg', d.add(d.get('pEg'), d.i32(7)))
          ], [
            d.if_(d.or(
              d.get('isOppOpen'),
              d.and(d.lt(d.get('sq'), d.i32(56)), d.i64_eqz(d.i64_and(d.get('bPawnsL'), d.i64_shl(d.get('sqBit'), d.i64(8n)))))
            ), [
              d.set('stopSq', d.add(d.get('sq'), d.i32(8))),
              d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('bPawnAtk'), d.bit64(d.get('stopSq'))))), [
                d.if_(d.i64_eqz(d.i64_and(d.get('wPawnsL'), h.ld64A(M.W_BEHIND_ADJ, d.get('sq')))), [
                  d.set('pMg', d.sub(d.get('pMg'), d.ifVal(d.get('isOppOpen'), T_I32, d.i32(11), d.i32(7)))),
                  d.set('pEg', d.sub(d.get('pEg'), d.i32(10)))
                ])
              ])
            ])
          ])
        ])
      ]),
      d.if_(d.i64_eqz(d.i64_and(d.get('bPawnsL'), h.ld64A(M.PASSED_W, d.get('sq')))), [
        d.set('pMg', d.add(d.get('pMg'), h.ld32A(M.PASSED_MG, d.get('r')))),
        d.set('pEg', d.add(d.get('pEg'), h.ld32A(M.PASSED_EG, d.get('r')))),
        d.if_(d.ge(d.get('r'), d.i32(3)), [d.set('wPassHi', d.i64_or(d.get('wPassHi'), d.get('sqBit')))]),
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('wPawnAtk'), d.get('sqBit')))), [
          d.set('pMg', d.add(d.get('pMg'), d.i32(12))),
          d.set('pEg', d.add(d.get('pEg'), d.i32(22)))
        ], [
          d.if_(d.get('phalanx'), [
            d.set('pMg', d.add(d.get('pMg'), d.i32(8))),
            d.set('pEg', d.add(d.get('pEg'), d.i32(16)))
          ])
        ])
      ])
    ),

    // Black pawns
    d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('bi')), d.add(d.get('i'), d.i32(1)),
      d.set('sq', h.ld32A(M.evalBPawnSqs, d.get('i'))),
      d.set('sqBit', d.bit64(d.get('sq'))),
      d.set('f', d.and(d.get('sq'), d.i32(7))),
      d.set('absR', d.shr(d.get('sq'), d.i32(3))),
      d.set('r', d.sub(d.i32(7), d.get('absR'))),
      d.set('isOppOpen', d.eqz(d.and(d.shru(d.get('wFiles'), d.shl(d.get('f'), d.i32(2))), d.i32(15)))),
      d.if_(d.gt(d.and(d.shru(d.get('bFiles'), d.shl(d.get('f'), d.i32(2))), d.i32(15)), d.i32(1)), [
        d.set('pMg', d.add(d.get('pMg'), d.i32(12))),
        d.set('pEg', d.add(d.get('pEg'), d.i32(17)))
      ]),
      d.set('phalanx', d.eqz(d.i64_eqz(d.i64_and(d.get('bPawnsL'),
        d.i64_or(
          d.i64_shru(d.i64_and(d.get('sqBit'), d.i64(NOT_A_64)), d.i64(1n)),
          d.i64_shl(d.i64_and(d.get('sqBit'), d.i64(NOT_H_64)), d.i64(1n))
        ))))),
      d.if_(d.i64_eqz(d.i64_and(d.get('bPawnsL'), h.ld64A(M.ADJ_FILE, d.get('f')))), [
        d.set('pMg', d.add(d.get('pMg'), d.ifVal(d.get('isOppOpen'), T_I32, d.i32(16), d.i32(11)))),
        d.set('pEg', d.add(d.get('pEg'), d.i32(16)))
      ], [
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('bPawnAtk'), d.get('sqBit')))), [
          d.set('pMg', d.sub(d.get('pMg'), d.i32(7))),
          d.set('pEg', d.sub(d.get('pEg'), d.i32(9)))
        ], [
          d.if_(d.get('phalanx'), [
            d.set('pMg', d.sub(d.get('pMg'), d.i32(6))),
            d.set('pEg', d.sub(d.get('pEg'), d.i32(7)))
          ], [
            d.if_(d.or(
              d.get('isOppOpen'),
              d.and(d.ge(d.get('sq'), d.i32(8)), d.i64_eqz(d.i64_and(d.get('wPawnsL'), d.i64_shru(d.get('sqBit'), d.i64(8n)))))
            ), [
              d.set('stopSq', d.sub(d.get('sq'), d.i32(8))),
              d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('wPawnAtk'), d.bit64(d.get('stopSq'))))), [
                d.if_(d.i64_eqz(d.i64_and(d.get('bPawnsL'), h.ld64A(M.B_BEHIND_ADJ, d.get('sq')))), [
                  d.set('pMg', d.add(d.get('pMg'), d.ifVal(d.get('isOppOpen'), T_I32, d.i32(11), d.i32(7)))),
                  d.set('pEg', d.add(d.get('pEg'), d.i32(10)))
                ])
              ])
            ])
          ])
        ])
      ]),
      d.if_(d.i64_eqz(d.i64_and(d.get('wPawnsL'), h.ld64A(M.PASSED_B, d.get('sq')))), [
        d.set('pMg', d.sub(d.get('pMg'), h.ld32A(M.PASSED_MG, d.get('r')))),
        d.set('pEg', d.sub(d.get('pEg'), h.ld32A(M.PASSED_EG, d.get('r')))),
        d.if_(d.ge(d.get('r'), d.i32(3)), [d.set('bPassHi', d.i64_or(d.get('bPassHi'), d.get('sqBit')))]),
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('bPawnAtk'), d.get('sqBit')))), [
          d.set('pMg', d.sub(d.get('pMg'), d.i32(12))),
          d.set('pEg', d.sub(d.get('pEg'), d.i32(22)))
        ], [
          d.if_(d.get('phalanx'), [
            d.set('pMg', d.sub(d.get('pMg'), d.i32(8))),
            d.set('pEg', d.sub(d.get('pEg'), d.i32(16)))
          ])
        ])
      ])
    ),

    pawnStore('pawnTTKey',d.get('pIdx'),d.gget('pawnHash'),'st64'),
    pawnStore('pawnTTMg',d.get('pIdx'),d.get('pMg'),'st16'),
    pawnStore('pawnTTEg',d.get('pIdx'),d.get('pEg'),'st16'),
    pawnStore('pawnTTWFiles',d.get('pIdx'),d.get('wFiles'),'st32'),
    pawnStore('pawnTTBFiles',d.get('pIdx'),d.get('bFiles'),'st32'),
    pawnStore('pawnTTWPass',d.get('pIdx'),d.get('wPassHi'),'st64'),
    pawnStore('pawnTTBPass',d.get('pIdx'),d.get('bPassHi'),'st64'),
    h.st8A(M.pawnTTValid, d.get('pIdx'), d.i32(1))
  ));

  // 3. evaluatePins(...)
  b.addFunc('evaluatePins', [
    ['wmc', T_I32], ['bmc', T_I32], ['wQueenSq', T_I32], ['bQueenSq', T_I32],
    ['wPawnAtk', T_I64], ['bPawnAtk', T_I64]
  ], T_VOID, [
    ['mg', T_I32], ['eg', T_I32], ['wkf0', T_I32], ['bkf0', T_I32],
    ['kingRay', T_I64], ['queenRay', T_I64], ['candidates', T_I64], ['pieceBit', T_I64], ['available', T_I64],
    ['pt', T_I32], ['psq', T_I32], ['idx', T_I32], ['lt', T_I32],
    ['blockerSq', T_I32], ['bpt', T_I32], ['absPen', T_I32],
    ['allOcc', T_I64], ['pinned', T_I64], ['blk', T_I64], ['bBit', T_I64]
  ], () => d.seq(
    d.set('mg', d.i32(0)),
    d.set('eg', d.i32(0)),
    d.set('pinned', d.i64(0n)),
    d.set('wkf0', d.gget('wk')),
    d.set('bkf0', d.gget('bk')),
    d.set('allOcc', d.i64_or(d.gget('wOcc'), d.gget('bOcc'))),

    d.set('kingRay', pinRay(d.get('wkf0'),'b')),
    d.set('queenRay', d.ifVal(d.ge(d.get('wQueenSq'), d.i32(0)), T_I64,
      pinRay(d.get('wQueenSq'),'b'), d.i64(0n))),
    d.set('available', d.gget('bNonPawn')),
    d.if_(d.leu(d.popcnt64(d.get('available')), d.i32(16)), [
      d.set('available', d.i64_or(d.gget('bBishops'), d.i64_or(d.gget('bRooks'), d.gget('bQueens'))))
    ], [
      d.while_(d.gt(d.popcnt64(d.get('available')), d.i32(16)),
        d.set('available', d.i64_xor(d.get('available'), d.bit64(d.sub(d.i32(63), d.clz64(d.get('available'))))))
      )
    ]),
    d.set('candidates', d.i64_and(d.i64_or(d.get('kingRay'), d.get('queenRay')), d.get('available'))),
    d.while_(d.eqz(d.i64_eqz(d.get('candidates'))),
      h.popLsb('candidates', 'psq'),
      d.set('pt', d.neg(h.getBoard(d.get('psq')))),
      d.if_(d.ge(d.get('pt'), d.i32(3)), [
        d.set('pieceBit', d.bit64(d.get('psq'))),
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('kingRay'), d.get('pieceBit')))), [
          d.set('idx', d.or(d.shl(d.get('psq'), d.i32(6)), d.get('wkf0'))),
          d.set('lt', h.ld8sA(M.LINE_TYPE, d.get('idx'))),
          d.if_(typedPinRays ? d.i32(1) : d.or(d.and(d.eq(d.get('pt'), d.i32(5)), d.ne(d.get('lt'), d.i32(0))),
            d.or(d.and(d.eq(d.get('pt'), d.i32(3)), d.eq(d.get('lt'), d.i32(1))),
              d.and(d.eq(d.get('pt'), d.i32(4)), d.eq(d.get('lt'), d.i32(2))))), [
            d.set('blk', d.i64_and(d.get('allOcc'), h.ld64A(M.BETWEEN_BB, d.get('idx')))),
            d.if_(d.and(d.eqz(d.i64_eqz(d.get('blk'))), d.i64_eqz(d.i64_and(d.get('blk'), d.i64_sub(d.get('blk'), d.i64(1n))))), [
              d.set('blockerSq', d.ctz64(d.get('blk'))),
              d.set('bpt', h.getBoard(d.get('blockerSq'))),
              d.if_(d.gt(d.get('bpt'), d.i32(0)), [
                d.set('bBit', d.bit64(d.get('blockerSq'))),
                d.set('pinned', d.i64_or(d.get('pinned'), d.get('bBit'))),
                d.set('absPen', d.ifVal(d.eq(d.get('bpt'), d.i32(1)), T_I32, d.i32(14),
                  d.ifVal(d.eq(d.get('bpt'), d.i32(2)), T_I32, d.i32(32),
                    d.ifVal(d.eq(d.get('bpt'), d.i32(3)), T_I32, d.i32(30),
                      d.ifVal(d.eq(d.get('bpt'), d.i32(4)), T_I32, d.i32(48), d.i32(24)))))),
                d.set('mg', d.sub(d.get('mg'), d.get('absPen'))),
                d.set('eg', d.sub(d.get('eg'), d.get('absPen'))),
                d.if_(d.and(d.gt(d.get('bpt'), d.i32(1)), d.eqz(d.i64_eqz(d.i64_and(d.get('bPawnAtk'), d.get('bBit'))))), [
                  d.set('mg', d.sub(d.get('mg'), d.i32(42))),
                  d.set('eg', d.sub(d.get('eg'), d.i32(38)))
                ])
              ])
            ])
          ])
        ]),
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('queenRay'), d.get('pieceBit')))), [
          d.set('idx', d.or(d.shl(d.get('psq'), d.i32(6)), d.get('wQueenSq'))),
          d.set('lt', h.ld8sA(M.LINE_TYPE, d.get('idx'))),
          d.if_(typedPinRays ? d.i32(1) : d.or(d.and(d.eq(d.get('pt'), d.i32(5)), d.ne(d.get('lt'), d.i32(0))),
            d.or(d.and(d.eq(d.get('pt'), d.i32(3)), d.eq(d.get('lt'), d.i32(1))),
              d.and(d.eq(d.get('pt'), d.i32(4)), d.eq(d.get('lt'), d.i32(2))))), [
            d.set('blk', d.i64_and(d.get('allOcc'), h.ld64A(M.BETWEEN_BB, d.get('idx')))),
            d.if_(d.and(d.eqz(d.i64_eqz(d.get('blk'))), d.i64_eqz(d.i64_and(d.get('blk'), d.i64_sub(d.get('blk'), d.i64(1n))))), [
              d.set('blockerSq', d.ctz64(d.get('blk'))),
              d.if_(d.gt(h.getBoard(d.get('blockerSq')), d.i32(0)), [
                d.set('bBit', d.bit64(d.get('blockerSq'))),
                d.if_(d.i64_eqz(d.i64_and(d.get('pinned'), d.get('bBit'))), [
                  d.set('pinned', d.i64_or(d.get('pinned'), d.get('bBit'))),
                  d.set('mg', d.sub(d.get('mg'), d.i32(22))),
                  d.set('eg', d.sub(d.get('eg'), d.i32(18)))
                ])
              ])
            ])
          ])
        ])
      ])
    ),

    d.set('kingRay', pinRay(d.get('bkf0'),'w')),
    d.set('queenRay', d.ifVal(d.ge(d.get('bQueenSq'), d.i32(0)), T_I64,
      pinRay(d.get('bQueenSq'),'w'), d.i64(0n))),
    d.set('available', d.gget('wNonPawn')),
    d.if_(d.leu(d.popcnt64(d.get('available')), d.i32(16)), [
      d.set('available', d.i64_or(d.gget('wBishops'), d.i64_or(d.gget('wRooks'), d.gget('wQueens'))))
    ], [
      d.while_(d.gt(d.popcnt64(d.get('available')), d.i32(16)),
        d.set('available', d.i64_xor(d.get('available'), d.bit64(d.sub(d.i32(63), d.clz64(d.get('available'))))))
      )
    ]),
    d.set('candidates', d.i64_and(d.i64_or(d.get('kingRay'), d.get('queenRay')), d.get('available'))),
    d.while_(d.eqz(d.i64_eqz(d.get('candidates'))),
      h.popLsb('candidates', 'psq'),
      d.set('pt', h.getBoard(d.get('psq'))),
      d.if_(d.ge(d.get('pt'), d.i32(3)), [
        d.set('pieceBit', d.bit64(d.get('psq'))),
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('kingRay'), d.get('pieceBit')))), [
          d.set('idx', d.or(d.shl(d.get('psq'), d.i32(6)), d.get('bkf0'))),
          d.set('lt', h.ld8sA(M.LINE_TYPE, d.get('idx'))),
          d.if_(typedPinRays ? d.i32(1) : d.or(d.and(d.eq(d.get('pt'), d.i32(5)), d.ne(d.get('lt'), d.i32(0))),
            d.or(d.and(d.eq(d.get('pt'), d.i32(3)), d.eq(d.get('lt'), d.i32(1))),
              d.and(d.eq(d.get('pt'), d.i32(4)), d.eq(d.get('lt'), d.i32(2))))), [
            d.set('blk', d.i64_and(d.get('allOcc'), h.ld64A(M.BETWEEN_BB, d.get('idx')))),
            d.if_(d.and(d.eqz(d.i64_eqz(d.get('blk'))), d.i64_eqz(d.i64_and(d.get('blk'), d.i64_sub(d.get('blk'), d.i64(1n))))), [
              d.set('blockerSq', d.ctz64(d.get('blk'))),
              d.set('bpt', h.getBoard(d.get('blockerSq'))),
              d.if_(d.lt(d.get('bpt'), d.i32(0)), [
                d.set('bpt', d.neg(d.get('bpt'))),
                d.set('bBit', d.bit64(d.get('blockerSq'))),
                d.set('pinned', d.i64_or(d.get('pinned'), d.get('bBit'))),
                d.set('absPen', d.ifVal(d.eq(d.get('bpt'), d.i32(1)), T_I32, d.i32(14),
                  d.ifVal(d.eq(d.get('bpt'), d.i32(2)), T_I32, d.i32(32),
                    d.ifVal(d.eq(d.get('bpt'), d.i32(3)), T_I32, d.i32(30),
                      d.ifVal(d.eq(d.get('bpt'), d.i32(4)), T_I32, d.i32(48), d.i32(24)))))),
                d.set('mg', d.add(d.get('mg'), d.get('absPen'))),
                d.set('eg', d.add(d.get('eg'), d.get('absPen'))),
                d.if_(d.and(d.gt(d.get('bpt'), d.i32(1)), d.eqz(d.i64_eqz(d.i64_and(d.get('wPawnAtk'), d.get('bBit'))))), [
                  d.set('mg', d.add(d.get('mg'), d.i32(42))),
                  d.set('eg', d.add(d.get('eg'), d.i32(38)))
                ])
              ])
            ])
          ])
        ]),
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('queenRay'), d.get('pieceBit')))), [
          d.set('idx', d.or(d.shl(d.get('psq'), d.i32(6)), d.get('bQueenSq'))),
          d.set('lt', h.ld8sA(M.LINE_TYPE, d.get('idx'))),
          d.if_(typedPinRays ? d.i32(1) : d.or(d.and(d.eq(d.get('pt'), d.i32(5)), d.ne(d.get('lt'), d.i32(0))),
            d.or(d.and(d.eq(d.get('pt'), d.i32(3)), d.eq(d.get('lt'), d.i32(1))),
              d.and(d.eq(d.get('pt'), d.i32(4)), d.eq(d.get('lt'), d.i32(2))))), [
            d.set('blk', d.i64_and(d.get('allOcc'), h.ld64A(M.BETWEEN_BB, d.get('idx')))),
            d.if_(d.and(d.eqz(d.i64_eqz(d.get('blk'))), d.i64_eqz(d.i64_and(d.get('blk'), d.i64_sub(d.get('blk'), d.i64(1n))))), [
              d.set('blockerSq', d.ctz64(d.get('blk'))),
              d.if_(d.lt(h.getBoard(d.get('blockerSq')), d.i32(0)), [
                d.set('bBit', d.bit64(d.get('blockerSq'))),
                d.if_(d.i64_eqz(d.i64_and(d.get('pinned'), d.get('bBit'))), [
                  d.set('pinned', d.i64_or(d.get('pinned'), d.get('bBit'))),
                  d.set('mg', d.add(d.get('mg'), d.i32(22))),
                  d.set('eg', d.add(d.get('eg'), d.i32(18)))
                ])
              ])
            ])
          ])
        ])
      ])
    ),

    d.gset('evalResMg', d.get('mg')),
    d.gset('evalResEg', d.get('eg'))
  ));

  // 4. kingExposure(king, side, shield, storm) -> i32
  b.addFunc('kingExposure', [
    ['king', T_I32], ['side', T_I32], ['shield', T_I64], ['storm', T_I64]
  ], T_I32, [
    ['entry', T_I32], ['identity', T_I32], ['file', T_I32], ['rank', T_I32], ['f', T_I32], ['lastFile', T_I32],
    ['defender', T_I32], ['attacker', T_I32], ['penalty', T_I32],
    ['forward', T_I64], ['lane', T_I64], ['pawns', T_I64]
  ], () => d.seq(
    d.set('identity', d.add(d.get('king'), d.ifVal(d.gt(d.get('side'), d.i32(0)), T_I32, d.i32(1), d.i32(65)))),
    d.set('entry', d.add(d.i32(0x64000), d.shl(
      d.and(d.i32(1023), d.xor(h.pawnTTIdx(), d.mul(d.get('identity'), d.i32(31)))), d.i32(5)))),
    d.if_(d.and(d.eq(d.ld32(d.get('entry'), 16), d.get('identity')),
      d.and(d.i64_eq(d.ld64(d.get('entry'), 0), d.get('shield')), d.i64_eq(d.ld64(d.get('entry'), 8), d.get('storm')))), [
      d.ret(d.ld32(d.get('entry'), 20))
    ]),
    d.set('file', d.and(d.get('king'), d.i32(7))),
    d.set('rank', d.shru(d.get('king'), d.i32(3))),
    d.set('forward', d.ifVal(d.gt(d.get('side'), d.i32(0)), T_I64,
      d.i64_shl(d.i64(-256n), d.ext_u(d.shl(d.get('rank'), d.i32(3)))),
      d.i64_sub(d.bit64(d.shl(d.get('rank'), d.i32(3))), d.i64(1n)))),
    d.set('penalty', d.i32(0)),
    d.set('lastFile', d.min32(d.i32(7), d.add(d.get('file'), d.i32(1)))),
    d.for_('f', d.max32(d.i32(0), d.sub(d.get('file'), d.i32(1))), d.le(d.get('f'), d.get('lastFile')), d.add(d.get('f'), d.i32(1)),
      d.set('lane', d.i64_and(d.get('forward'), h.ld64A(M.FILE_BB, d.get('f')))),
      d.set('pawns', d.i64_and(d.get('lane'), d.get('shield'))),
      d.set('defender', d.ifVal(d.i64_eqz(d.get('pawns')), T_I32, d.i32(7),
        d.ifVal(d.gt(d.get('side'), d.i32(0)), T_I32,
          d.sub(d.shru(d.ctz64(d.get('pawns')), d.i32(3)), d.get('rank')),
          d.sub(d.get('rank'), d.shru(d.sub(d.i32(63), d.clz64(d.get('pawns'))), d.i32(3)))
        ))),
      d.set('pawns', d.i64_and(d.get('lane'), d.get('storm'))),
      d.set('attacker', d.ifVal(d.i64_eqz(d.get('pawns')), T_I32, d.i32(7),
        d.ifVal(d.gt(d.get('side'), d.i32(0)), T_I32,
          d.sub(d.shru(d.ctz64(d.get('pawns')), d.i32(3)), d.get('rank')),
          d.sub(d.get('rank'), d.shru(d.sub(d.i32(63), d.clz64(d.get('pawns'))), d.i32(3)))
        ))),
      d.set('penalty', d.add(d.get('penalty'), d.mul(d.min32(d.i32(5), d.sub(d.get('defender'), d.i32(1))), d.i32(6)))),
      d.if_(d.and(d.le(d.get('attacker'), d.i32(4)), d.ne(d.get('attacker'), d.add(d.get('defender'), d.i32(1)))), [
        d.set('penalty', d.add(d.get('penalty'), d.mul(d.sub(d.i32(5), d.get('attacker')), d.i32(8))))
      ])
    ),
    d.st64(d.get('entry'), d.get('shield'), 0),
    d.st64(d.get('entry'), d.get('storm'), 8),
    d.st32(d.get('entry'), d.get('identity'), 16),
    d.st32(d.get('entry'), d.get('penalty'), 20),
    d.get('penalty')
  ));

  // 5a/5b. Oversized synthetic FEN fallback (>16 non-pawns)
  const addMobFallback = (name, isWhite) => {
    const outThreat = isWhite ? M.W_OUTPOST_THREAT : M.B_OUTPOST_THREAT;
    const myPawnAtk = d.get('myPawnAtk');
    const oppPawnsL = d.get('oppPawnsL');
    const myPawnsL = d.get('myPawnsL');
    const myFiles = d.get('myFiles');
    const oppFiles = d.get('oppFiles');
    const myPassHi = d.get('myPassHi');
    const oppPassHi = d.get('oppPassHi');
    const oppKingRank = isWhite ? d.shr(d.gget('bk'), d.i32(3)) : d.shr(d.gget('wk'), d.i32(3));
    const addScore = (mgExpr, egExpr) => isWhite
      ? [d.set('mg', d.add(d.get('mg'), mgExpr)), d.set('eg', d.add(d.get('eg'), egExpr))]
      : [d.set('mg', d.sub(d.get('mg'), mgExpr)), d.set('eg', d.sub(d.get('eg'), egExpr))];
    const subScore = (mgExpr, egExpr) => isWhite
      ? [d.set('mg', d.sub(d.get('mg'), mgExpr)), d.set('eg', d.sub(d.get('eg'), egExpr))]
      : [d.set('mg', d.add(d.get('mg'), mgExpr)), d.set('eg', d.add(d.get('eg'), egExpr))];
    b.addFunc(name, [
      ['cnt', T_I32], ['pieces', T_I64], ['myFiles', T_I32], ['oppFiles', T_I32],
      ['myPawnAtk', T_I64], ['oppPawnsL', T_I64], ['myPawnsL', T_I64],
      ['notMyOcc', T_I64], ['notOppPawnAtk', T_I64], ['kZone', T_I64],
      ['myPassHi', T_I64], ['oppPassHi', T_I64], ['allOcc', T_I64],
      ['atkCnt', T_I32], ['atkWt', T_I32], ['firstRook', T_I32], ['mg', T_I32], ['eg', T_I32]
    ], T_VOID, [
      ['i', T_I32], ['sq', T_I32], ['t', T_I32], ['f', T_I32], ['r', T_I32],
      ['mob', T_I32], ['bonus', T_I32], ['hits', T_I32], ['sameP', T_I32], ['idx', T_I32],
      ['att', T_I64], ['fPass', T_I64]
    ], () => d.seq(
      d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('cnt')), d.add(d.get('i'), d.i32(1)),
        h.popLsb('pieces', 'sq'),
        d.set('t', isWhite ? h.getBoard(d.get('sq')) : d.neg(h.getBoard(d.get('sq')))),
        d.set('f', d.and(d.get('sq'), d.i32(7))),
        d.set('r', d.shr(d.get('sq'), d.i32(3))),
        d.if_(d.eq(d.get('t'), d.i32(2)), [
          d.if_(d.and(
            d.and(d.ge(d.get('r'), d.i32(isWhite ? 3 : 2)), d.le(d.get('r'), d.i32(isWhite ? 5 : 4))),
            d.and(d.ge(d.get('f'), d.i32(1)), d.le(d.get('f'), d.i32(6)))), [
            d.if_(d.and(
              d.eqz(d.i64_eqz(d.i64_and(myPawnAtk, d.bit64(d.get('sq'))))),
              d.i64_eqz(d.i64_and(oppPawnsL, h.ld64A(outThreat, d.get('sq'))))
            ), addScore(d.i32(20), d.i32(14)))
          ]),
          d.set('att', d.i64_and(h.ld64A(M.KNIGHT_ATK, d.get('sq')), d.get('notMyOcc'))),
          d.set('mob', d.popcnt64(d.i64_and(d.get('att'), d.get('notOppPawnAtk')))),
          d.set('bonus', d.shl(d.sub(d.get('mob'), d.i32(3)), d.i32(2))),
          ...addScore(d.get('bonus'), d.get('bonus')),
          d.set('hits', d.popcnt64(d.i64_and(d.get('att'), d.get('kZone')))),
          d.if_(d.gt(d.get('hits'), d.i32(0)), [
            d.set('atkCnt', d.add(d.get('atkCnt'), d.i32(1))),
            d.set('atkWt', d.add(d.get('atkWt'), d.add(d.i32(16), d.mul(d.get('hits'), d.i32(6)))))
          ])
        ], [
          d.if_(d.eq(d.get('t'), d.i32(3)), [
            d.set('att', d.i64_and(d.call('bishopAttacks', d.get('sq'), d.get('allOcc')), d.get('notMyOcc'))),
            d.if_(d.i64_eqz(d.i64_and(d.get('att'), d.i64_sub(d.get('att'), d.i64(1n)))), subScore(d.i32(22), d.i32(16))),
            d.set('mob', d.popcnt64(d.i64_and(d.get('att'), d.get('notOppPawnAtk')))),
            d.set('bonus', d.shl(d.sub(d.get('mob'), d.i32(5)), d.i32(2))),
            ...addScore(d.get('bonus'), d.get('bonus')),
            d.set('sameP', d.popcnt64(d.i64_and(myPawnsL,
              d.ifVal(d.eqz(d.and(d.add(d.get('f'), d.get('r')), d.i32(1))), T_I64, d.i64(EVEN_SQ_64), d.i64(ODD_SQ_64))))),
            d.if_(d.gt(d.get('sameP'), d.i32(3)),
              subScore(d.mul(d.sub(d.get('sameP'), d.i32(3)), d.i32(4)), d.mul(d.sub(d.get('sameP'), d.i32(3)), d.i32(5)))),
            d.set('hits', d.popcnt64(d.i64_and(d.get('att'), d.get('kZone')))),
            d.if_(d.gt(d.get('hits'), d.i32(0)), [
              d.set('atkCnt', d.add(d.get('atkCnt'), d.i32(1))),
              d.set('atkWt', d.add(d.get('atkWt'), d.add(d.i32(18), d.mul(d.get('hits'), d.i32(6)))))
            ])
          ], [
            d.if_(d.eq(d.get('t'), d.i32(4)), [
              d.if_(d.eqz(d.and(d.shru(myFiles, d.shl(d.get('f'), d.i32(2))), d.i32(15))), [
                d.if_(d.eqz(d.and(d.shru(oppFiles, d.shl(d.get('f'), d.i32(2))), d.i32(15))),
                  addScore(d.i32(28), d.i32(16)), addScore(d.i32(15), d.i32(10)))
              ]),
              d.if_(d.eq(d.get('r'), d.i32(isWhite ? 6 : 1)), [
                ...addScore(d.i32(22), d.i32(20)),
                d.if_(d.eq(oppKingRank, d.i32(isWhite ? 7 : 0)), addScore(d.i32(10), d.i32(14)))
              ]),
              d.set('fPass', d.i64_and(myPassHi, h.ld64A(M.FILE_BB, d.get('f')))),
              d.if_(d.and(d.eqz(d.i64_eqz(d.get('fPass'))),
                isWhite ? d.lt(d.get('sq'), d.ctz64(d.get('fPass'))) : d.gt(d.get('sq'), d.sub(d.i32(63), d.clz64(d.get('fPass'))))),
                addScore(d.i32(12), d.i32(22))),
              d.set('fPass', d.i64_and(oppPassHi, h.ld64A(M.FILE_BB, d.get('f')))),
              d.if_(d.and(d.eqz(d.i64_eqz(d.get('fPass'))),
                isWhite ? d.gt(d.get('sq'), d.sub(d.i32(63), d.clz64(d.get('fPass')))) : d.lt(d.get('sq'), d.ctz64(d.get('fPass')))),
                addScore(d.i32(10), d.i32(18))),
              d.if_(d.lt(d.get('firstRook'), d.i32(0)), [
                d.set('firstRook', d.get('sq'))
              ], [
                d.set('idx', d.or(d.shl(d.get('firstRook'), d.i32(6)), d.get('sq'))),
                d.if_(d.and(d.eq(h.ld8sA(M.LINE_TYPE, d.get('idx')), d.i32(2)),
                  d.i64_eqz(d.i64_and(d.get('allOcc'), h.ld64A(M.BETWEEN_BB, d.get('idx'))))),
                  addScore(d.i32(12), d.i32(10)))
              ]),
              d.set('att', d.i64_and(d.call('rookAttacks', d.get('sq'), d.get('allOcc')), d.get('notMyOcc'))),
              d.set('mob', d.popcnt64(d.i64_and(d.get('att'), d.get('notOppPawnAtk')))),
              ...addScore(d.mul(d.sub(d.get('mob'), d.i32(5)), d.i32(2)), d.mul(d.sub(d.get('mob'), d.i32(5)), d.i32(3))),
              d.set('hits', d.popcnt64(d.i64_and(d.get('att'), d.get('kZone')))),
              d.if_(d.gt(d.get('hits'), d.i32(0)), [
                d.set('atkCnt', d.add(d.get('atkCnt'), d.i32(1))),
                d.set('atkWt', d.add(d.get('atkWt'), d.add(d.i32(24), d.mul(d.get('hits'), d.i32(8)))))
              ])
            ], [
              d.if_(d.eq(d.get('t'), d.i32(5)), [
                d.set('att', d.i64_and(d.call('queenAttacks', d.get('sq'), d.get('allOcc')), d.get('notMyOcc'))),
                d.set('mob', d.popcnt64(d.i64_and(d.get('att'), d.get('notOppPawnAtk')))),
                ...addScore(d.sub(d.get('mob'), d.i32(7)), d.sub(d.get('mob'), d.i32(7))),
                d.set('hits', d.popcnt64(d.i64_and(d.get('att'), d.get('kZone')))),
                d.if_(d.gt(d.get('hits'), d.i32(0)), [
                  d.set('atkCnt', d.add(d.get('atkCnt'), d.i32(1))),
                  d.set('atkWt', d.add(d.get('atkWt'), d.add(d.i32(28), d.mul(d.get('hits'), d.i32(8)))))
                ])
              ])
            ])
          ])
        ])
      ),
      d.gset('evalResMg', d.get('mg')),
      d.gset('evalResEg', d.get('eg')),
      h.st32A(M.out, d.i32(26), d.get('atkCnt')),
      h.st32A(M.out, d.i32(27), d.get('atkWt'))
    ));
  };
  addMobFallback('evaluateMobilityFallbackW', true);
  addMobFallback('evaluateMobilityFallbackB', false);

  // 5. evaluateMobility(...)
  b.addFunc('evaluateMobility', [
    ['wmc', T_I32], ['bmc', T_I32], ['wFiles', T_I32], ['bFiles', T_I32],
    ['wPawnAtk', T_I64], ['bPawnAtk', T_I64],
    ['wPassHi', T_I64], ['bPassHi', T_I64],
    ['wQueenSq', T_I32], ['bQueenSq', T_I32]
  ], T_VOID, [
    ['mg', T_I32], ['eg', T_I32], ['i', T_I32], ['sq', T_I32], ['t', T_I32],
    ['f', T_I32], ['r', T_I32], ['mob', T_I32], ['bonus', T_I32],
    ['wFirstRook', T_I32], ['bFirstRook', T_I32], ['idx', T_I32],
    ['wAtkCnt', T_I32], ['wAtkWt', T_I32], ['bAtkCnt', T_I32], ['bAtkWt', T_I32],
    ['hits', T_I32], ['kf', T_I32], ['df', T_I32], ['ff', T_I32], ['danger', T_I32],
    ['sameP', T_I32], ['kScale', T_I32], ['wkL', T_I32], ['bkL', T_I32], ['tDiff', T_I32],
    ['allOcc', T_I64], ['notWOcc', T_I64], ['notBOcc', T_I64], ['notWPawnAtk', T_I64], ['notBPawnAtk', T_I64],
    ['wPawnsL', T_I64], ['bPawnsL', T_I64],
    ['att', T_I64], ['rawAtt', T_I64], ['safeWhite', T_I64], ['safeBlack', T_I64], ['wKZone', T_I64], ['bKZone', T_I64], ['fPass', T_I64], ['pieces', T_I64]
  ], () => d.seq(
    d.set('mg', d.i32(0)),
    d.set('eg', d.i32(0)),
    d.set('wFirstRook', d.i32(-1)),
    d.set('bFirstRook', d.i32(-1)),
    d.set('wAtkCnt', d.i32(0)),
    d.set('wAtkWt', d.i32(0)),
    d.set('bAtkCnt', d.i32(0)),
    d.set('bAtkWt', d.i32(0)),
    d.set('wkL', d.gget('wk')),
    d.set('bkL', d.gget('bk')),
    d.set('wPawnsL', d.gget('wPawns')),
    d.set('bPawnsL', d.gget('bPawns')),
    d.set('notWOcc', d.not64(d.gget('wOcc'))),
    d.set('notBOcc', d.not64(d.gget('bOcc'))),
    d.set('notWPawnAtk', d.not64(d.get('wPawnAtk'))),
    d.set('notBPawnAtk', d.not64(d.get('bPawnAtk'))),
    ...(branchlessEval ? [
      d.set('safeWhite',d.i64_and(d.get('notWOcc'),d.get('notBPawnAtk'))),
      d.set('safeBlack',d.i64_and(d.get('notBOcc'),d.get('notWPawnAtk')))
    ]:[]),
    d.set('allOcc', d.i64_or(d.gget('wOcc'), d.gget('bOcc'))),
    d.set('wKZone', d.i64_or(h.ld64A(M.KING_ATK, d.get('bkL')), d.bit64(d.get('bkL')))),
    d.set('wKZone', d.i64_or(d.get('wKZone'), d.i64_shru(d.get('wKZone'), d.i64(8n)))),
    d.set('bKZone', d.i64_or(h.ld64A(M.KING_ATK, d.get('wkL')), d.bit64(d.get('wkL')))),
    d.set('bKZone', d.i64_or(d.get('bKZone'), d.i64_shl(d.get('bKZone'), d.i64(8n)))),

    // White pieces
    d.set('pieces', d.gget('wNonPawn')),
    d.if_(d.leu(d.popcnt64(d.get('pieces')), d.i32(16)), [
      // White knights
      d.set('pieces', d.gget('wKnights')),
      d.while_(d.eqz(d.i64_eqz(d.get('pieces'))),
        h.popLsb('pieces', 'sq'),
        d.set('f', d.and(d.get('sq'), d.i32(7))),
        d.set('r', d.shr(d.get('sq'), d.i32(3))),
        d.if_(d.and(d.and(d.ge(d.get('r'), d.i32(3)), d.le(d.get('r'), d.i32(5))),
          d.and(d.ge(d.get('f'), d.i32(1)), d.le(d.get('f'), d.i32(6)))), [
          d.if_(d.and(
            d.eqz(d.i64_eqz(d.i64_and(d.get('wPawnAtk'), d.bit64(d.get('sq'))))),
            d.i64_eqz(d.i64_and(d.get('bPawnsL'), h.ld64A(M.W_OUTPOST_THREAT, d.get('sq'))))
          ), [
            d.set('mg', d.add(d.get('mg'), d.i32(20))),
            d.set('eg', d.add(d.get('eg'), d.i32(14)))
          ])
        ]),
        ...(branchlessEval ? [d.set('rawAtt',h.ld64A(M.KNIGHT_ATK, d.get('sq'))),d.set('att',d.i64_and(d.get('rawAtt'),d.get('notWOcc')))] : [d.set('att',d.i64_and(h.ld64A(M.KNIGHT_ATK, d.get('sq')),d.get('notWOcc')))]),
        d.set('mob', d.popcnt64(branchlessEval ? d.i64_and(d.get('rawAtt'),d.get('safeWhite')) : d.i64_and(d.get('att'),d.get('notBPawnAtk')))),
        d.set('bonus', d.shl(d.sub(d.get('mob'), d.i32(3)), d.i32(2))),
        d.set('mg', d.add(d.get('mg'), d.get('bonus'))),
        d.set('eg', d.add(d.get('eg'), d.get('bonus'))),
        d.set('hits', d.popcnt64(d.i64_and(d.get('att'), d.get('wKZone')))),
        ...(branchlessEval ? [
          d.set('wAtkCnt',d.add(d.get('wAtkCnt'),d.gt(d.get('hits'),d.i32(0)))),
          d.set('wAtkWt',d.add(d.get('wAtkWt'),d.add(d.mul(d.gt(d.get('hits'),d.i32(0)),d.i32(16)),d.mul(d.get('hits'),d.i32(6)))))
        ] : [d.if_(d.gt(d.get('hits'), d.i32(0)), [
          d.set('wAtkCnt', d.add(d.get('wAtkCnt'), d.i32(1))),
          d.set('wAtkWt', d.add(d.get('wAtkWt'), d.add(d.i32(16), d.mul(d.get('hits'), d.i32(6)))))
        ])])
      ),
      // White bishops
      d.set('pieces', d.gget('wBishops')),
      d.while_(d.eqz(d.i64_eqz(d.get('pieces'))),
        h.popLsb('pieces', 'sq'),
        ...(branchlessEval ? [d.set('rawAtt',d.call('bishopAttacks', d.get('sq'), d.get('allOcc'))),d.set('att',d.i64_and(d.get('rawAtt'),d.get('notWOcc')))] : [d.set('att',d.i64_and(d.call('bishopAttacks', d.get('sq'), d.get('allOcc')),d.get('notWOcc')))]),
        d.if_(d.i64_eqz(d.i64_and(d.get('att'), d.i64_sub(d.get('att'), d.i64(1n)))), [
          d.set('mg', d.sub(d.get('mg'), d.i32(22))),
          d.set('eg', d.sub(d.get('eg'), d.i32(16)))
        ]),
        d.set('mob', d.popcnt64(branchlessEval ? d.i64_and(d.get('rawAtt'),d.get('safeWhite')) : d.i64_and(d.get('att'),d.get('notBPawnAtk')))),
        d.set('bonus', d.shl(d.sub(d.get('mob'), d.i32(5)), d.i32(2))),
        d.set('mg', d.add(d.get('mg'), d.get('bonus'))),
        d.set('eg', d.add(d.get('eg'), d.get('bonus'))),
        d.set('f', d.and(d.get('sq'), d.i32(7))),
        d.set('r', d.shr(d.get('sq'), d.i32(3))),
        d.set('sameP', d.popcnt64(d.i64_and(d.get('wPawnsL'),
          d.ifVal(d.eqz(d.and(d.add(d.get('f'), d.get('r')), d.i32(1))), T_I64, d.i64(EVEN_SQ_64), d.i64(ODD_SQ_64))))),
        d.if_(d.gt(d.get('sameP'), d.i32(3)), [
          d.set('mg', d.sub(d.get('mg'), d.mul(d.sub(d.get('sameP'), d.i32(3)), d.i32(4)))),
          d.set('eg', d.sub(d.get('eg'), d.mul(d.sub(d.get('sameP'), d.i32(3)), d.i32(5))))
        ]),
        d.set('hits', d.popcnt64(d.i64_and(d.get('att'), d.get('wKZone')))),
        ...(branchlessEval ? [
          d.set('wAtkCnt',d.add(d.get('wAtkCnt'),d.gt(d.get('hits'),d.i32(0)))),
          d.set('wAtkWt',d.add(d.get('wAtkWt'),d.add(d.mul(d.gt(d.get('hits'),d.i32(0)),d.i32(18)),d.mul(d.get('hits'),d.i32(6)))))
        ] : [d.if_(d.gt(d.get('hits'), d.i32(0)), [
          d.set('wAtkCnt', d.add(d.get('wAtkCnt'), d.i32(1))),
          d.set('wAtkWt', d.add(d.get('wAtkWt'), d.add(d.i32(18), d.mul(d.get('hits'), d.i32(6)))))
        ])])
      ),
      // White rooks
      d.set('pieces', d.gget('wRooks')),
      d.while_(d.eqz(d.i64_eqz(d.get('pieces'))),
        h.popLsb('pieces', 'sq'),
        d.set('f', d.and(d.get('sq'), d.i32(7))),
        d.set('r', d.shr(d.get('sq'), d.i32(3))),
        d.if_(d.eqz(d.and(d.shru(d.get('wFiles'), d.shl(d.get('f'), d.i32(2))), d.i32(15))), [
          d.if_(d.eqz(d.and(d.shru(d.get('bFiles'), d.shl(d.get('f'), d.i32(2))), d.i32(15))), [
            d.set('mg', d.add(d.get('mg'), d.i32(28))),
            d.set('eg', d.add(d.get('eg'), d.i32(16)))
          ], [
            d.set('mg', d.add(d.get('mg'), d.i32(15))),
            d.set('eg', d.add(d.get('eg'), d.i32(10)))
          ])
        ]),
        d.if_(d.eq(d.get('r'), d.i32(6)), [
          d.set('mg', d.add(d.get('mg'), d.i32(22))),
          d.set('eg', d.add(d.get('eg'), d.i32(20))),
          d.if_(d.eq(d.shr(d.get('bkL'), d.i32(3)), d.i32(7)), [
            d.set('mg', d.add(d.get('mg'), d.i32(10))),
            d.set('eg', d.add(d.get('eg'), d.i32(14)))
          ])
        ]),
        d.set('fPass', d.i64_and(d.get('wPassHi'), h.ld64A(M.FILE_BB, d.get('f')))),
        d.if_(d.and(d.eqz(d.i64_eqz(d.get('fPass'))), d.lt(d.get('sq'), d.ctz64(d.get('fPass')))), [
          d.set('mg', d.add(d.get('mg'), d.i32(12))),
          d.set('eg', d.add(d.get('eg'), d.i32(22)))
        ]),
        d.set('fPass', d.i64_and(d.get('bPassHi'), h.ld64A(M.FILE_BB, d.get('f')))),
        d.if_(d.and(d.eqz(d.i64_eqz(d.get('fPass'))), d.gt(d.get('sq'), d.sub(d.i32(63), d.clz64(d.get('fPass'))))), [
          d.set('mg', d.add(d.get('mg'), d.i32(10))),
          d.set('eg', d.add(d.get('eg'), d.i32(18)))
        ]),
        d.if_(d.lt(d.get('wFirstRook'), d.i32(0)), [
          d.set('wFirstRook', d.get('sq'))
        ], [
          d.set('idx', d.or(d.shl(d.get('wFirstRook'), d.i32(6)), d.get('sq'))),
          d.if_(d.and(d.eq(h.ld8sA(M.LINE_TYPE, d.get('idx')), d.i32(2)),
            d.i64_eqz(d.i64_and(d.get('allOcc'), h.ld64A(M.BETWEEN_BB, d.get('idx'))))), [
            d.set('mg', d.add(d.get('mg'), d.i32(12))),
            d.set('eg', d.add(d.get('eg'), d.i32(10)))
          ])
        ]),
        ...(branchlessEval ? [d.set('rawAtt',d.call('rookAttacks', d.get('sq'), d.get('allOcc'))),d.set('att',d.i64_and(d.get('rawAtt'),d.get('notWOcc')))] : [d.set('att',d.i64_and(d.call('rookAttacks', d.get('sq'), d.get('allOcc')),d.get('notWOcc')))]),
        d.set('mob', d.popcnt64(branchlessEval ? d.i64_and(d.get('rawAtt'),d.get('safeWhite')) : d.i64_and(d.get('att'),d.get('notBPawnAtk')))),
        d.set('mg', d.add(d.get('mg'), d.mul(d.sub(d.get('mob'), d.i32(5)), d.i32(2)))),
        d.set('eg', d.add(d.get('eg'), d.mul(d.sub(d.get('mob'), d.i32(5)), d.i32(3)))),
        d.set('hits', d.popcnt64(d.i64_and(d.get('att'), d.get('wKZone')))),
        ...(branchlessEval ? [
          d.set('wAtkCnt',d.add(d.get('wAtkCnt'),d.gt(d.get('hits'),d.i32(0)))),
          d.set('wAtkWt',d.add(d.get('wAtkWt'),d.add(d.mul(d.gt(d.get('hits'),d.i32(0)),d.i32(24)),d.mul(d.get('hits'),d.i32(8)))))
        ] : [d.if_(d.gt(d.get('hits'), d.i32(0)), [
          d.set('wAtkCnt', d.add(d.get('wAtkCnt'), d.i32(1))),
          d.set('wAtkWt', d.add(d.get('wAtkWt'), d.add(d.i32(24), d.mul(d.get('hits'), d.i32(8)))))
        ])])
      ),
      // White queens
      d.set('pieces', d.gget('wQueens')),
      d.while_(d.eqz(d.i64_eqz(d.get('pieces'))),
        h.popLsb('pieces', 'sq'),
        ...(branchlessEval ? [d.set('rawAtt',d.call('queenAttacks', d.get('sq'), d.get('allOcc'))),d.set('att',d.i64_and(d.get('rawAtt'),d.get('notWOcc')))] : [d.set('att',d.i64_and(d.call('queenAttacks', d.get('sq'), d.get('allOcc')),d.get('notWOcc')))]),
        d.set('mob', d.popcnt64(branchlessEval ? d.i64_and(d.get('rawAtt'),d.get('safeWhite')) : d.i64_and(d.get('att'),d.get('notBPawnAtk')))),
        d.set('mg', d.add(d.get('mg'), d.sub(d.get('mob'), d.i32(7)))),
        d.set('eg', d.add(d.get('eg'), d.sub(d.get('mob'), d.i32(7)))),
        d.set('hits', d.popcnt64(d.i64_and(d.get('att'), d.get('wKZone')))),
        ...(branchlessEval ? [
          d.set('wAtkCnt',d.add(d.get('wAtkCnt'),d.gt(d.get('hits'),d.i32(0)))),
          d.set('wAtkWt',d.add(d.get('wAtkWt'),d.add(d.mul(d.gt(d.get('hits'),d.i32(0)),d.i32(28)),d.mul(d.get('hits'),d.i32(8)))))
        ] : [d.if_(d.gt(d.get('hits'), d.i32(0)), [
          d.set('wAtkCnt', d.add(d.get('wAtkCnt'), d.i32(1))),
          d.set('wAtkWt', d.add(d.get('wAtkWt'), d.add(d.i32(28), d.mul(d.get('hits'), d.i32(8)))))
        ])])
      )
    ], [
      d.call('evaluateMobilityFallbackW', d.get('wmc'), d.get('pieces'), d.get('wFiles'), d.get('bFiles'),
        d.get('wPawnAtk'), d.get('bPawnsL'), d.get('wPawnsL'),
        d.get('notWOcc'), d.get('notBPawnAtk'), d.get('wKZone'),
        d.get('wPassHi'), d.get('bPassHi'), d.get('allOcc'),
        d.get('wAtkCnt'), d.get('wAtkWt'), d.get('wFirstRook'), d.get('mg'), d.get('eg')),
      d.set('mg', d.gget('evalResMg')),
      d.set('eg', d.gget('evalResEg')),
      d.set('wAtkCnt', h.ld32A(M.out, d.i32(26))),
      d.set('wAtkWt', h.ld32A(M.out, d.i32(27)))
    ]),

    // Black pieces
    d.set('pieces', d.gget('bNonPawn')),
    d.if_(d.leu(d.popcnt64(d.get('pieces')), d.i32(16)), [
      // Black knights
      d.set('pieces', d.gget('bKnights')),
      d.while_(d.eqz(d.i64_eqz(d.get('pieces'))),
        h.popLsb('pieces', 'sq'),
        d.set('f', d.and(d.get('sq'), d.i32(7))),
        d.set('r', d.shr(d.get('sq'), d.i32(3))),
        d.if_(d.and(d.and(d.ge(d.get('r'), d.i32(2)), d.le(d.get('r'), d.i32(4))),
          d.and(d.ge(d.get('f'), d.i32(1)), d.le(d.get('f'), d.i32(6)))), [
          d.if_(d.and(
            d.eqz(d.i64_eqz(d.i64_and(d.get('bPawnAtk'), d.bit64(d.get('sq'))))),
            d.i64_eqz(d.i64_and(d.get('wPawnsL'), h.ld64A(M.B_OUTPOST_THREAT, d.get('sq'))))
          ), [
            d.set('mg', d.sub(d.get('mg'), d.i32(20))),
            d.set('eg', d.sub(d.get('eg'), d.i32(14)))
          ])
        ]),
        ...(branchlessEval ? [d.set('rawAtt',h.ld64A(M.KNIGHT_ATK, d.get('sq'))),d.set('att',d.i64_and(d.get('rawAtt'),d.get('notBOcc')))] : [d.set('att',d.i64_and(h.ld64A(M.KNIGHT_ATK, d.get('sq')),d.get('notBOcc')))]),
        d.set('mob', d.popcnt64(branchlessEval ? d.i64_and(d.get('rawAtt'),d.get('safeBlack')) : d.i64_and(d.get('att'),d.get('notWPawnAtk')))),
        d.set('bonus', d.shl(d.sub(d.get('mob'), d.i32(3)), d.i32(2))),
        d.set('mg', d.sub(d.get('mg'), d.get('bonus'))),
        d.set('eg', d.sub(d.get('eg'), d.get('bonus'))),
        d.set('hits', d.popcnt64(d.i64_and(d.get('att'), d.get('bKZone')))),
        ...(branchlessEval ? [
          d.set('bAtkCnt',d.add(d.get('bAtkCnt'),d.gt(d.get('hits'),d.i32(0)))),
          d.set('bAtkWt',d.add(d.get('bAtkWt'),d.add(d.mul(d.gt(d.get('hits'),d.i32(0)),d.i32(16)),d.mul(d.get('hits'),d.i32(6)))))
        ] : [d.if_(d.gt(d.get('hits'), d.i32(0)), [
          d.set('bAtkCnt', d.add(d.get('bAtkCnt'), d.i32(1))),
          d.set('bAtkWt', d.add(d.get('bAtkWt'), d.add(d.i32(16), d.mul(d.get('hits'), d.i32(6)))))
        ])])
      ),
      // Black bishops
      d.set('pieces', d.gget('bBishops')),
      d.while_(d.eqz(d.i64_eqz(d.get('pieces'))),
        h.popLsb('pieces', 'sq'),
        ...(branchlessEval ? [d.set('rawAtt',d.call('bishopAttacks', d.get('sq'), d.get('allOcc'))),d.set('att',d.i64_and(d.get('rawAtt'),d.get('notBOcc')))] : [d.set('att',d.i64_and(d.call('bishopAttacks', d.get('sq'), d.get('allOcc')),d.get('notBOcc')))]),
        d.if_(d.i64_eqz(d.i64_and(d.get('att'), d.i64_sub(d.get('att'), d.i64(1n)))), [
          d.set('mg', d.add(d.get('mg'), d.i32(22))),
          d.set('eg', d.add(d.get('eg'), d.i32(16)))
        ]),
        d.set('mob', d.popcnt64(branchlessEval ? d.i64_and(d.get('rawAtt'),d.get('safeBlack')) : d.i64_and(d.get('att'),d.get('notWPawnAtk')))),
        d.set('bonus', d.shl(d.sub(d.get('mob'), d.i32(5)), d.i32(2))),
        d.set('mg', d.sub(d.get('mg'), d.get('bonus'))),
        d.set('eg', d.sub(d.get('eg'), d.get('bonus'))),
        d.set('f', d.and(d.get('sq'), d.i32(7))),
        d.set('r', d.shr(d.get('sq'), d.i32(3))),
        d.set('sameP', d.popcnt64(d.i64_and(d.get('bPawnsL'),
          d.ifVal(d.eqz(d.and(d.add(d.get('f'), d.get('r')), d.i32(1))), T_I64, d.i64(EVEN_SQ_64), d.i64(ODD_SQ_64))))),
        d.if_(d.gt(d.get('sameP'), d.i32(3)), [
          d.set('mg', d.add(d.get('mg'), d.mul(d.sub(d.get('sameP'), d.i32(3)), d.i32(4)))),
          d.set('eg', d.add(d.get('eg'), d.mul(d.sub(d.get('sameP'), d.i32(3)), d.i32(5))))
        ]),
        d.set('hits', d.popcnt64(d.i64_and(d.get('att'), d.get('bKZone')))),
        ...(branchlessEval ? [
          d.set('bAtkCnt',d.add(d.get('bAtkCnt'),d.gt(d.get('hits'),d.i32(0)))),
          d.set('bAtkWt',d.add(d.get('bAtkWt'),d.add(d.mul(d.gt(d.get('hits'),d.i32(0)),d.i32(18)),d.mul(d.get('hits'),d.i32(6)))))
        ] : [d.if_(d.gt(d.get('hits'), d.i32(0)), [
          d.set('bAtkCnt', d.add(d.get('bAtkCnt'), d.i32(1))),
          d.set('bAtkWt', d.add(d.get('bAtkWt'), d.add(d.i32(18), d.mul(d.get('hits'), d.i32(6)))))
        ])])
      ),
      // Black rooks
      d.set('pieces', d.gget('bRooks')),
      d.while_(d.eqz(d.i64_eqz(d.get('pieces'))),
        h.popLsb('pieces', 'sq'),
        d.set('f', d.and(d.get('sq'), d.i32(7))),
        d.set('r', d.shr(d.get('sq'), d.i32(3))),
        d.if_(d.eqz(d.and(d.shru(d.get('bFiles'), d.shl(d.get('f'), d.i32(2))), d.i32(15))), [
          d.if_(d.eqz(d.and(d.shru(d.get('wFiles'), d.shl(d.get('f'), d.i32(2))), d.i32(15))), [
            d.set('mg', d.sub(d.get('mg'), d.i32(28))),
            d.set('eg', d.sub(d.get('eg'), d.i32(16)))
          ], [
            d.set('mg', d.sub(d.get('mg'), d.i32(15))),
            d.set('eg', d.sub(d.get('eg'), d.i32(10)))
          ])
        ]),
        d.if_(d.eq(d.get('r'), d.i32(1)), [
          d.set('mg', d.sub(d.get('mg'), d.i32(22))),
          d.set('eg', d.sub(d.get('eg'), d.i32(20))),
          d.if_(d.eq(d.shr(d.get('wkL'), d.i32(3)), d.i32(0)), [
            d.set('mg', d.sub(d.get('mg'), d.i32(10))),
            d.set('eg', d.sub(d.get('eg'), d.i32(14)))
          ])
        ]),
        d.set('fPass', d.i64_and(d.get('bPassHi'), h.ld64A(M.FILE_BB, d.get('f')))),
        d.if_(d.and(d.eqz(d.i64_eqz(d.get('fPass'))), d.gt(d.get('sq'), d.sub(d.i32(63), d.clz64(d.get('fPass'))))), [
          d.set('mg', d.sub(d.get('mg'), d.i32(12))),
          d.set('eg', d.sub(d.get('eg'), d.i32(22)))
        ]),
        d.set('fPass', d.i64_and(d.get('wPassHi'), h.ld64A(M.FILE_BB, d.get('f')))),
        d.if_(d.and(d.eqz(d.i64_eqz(d.get('fPass'))), d.lt(d.get('sq'), d.ctz64(d.get('fPass')))), [
          d.set('mg', d.sub(d.get('mg'), d.i32(10))),
          d.set('eg', d.sub(d.get('eg'), d.i32(18)))
        ]),
        d.if_(d.lt(d.get('bFirstRook'), d.i32(0)), [
          d.set('bFirstRook', d.get('sq'))
        ], [
          d.set('idx', d.or(d.shl(d.get('bFirstRook'), d.i32(6)), d.get('sq'))),
          d.if_(d.and(d.eq(h.ld8sA(M.LINE_TYPE, d.get('idx')), d.i32(2)),
            d.i64_eqz(d.i64_and(d.get('allOcc'), h.ld64A(M.BETWEEN_BB, d.get('idx'))))), [
            d.set('mg', d.sub(d.get('mg'), d.i32(12))),
            d.set('eg', d.sub(d.get('eg'), d.i32(10)))
          ])
        ]),
        ...(branchlessEval ? [d.set('rawAtt',d.call('rookAttacks', d.get('sq'), d.get('allOcc'))),d.set('att',d.i64_and(d.get('rawAtt'),d.get('notBOcc')))] : [d.set('att',d.i64_and(d.call('rookAttacks', d.get('sq'), d.get('allOcc')),d.get('notBOcc')))]),
        d.set('mob', d.popcnt64(branchlessEval ? d.i64_and(d.get('rawAtt'),d.get('safeBlack')) : d.i64_and(d.get('att'),d.get('notWPawnAtk')))),
        d.set('mg', d.sub(d.get('mg'), d.mul(d.sub(d.get('mob'), d.i32(5)), d.i32(2)))),
        d.set('eg', d.sub(d.get('eg'), d.mul(d.sub(d.get('mob'), d.i32(5)), d.i32(3)))),
        d.set('hits', d.popcnt64(d.i64_and(d.get('att'), d.get('bKZone')))),
        ...(branchlessEval ? [
          d.set('bAtkCnt',d.add(d.get('bAtkCnt'),d.gt(d.get('hits'),d.i32(0)))),
          d.set('bAtkWt',d.add(d.get('bAtkWt'),d.add(d.mul(d.gt(d.get('hits'),d.i32(0)),d.i32(24)),d.mul(d.get('hits'),d.i32(8)))))
        ] : [d.if_(d.gt(d.get('hits'), d.i32(0)), [
          d.set('bAtkCnt', d.add(d.get('bAtkCnt'), d.i32(1))),
          d.set('bAtkWt', d.add(d.get('bAtkWt'), d.add(d.i32(24), d.mul(d.get('hits'), d.i32(8)))))
        ])])
      ),
      // Black queens
      d.set('pieces', d.gget('bQueens')),
      d.while_(d.eqz(d.i64_eqz(d.get('pieces'))),
        h.popLsb('pieces', 'sq'),
        ...(branchlessEval ? [d.set('rawAtt',d.call('queenAttacks', d.get('sq'), d.get('allOcc'))),d.set('att',d.i64_and(d.get('rawAtt'),d.get('notBOcc')))] : [d.set('att',d.i64_and(d.call('queenAttacks', d.get('sq'), d.get('allOcc')),d.get('notBOcc')))]),
        d.set('mob', d.popcnt64(branchlessEval ? d.i64_and(d.get('rawAtt'),d.get('safeBlack')) : d.i64_and(d.get('att'),d.get('notWPawnAtk')))),
        d.set('mg', d.sub(d.get('mg'), d.sub(d.get('mob'), d.i32(7)))),
        d.set('eg', d.sub(d.get('eg'), d.sub(d.get('mob'), d.i32(7)))),
        d.set('hits', d.popcnt64(d.i64_and(d.get('att'), d.get('bKZone')))),
        ...(branchlessEval ? [
          d.set('bAtkCnt',d.add(d.get('bAtkCnt'),d.gt(d.get('hits'),d.i32(0)))),
          d.set('bAtkWt',d.add(d.get('bAtkWt'),d.add(d.mul(d.gt(d.get('hits'),d.i32(0)),d.i32(28)),d.mul(d.get('hits'),d.i32(8)))))
        ] : [d.if_(d.gt(d.get('hits'), d.i32(0)), [
          d.set('bAtkCnt', d.add(d.get('bAtkCnt'), d.i32(1))),
          d.set('bAtkWt', d.add(d.get('bAtkWt'), d.add(d.i32(28), d.mul(d.get('hits'), d.i32(8)))))
        ])])
      )
    ], [
      d.call('evaluateMobilityFallbackB', d.get('bmc'), d.get('pieces'), d.get('bFiles'), d.get('wFiles'),
        d.get('bPawnAtk'), d.get('wPawnsL'), d.get('bPawnsL'),
        d.get('notBOcc'), d.get('notWPawnAtk'), d.get('bKZone'),
        d.get('bPassHi'), d.get('wPassHi'), d.get('allOcc'),
        d.get('bAtkCnt'), d.get('bAtkWt'), d.get('bFirstRook'), d.get('mg'), d.get('eg')),
      d.set('mg', d.gget('evalResMg')),
      d.set('eg', d.gget('evalResEg')),
      d.set('bAtkCnt', h.ld32A(M.out, d.i32(26))),
      d.set('bAtkWt', h.ld32A(M.out, d.i32(27)))
    ]),

    // Direct pawn threats against enemy non-pawn pieces
    d.set('tDiff', d.sub(
      d.popcnt64(d.i64_and(d.get('wPawnAtk'), d.gget('bNonPawn'))),
      d.popcnt64(d.i64_and(d.get('bPawnAtk'), d.gget('wNonPawn')))
    )),
    d.if_(d.ne(d.get('tDiff'), d.i32(0)), [
      d.set('mg', d.add(d.get('mg'), d.mul(d.get('tDiff'), d.i32(16)))),
      d.set('eg', d.add(d.get('eg'), d.mul(d.get('tDiff'), d.i32(12))))
    ]),

    // Unconditional king exposure & storm danger (v6.4)
    d.if_(d.ge(d.get('wQueenSq'), d.i32(0)), [
      d.set('danger', d.call('kingExposure', d.get('bkL'), d.i32(-1), d.get('bPawnsL'), d.get('wPawnsL'))),
      d.set('wAtkWt', d.add(d.get('wAtkWt'), d.div(d.get('danger'), d.i32(3)))),
      d.set('mg', d.add(d.get('mg'), d.get('danger')))
    ]),
    d.if_(d.ge(d.get('bQueenSq'), d.i32(0)), [
      d.set('danger', d.call('kingExposure', d.get('wkL'), d.i32(1), d.get('wPawnsL'), d.get('bPawnsL'))),
      d.set('bAtkWt', d.add(d.get('bAtkWt'), d.div(d.get('danger'), d.i32(3)))),
      d.set('mg', d.sub(d.get('mg'), d.get('danger')))
    ]),

    d.set('kScale', h.ld32A(M.params, d.i32(7))),
    d.if_(d.le(d.get('kScale'), d.i32(0)), [d.set('kScale', d.i32(100))]),

    d.if_(d.and(d.ge(d.get('wQueenSq'), d.i32(0)), d.ge(d.get('wAtkCnt'), d.i32(2))), [
      d.set('kf', d.and(d.gget('bk'), d.i32(7))),
      d.for_('df', d.i32(-1), d.le(d.get('df'), d.i32(1)), d.add(d.get('df'), d.i32(1)),
        d.set('ff', d.add(d.get('kf'), d.get('df'))),
        d.if_(d.and(d.ge(d.get('ff'), d.i32(0)), d.le(d.get('ff'), d.i32(7))), [
          d.if_(d.eqz(d.and(d.shru(d.get('bFiles'), d.shl(d.get('ff'), d.i32(2))), d.i32(15))), [
            d.set('wAtkWt', d.add(d.get('wAtkWt'), d.ifVal(d.eqz(d.get('df')), T_I32, d.i32(12), d.i32(8))))
          ])
        ])
      ),
      d.set('danger', d.min32(d.i32(120), d.div(d.mul(d.get('wAtkWt'), d.get('wAtkWt')), d.i32(210)))),
      d.set('danger', d.div(d.mul(d.get('danger'), d.get('kScale')), d.i32(100))),
      d.set('mg', d.add(d.get('mg'), d.get('danger'))),
      d.set('eg', d.add(d.get('eg'), d.div(d.get('danger'), d.i32(4))))
    ]),

    d.if_(d.and(d.ge(d.get('bQueenSq'), d.i32(0)), d.ge(d.get('bAtkCnt'), d.i32(2))), [
      d.set('kf', d.and(d.gget('wk'), d.i32(7))),
      d.for_('df', d.i32(-1), d.le(d.get('df'), d.i32(1)), d.add(d.get('df'), d.i32(1)),
        d.set('ff', d.add(d.get('kf'), d.get('df'))),
        d.if_(d.and(d.ge(d.get('ff'), d.i32(0)), d.le(d.get('ff'), d.i32(7))), [
          d.if_(d.eqz(d.and(d.shru(d.get('wFiles'), d.shl(d.get('ff'), d.i32(2))), d.i32(15))), [
            d.set('bAtkWt', d.add(d.get('bAtkWt'), d.ifVal(d.eqz(d.get('df')), T_I32, d.i32(12), d.i32(8))))
          ])
        ])
      ),
      d.set('danger', d.min32(d.i32(120), d.div(d.mul(d.get('bAtkWt'), d.get('bAtkWt')), d.i32(210)))),
      d.set('danger', d.div(d.mul(d.get('danger'), d.get('kScale')), d.i32(100))),
      d.set('mg', d.sub(d.get('mg'), d.get('danger'))),
      d.set('eg', d.sub(d.get('eg'), d.div(d.get('danger'), d.i32(4))))
    ]),

    d.gset('evalResMg', d.get('mg')),
    d.gset('evalResEg', d.get('eg'))
  ));

  // 6. evaluateOpeningAndShield(...) -> i32
  b.addFunc('evaluateOpeningAndShield', [
    ['phase', T_I32], ['wMinorsHome', T_I32], ['bMinorsHome', T_I32], ['wQueenSq', T_I32], ['bQueenSq', T_I32],
    ['wFiles', T_I32], ['bFiles', T_I32], ['wPawnAtk', T_I64], ['bPawnAtk', T_I64]
  ], T_I32, [
    ['mg', T_I32], ['kf', T_I32], ['kr', T_I32], ['window', T_I32], ['first', T_I32], ['second', T_I32],
    ['shield', T_I32], ['nonempty', T_I32]
  ], () => d.seq(
    d.set('mg', d.i32(0)),
    d.if_(d.ge(d.get('phase'), d.i32(12)), [
      d.set('mg', d.sub(d.get('mg'), d.add(d.mul(d.get('wMinorsHome'), d.i32(26)), d.ifVal(d.ge(d.get('wMinorsHome'), d.i32(3)), T_I32, d.i32(24), d.i32(0))))),
      d.set('mg', d.add(d.get('mg'), d.add(d.mul(d.get('bMinorsHome'), d.i32(26)), d.ifVal(d.ge(d.get('bMinorsHome'), d.i32(3)), T_I32, d.i32(24), d.i32(0))))),

      scoreIf(d.eq(h.getBoard(d.i32(18)), d.i32(2)), 16),
      scoreIf(d.eq(h.getBoard(d.i32(21)), d.i32(2)), 16),
      scoreIf(d.eq(h.getBoard(d.i32(26)), d.i32(3)), 18),
      scoreIf(d.eq(h.getBoard(d.i32(29)), d.i32(3)), 18),
      scoreIf(d.eq(h.getBoard(d.i32(42)), d.i32(-2)), -16),
      scoreIf(d.eq(h.getBoard(d.i32(45)), d.i32(-2)), -16),
      scoreIf(d.eq(h.getBoard(d.i32(34)), d.i32(-3)), -18),
      scoreIf(d.eq(h.getBoard(d.i32(37)), d.i32(-3)), -18),

      d.if_(d.and(d.ge(d.get('wQueenSq'), d.i32(0)), d.and(d.ne(d.get('wQueenSq'), d.i32(3)), d.ge(d.get('wMinorsHome'), d.i32(2)))), [
        d.set('mg', d.sub(d.get('mg'), d.i32(28)))
      ]),
      d.if_(d.and(d.ge(d.get('bQueenSq'), d.i32(0)), d.and(d.ne(d.get('bQueenSq'), d.i32(59)), d.ge(d.get('bMinorsHome'), d.i32(2)))), [
        d.set('mg', d.add(d.get('mg'), d.i32(28)))
      ]),

      scoreIf(d.and(d.eq(h.getBoard(d.i32(11)), d.i32(1)), d.gt(h.getBoard(d.i32(19)), d.i32(0))), -40),
      scoreIf(d.and(d.eq(h.getBoard(d.i32(12)), d.i32(1)), d.gt(h.getBoard(d.i32(20)), d.i32(0))), -40),
      scoreIf(d.and(d.eq(h.getBoard(d.i32(11)), d.i32(1)), d.and(d.eq(h.getBoard(d.i32(2)), d.i32(3)), d.ne(h.getBoard(d.i32(9)), d.i32(1)))), -16),
      scoreIf(d.and(d.eq(h.getBoard(d.i32(12)), d.i32(1)), d.and(d.eq(h.getBoard(d.i32(5)), d.i32(3)), d.ne(h.getBoard(d.i32(14)), d.i32(1)))), -16),
      scoreIf(d.and(d.gt(h.getBoard(d.i32(11)), d.i32(1)), d.eq(h.getBoard(d.i32(2)), d.i32(3))), -18),
      scoreIf(d.and(d.gt(h.getBoard(d.i32(12)), d.i32(1)), d.eq(h.getBoard(d.i32(5)), d.i32(3))), -18),
      scoreIf(d.and(d.eq(h.getBoard(d.i32(10)), d.i32(1)), d.and(d.eq(h.getBoard(d.i32(18)), d.i32(2)), d.ne(h.getBoard(d.i32(28)), d.i32(1)))), -14),

      scoreIf(d.and(d.eq(h.getBoard(d.i32(51)), d.i32(-1)), d.lt(h.getBoard(d.i32(43)), d.i32(0))), 40),
      scoreIf(d.and(d.eq(h.getBoard(d.i32(52)), d.i32(-1)), d.lt(h.getBoard(d.i32(44)), d.i32(0))), 40),
      scoreIf(d.and(d.eq(h.getBoard(d.i32(51)), d.i32(-1)), d.and(d.eq(h.getBoard(d.i32(58)), d.i32(-3)), d.ne(h.getBoard(d.i32(49)), d.i32(-1)))), 16),
      scoreIf(d.and(d.eq(h.getBoard(d.i32(52)), d.i32(-1)), d.and(d.eq(h.getBoard(d.i32(61)), d.i32(-3)), d.ne(h.getBoard(d.i32(54)), d.i32(-1)))), 16),
      scoreIf(d.and(d.lt(h.getBoard(d.i32(51)), d.i32(-1)), d.eq(h.getBoard(d.i32(58)), d.i32(-3))), 18),
      scoreIf(d.and(d.lt(h.getBoard(d.i32(52)), d.i32(-1)), d.eq(h.getBoard(d.i32(61)), d.i32(-3))), 18),
      scoreIf(d.and(d.eq(h.getBoard(d.i32(50)), d.i32(-1)), d.and(d.eq(h.getBoard(d.i32(42)), d.i32(-2)), d.ne(h.getBoard(d.i32(36)), d.i32(-1)))), 14),

      scoreIf(d.eq(h.getBoard(d.i32(27)), d.i32(1)), 18),
      scoreIf(d.eq(h.getBoard(d.i32(28)), d.i32(1)), 18),
      scoreIf(d.eq(h.getBoard(d.i32(35)), d.i32(-1)), -18),
      scoreIf(d.eq(h.getBoard(d.i32(36)), d.i32(-1)), -18),
      scoreIf(d.eqz(d.i64_eqz(d.i64_and(d.get('wPawnAtk'), d.bit64(d.i32(27))))), 5),
      scoreIf(d.eqz(d.i64_eqz(d.i64_and(d.get('wPawnAtk'), d.bit64(d.i32(28))))), 5),
      scoreIf(d.eqz(d.i64_eqz(d.i64_and(d.get('wPawnAtk'), d.bit64(d.i32(35))))), 7),
      scoreIf(d.eqz(d.i64_eqz(d.i64_and(d.get('wPawnAtk'), d.bit64(d.i32(36))))), 7),
      scoreIf(d.eqz(d.i64_eqz(d.i64_and(d.get('bPawnAtk'), d.bit64(d.i32(27))))), -7),
      scoreIf(d.eqz(d.i64_eqz(d.i64_and(d.get('bPawnAtk'), d.bit64(d.i32(28))))), -7),
      scoreIf(d.eqz(d.i64_eqz(d.i64_and(d.get('bPawnAtk'), d.bit64(d.i32(35))))), -5),
      scoreIf(d.eqz(d.i64_eqz(d.i64_and(d.get('bPawnAtk'), d.bit64(d.i32(36))))), -5),

      d.if_(d.and(d.eqz(d.and(d.gget('castling'), d.i32(3))), d.and(d.ge(d.get('wQueenSq'), d.i32(0)), d.ge(d.get('bQueenSq'), d.i32(0)))), [
        d.set('kf', d.and(d.gget('wk'), d.i32(7))),
        d.set('kr', d.shr(d.gget('wk'), d.i32(3))),
        d.if_(d.and(d.le(d.get('kr'), d.i32(1)), d.and(d.ge(d.get('kf'), d.i32(3)), d.le(d.get('kf'), d.i32(5)))), [
          d.set('mg', d.sub(d.get('mg'), d.i32(34)))
        ])
      ]),
      d.if_(d.and(d.eqz(d.and(d.gget('castling'), d.i32(12))), d.and(d.ge(d.get('wQueenSq'), d.i32(0)), d.ge(d.get('bQueenSq'), d.i32(0)))), [
        d.set('kf', d.and(d.gget('bk'), d.i32(7))),
        d.set('kr', d.shr(d.gget('bk'), d.i32(3))),
        d.if_(d.and(d.ge(d.get('kr'), d.i32(6)), d.and(d.ge(d.get('kf'), d.i32(3)), d.le(d.get('kf'), d.i32(5)))), [
          d.set('mg', d.add(d.get('mg'), d.i32(34)))
        ])
      ])
    ]),

    d.set('kf', d.and(d.gget('wk'), d.i32(7))),
    d.set('kr', d.shr(d.gget('wk'), d.i32(3))),
    pawnShield(1),
    d.set('kf', d.and(d.gget('bk'), d.i32(7))),
    d.set('kr', d.shr(d.gget('bk'), d.i32(3))),
    pawnShield(-1),

    d.get('mg')
  ));

  // 7. evaluatePassedKingRace(wPass, bPass) -> i32
  b.addFunc('evaluatePassedKingRace', [['wPass', T_I64], ['bPass', T_I64]], T_I32, [
    ['eg', T_I32], ['sq', T_I32], ['f', T_I32], ['r', T_I32], ['ed', T_I32], ['od', T_I32],
    ['wkf', T_I32], ['wkr', T_I32], ['bkf', T_I32], ['bkr', T_I32]
  ], () => d.seq(
    d.set('eg', d.i32(0)),
    d.set('wkf', d.and(d.gget('wk'), d.i32(7))),
    d.set('wkr', d.shr(d.gget('wk'), d.i32(3))),
    d.set('bkf', d.and(d.gget('bk'), d.i32(7))),
    d.set('bkr', d.shr(d.gget('bk'), d.i32(3))),
    d.while_(d.eqz(d.i64_eqz(d.get('wPass'))),
      h.popLsb('wPass', 'sq'),
      d.set('f', d.and(d.get('sq'), d.i32(7))),
      d.set('r', d.shr(d.get('sq'), d.i32(3))),
      d.set('ed', d.max32(d.abs32(d.sub(d.get('bkf'), d.get('f'))), d.abs32(d.sub(d.i32(7), d.get('bkr'))))),
      d.set('od', d.max32(d.abs32(d.sub(d.get('wkf'), d.get('f'))), d.abs32(d.sub(d.i32(7), d.get('wkr'))))),
      d.set('eg', d.add(d.get('eg'), d.mul(d.mul(d.sub(d.get('ed'), d.get('od')), d.get('r')), d.i32(3)))),
      d.if_(d.eqz(h.getBoard(d.add(d.get('sq'), d.i32(8)))), [d.set('eg', d.add(d.get('eg'), d.shl(d.get('r'), d.i32(2))))])
    ),
    d.while_(d.eqz(d.i64_eqz(d.get('bPass'))),
      h.popLsb('bPass', 'sq'),
      d.set('f', d.and(d.get('sq'), d.i32(7))),
      d.set('r', d.sub(d.i32(7), d.shr(d.get('sq'), d.i32(3)))),
      d.set('ed', d.max32(d.abs32(d.sub(d.get('wkf'), d.get('f'))), d.get('wkr'))),
      d.set('od', d.max32(d.abs32(d.sub(d.get('bkf'), d.get('f'))), d.get('bkr'))),
      d.set('eg', d.sub(d.get('eg'), d.mul(d.mul(d.sub(d.get('ed'), d.get('od')), d.get('r')), d.i32(3)))),
      d.if_(d.eqz(h.getBoard(d.sub(d.get('sq'), d.i32(8)))), [d.set('eg', d.sub(d.get('eg'), d.shl(d.get('r'), d.i32(2))))])
    ),
    d.get('eg')
  ));

  // 8. passerRacePressure(...)
  b.addFunc('passerRacePressure', [
    ['passers', T_I64], ['side', T_I32], ['defenderKing', T_I32], ['defenderPieces', T_I64]
  ], T_I32, [
    ['sq', T_I32], ['file', T_I32], ['rank', T_I32], ['advance', T_I32],
    ['defenderRank', T_I32], ['defenderFile', T_I32], ['promoRank', T_I32], ['promoSteps', T_I32],
    ['fileDist', T_I32], ['tempo', T_I32], ['reachable', T_I32], ['score', T_I32], ['stop', T_I32],
    ['remaining', T_I64], ['lane', T_I64], ['occupied', T_I64], ['nearby', T_I64]
  ], () => d.seq(
    d.set('score', d.i32(0)),
    d.set('occupied', d.i64_or(d.gget('wOcc'), d.gget('bOcc'))),
    d.set('defenderFile', d.and(d.get('defenderKing'), d.i32(7))),
    d.set('defenderRank', d.shru(d.get('defenderKing'), d.i32(3))),
    d.set('promoRank', d.ifVal(d.gt(d.get('side'), d.i32(0)), T_I32, d.i32(7), d.i32(0))),
    d.set('tempo', d.eq(d.gget('side'), d.neg(d.get('side')))),
    d.set('remaining', d.get('passers')),
    d.while_(d.eqz(d.i64_eqz(d.get('remaining'))),
      h.popLsb('remaining', 'sq'),
      d.set('file', d.and(d.get('sq'), d.i32(7))),
      d.set('rank', d.shru(d.get('sq'), d.i32(3))),
      d.set('advance', d.sub(d.ifVal(d.gt(d.get('side'), d.i32(0)), T_I32,
        d.get('rank'), d.sub(d.i32(7), d.get('rank'))), d.i32(3))),
      d.if_(d.gt(d.get('advance'), d.i32(0)), [
        d.set('lane', d.i64_and(h.ld64A(M.FILE_BB, d.get('file')),
          d.ifVal(d.gt(d.get('side'), d.i32(0)), T_I64,
            d.i64_shl(d.i64(-256n), d.ext_u(d.shl(d.get('rank'), d.i32(3)))),
            d.i64_sub(d.bit64(d.shl(d.get('rank'), d.i32(3))), d.i64(1n))))),
        d.set('stop', h.getBoard(d.add(d.get('sq'), d.shl(d.get('side'), d.i32(3))))),
        d.if_(d.i64_eqz(d.i64_and(d.get('occupied'), d.get('lane'))), [
          d.set('score', d.add(d.get('score'), d.mul(d.get('advance'), d.i32(10)))),
          d.set('fileDist', d.abs32(d.sub(d.get('defenderFile'), d.get('file')))),
          d.set('promoSteps', d.abs32(d.sub(d.get('promoRank'), d.get('rank')))),
          d.set('reachable', d.le(
            d.max32(d.get('fileDist'), d.abs32(d.sub(d.get('defenderRank'), d.get('promoRank')))),
            d.add(d.get('promoSteps'), d.get('tempo'))
          )),
          d.if_(d.eqz(d.get('reachable')), [
            d.set('score', d.add(d.get('score'), d.mul(d.get('advance'),
              d.ifVal(d.i64_eqz(d.get('defenderPieces')), T_I32, d.i32(35), d.i32(14)))))
          ])
        ], [
          d.if_(d.ne(d.get('stop'), d.i32(0)), [
            d.set('score', d.sub(d.get('score'), d.mul(d.get('advance'), d.i32(10))))
          ])
        ]),
        d.set('nearby', d.i64_and(
          d.i64_shl(d.i64(-1n), d.ext_u(d.shl(d.max32(d.i32(0), d.sub(d.get('rank'), d.i32(2))), d.i32(3)))),
          d.i64_shru(d.i64(-1n), d.ext_u(d.shl(d.max32(d.i32(0), d.sub(d.i32(5), d.get('rank'))), d.i32(3)))))),
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('nearby'),
          d.i64_and(d.get('passers'), h.ld64A(M.ADJ_FILE, d.get('file')))))), [
          d.set('score', d.add(d.get('score'), d.mul(d.get('advance'), d.i32(12))))
        ])
      ])
    ),
    d.get('score')
  ));

  // 9. evaluateEndgameDrive(eg) -> i32
  b.addFunc('evaluateEndgameDrive', [['eg', T_I32]], T_I32, [
    ['winner', T_I32], ['winKing', T_I32], ['loseKing', T_I32], ['edge', T_I32], ['prox', T_I32], ['drv', T_I32]
  ], () => d.seq(
    d.set('winner', d.ifVal(d.gt(d.get('eg'), d.i32(0)), T_I32, d.i32(1), d.i32(-1))),
    d.set('winKing', d.ifVal(d.gt(d.get('winner'), d.i32(0)), T_I32, d.gget('wk'), d.gget('bk'))),
    d.set('loseKing', d.ifVal(d.gt(d.get('winner'), d.i32(0)), T_I32, d.gget('bk'), d.gget('wk'))),
    d.set('edge', d.max32(
      d.abs32(d.sub(d.shl(d.and(d.get('loseKing'), d.i32(7)), d.i32(1)), d.i32(7))),
      d.abs32(d.sub(d.shl(d.shr(d.get('loseKing'), d.i32(3)), d.i32(1)), d.i32(7)))
    )),
    d.set('prox', d.sub(d.i32(14), d.add(
      d.abs32(d.sub(d.and(d.get('winKing'), d.i32(7)), d.and(d.get('loseKing'), d.i32(7)))),
      d.abs32(d.sub(d.shr(d.get('winKing'), d.i32(3)), d.shr(d.get('loseKing'), d.i32(3))))
    ))),
    d.set('drv', d.add(d.mul(d.get('edge'), d.i32(14)), d.shl(d.get('prox'), d.i32(3)))),
    d.if_(d.lt(d.abs32(d.get('eg')), d.i32(450)), [
      d.set('drv', d.div(d.mul(d.get('drv'), d.sub(d.abs32(d.get('eg')), d.i32(180))), d.i32(270)))
    ]),
    d.mul(d.get('winner'), d.get('drv'))
  ));

  // 10. evaluateSpaceAndLevers(wPawnAtk, bPawnAtk) -> i32
  b.addFunc('evaluateSpaceAndLevers', [['wPawnAtk', T_I64], ['bPawnAtk', T_I64]], T_I32, [
    ['space', T_I32], ['whitePush', T_I64], ['blackPush', T_I64], ['empty', T_I64],
    ['whiteLevers', T_I64], ['blackLevers', T_I64]
  ], () => d.seq(
    d.set('space', d.mul(d.i32(9), d.sub(
      d.popcnt64(d.i64_and(d.i64(0x00003c3c3c000000n), d.i64_and(d.get('wPawnAtk'), d.not64(d.get('bPawnAtk'))))),
      d.popcnt64(d.i64_and(d.i64(0x0000003c3c3c0000n), d.i64_and(d.get('bPawnAtk'), d.not64(d.get('wPawnAtk')))))
    ))),
    d.set('empty', d.not64(d.i64_or(d.gget('wOcc'), d.gget('bOcc')))),
    d.set('whitePush', d.i64_and(d.get('empty'), d.i64_shl(d.gget('wPawns'), d.i64(8n)))),
    d.set('blackPush', d.i64_and(d.get('empty'), d.i64_shru(d.gget('bPawns'), d.i64(8n)))),
    d.set('whiteLevers', d.i64_or(
      d.i64_shl(d.i64_and(d.get('whitePush'), d.i64(NOT_A_64)), d.i64(7n)),
      d.i64_shl(d.i64_and(d.get('whitePush'), d.i64(NOT_H_64)), d.i64(9n))
    )),
    d.set('blackLevers', d.i64_or(
      d.i64_shru(d.i64_and(d.get('blackPush'), d.i64(NOT_A_64)), d.i64(9n)),
      d.i64_shru(d.i64_and(d.get('blackPush'), d.i64(NOT_H_64)), d.i64(7n))
    )),
    d.add(d.get('space'), d.mul(d.i32(19), d.sub(
      d.popcnt64(d.i64_and(d.get('whiteLevers'), d.gget('bNonPawn'))),
      d.popcnt64(d.i64_and(d.get('blackLevers'), d.gget('wNonPawn')))
    )))
  ));

  // 11. evaluateMiss(entryPtr) -> i32 (returns pure static eval without corrHist)
  b.addFunc('evaluateMiss', [['entryPtr', T_I32]], T_I32, [
    ['val', T_I32],
    ['mg', T_I32], ['eg', T_I32], ['phase', T_I32], ['wPhase', T_I32], ['bPhase', T_I32],
    ['wRaw', T_I32], ['bRaw', T_I32], ['wpc', T_I32], ['bpc', T_I32],
    ['wMinorsHome', T_I32], ['bMinorsHome', T_I32], ['wQueenSq', T_I32], ['bQueenSq', T_I32],
    ['wBSq', T_I32], ['bBSq', T_I32], ['bColor', T_I32], ['defKf', T_I32], ['defKr', T_I32],
    ['wmc', T_I32], ['bmc', T_I32], ['pIdx', T_I32],
    ['wFiles', T_I32], ['bFiles', T_I32], ['rawDiff', T_I32], ['tradedPhase', T_I32], ['adj', T_I32],
    ['clampedPhase', T_I32], ['tempo', T_I32], ['ocb', T_I32], ['sc', T_I32],
    ['wPawnsL', T_I64], ['bPawnsL', T_I64], ['wQueensL', T_I64], ['bQueensL', T_I64],
    ['wPawnAtk', T_I64], ['bPawnAtk', T_I64], ['wPassHi', T_I64], ['bPassHi', T_I64],
    ['tapered', T_I32]
  ], () => d.seq(
    d.if_(d.gget('evalCacheEnabled'), [
      d.gset('evalCacheMisses', d.add(d.gget('evalCacheMisses'), d.i32(1)))
    ]),

    d.set('mg', d.gget('incMg')),
    d.set('eg', d.gget('incEg')),
    d.set('phase', d.gget('incPhase')),
    d.set('wPhase', d.gget('incWPhase')),
    d.set('bPhase', d.gget('incBPhase')),
    d.set('wRaw', d.gget('incWRawMat')),
    d.set('bRaw', d.gget('incBRawMat')),
    d.set('wpc', h.getPCnt(d.i32(1))),
    d.set('bpc', h.getPCnt(d.i32(8))),
    d.set('wPawnsL', d.gget('wPawns')),
    d.set('bPawnsL', d.gget('bPawns')),

    d.set('wPawnAtk', d.i64_or(
      d.i64_shl(d.i64_and(d.get('wPawnsL'), d.i64(NOT_A_64)), d.i64(7n)),
      d.i64_shl(d.i64_and(d.get('wPawnsL'), d.i64(NOT_H_64)), d.i64(9n))
    )),
    d.set('bPawnAtk', d.i64_or(
      d.i64_shru(d.i64_and(d.get('bPawnsL'), d.i64(NOT_A_64)), d.i64(9n)),
      d.i64_shru(d.i64_and(d.get('bPawnsL'), d.i64(NOT_H_64)), d.i64(7n))
    )),

    d.set('wmc', d.min32(d.i32(16), d.popcnt64(d.gget('wNonPawn')))),
    d.set('bmc', d.min32(d.i32(16), d.popcnt64(d.gget('bNonPawn')))),

    // Mopup branch
    d.if_(d.or(
      d.and(d.and(d.eqz(d.get('bPhase')), d.eqz(d.get('bpc'))), d.or(d.ge(d.get('wPhase'), d.i32(2)), d.gt(d.get('wpc'), d.i32(0)))),
      d.and(d.and(d.eqz(d.get('wPhase')), d.eqz(d.get('wpc'))), d.or(d.ge(d.get('bPhase'), d.i32(2)), d.gt(d.get('bpc'), d.i32(0))))
    ), [
      d.set('val', d.call('evaluateMopup', d.get('wmc'), d.get('bmc'), d.get('bpc'), d.get('bPhase'), d.get('wRaw'), d.get('bRaw'))),
      d.if_(d.gget('evalCacheEnabled'), [
        d.st64(d.get('entryPtr'), d.gget('hash'), 0),
        d.st32(d.get('entryPtr'), d.get('val'), 8),
        d.st32(d.get('entryPtr'), d.gget('evalCacheEpochCount'), 12)
      ]),
      d.ret(d.get('val'))
    ]),

    d.set('wQueensL', d.gget('wQueens')),
    d.set('bQueensL', d.gget('bQueens')),
    d.set('wQueenSq', d.ifVal(d.i64_eqz(d.get('wQueensL')), T_I32, d.i32(-1), d.sub(d.i32(63), d.clz64(d.get('wQueensL'))))),
    d.set('bQueenSq', d.ifVal(d.i64_eqz(d.get('bQueensL')), T_I32, d.i32(-1), d.sub(d.i32(63), d.clz64(d.get('bQueensL'))))),
    d.set('wMinorsHome',branchlessEval ? d.ifVal(d.ge(d.get('phase'),d.i32(12)),T_I32,d.add(d.add(d.eq(h.getBoard(d.i32(1)), d.i32(2)), d.eq(h.getBoard(d.i32(6)), d.i32(2))),
      d.add(d.eq(h.getBoard(d.i32(2)), d.i32(3)), d.eq(h.getBoard(d.i32(5)), d.i32(3)))),d.i32(0)) : d.add(d.add(d.eq(h.getBoard(d.i32(1)), d.i32(2)), d.eq(h.getBoard(d.i32(6)), d.i32(2))),
      d.add(d.eq(h.getBoard(d.i32(2)), d.i32(3)), d.eq(h.getBoard(d.i32(5)), d.i32(3))))),
    d.set('bMinorsHome',branchlessEval ? d.ifVal(d.ge(d.get('phase'),d.i32(12)),T_I32,d.add(d.add(d.eq(h.getBoard(d.i32(57)), d.i32(-2)), d.eq(h.getBoard(d.i32(62)), d.i32(-2))),
      d.add(d.eq(h.getBoard(d.i32(58)), d.i32(-3)), d.eq(h.getBoard(d.i32(61)), d.i32(-3)))),d.i32(0)) : d.add(d.add(d.eq(h.getBoard(d.i32(57)), d.i32(-2)), d.eq(h.getBoard(d.i32(62)), d.i32(-2))),
      d.add(d.eq(h.getBoard(d.i32(58)), d.i32(-3)), d.eq(h.getBoard(d.i32(61)), d.i32(-3))))),

    // Pawn structure TT
    d.set('pIdx', h.pawnTTIdx()),
    d.if_(d.ifVal(h.ld8uA(M.pawnTTValid, d.get('pIdx')), T_I32,
      d.i64_ne(pawnLoad('pawnTTKey',d.get('pIdx'),'ld64'), d.gget('pawnHash')), d.i32(1)), [
      d.call('evaluatePawnStruct', d.get('pIdx'), d.get('wPawnAtk'), d.get('bPawnAtk'))
    ]),
    d.set('mg', d.add(d.get('mg'), pawnLoad('pawnTTMg',d.get('pIdx'),'ld16s'))),
    d.set('eg', d.add(d.get('eg'), pawnLoad('pawnTTEg',d.get('pIdx'),'ld16s'))),
    d.set('wFiles', pawnLoad('pawnTTWFiles',d.get('pIdx'),'ld32')),
    d.set('bFiles', pawnLoad('pawnTTBFiles',d.get('pIdx'),'ld32')),
    d.set('wPassHi', pawnLoad('pawnTTWPass',d.get('pIdx'),'ld64')),
    d.set('bPassHi', pawnLoad('pawnTTBPass',d.get('pIdx'),'ld64')),

    // Passed king race (always) + passer race pressure (endgame/late middlegame)
    d.if_(d.eqz(d.i64_eqz(d.i64_or(d.get('wPassHi'), d.get('bPassHi')))), [
      d.set('eg', d.add(d.get('eg'), d.call('evaluatePassedKingRace', d.get('wPassHi'), d.get('bPassHi')))),
      d.if_(d.le(d.get('phase'), d.i32(10)), [
        d.set('eg', d.add(d.get('eg'), d.sub(
          d.call('passerRacePressure', d.get('wPassHi'), d.i32(1), d.gget('bk'), d.gget('bNonPawn')),
          d.call('passerRacePressure', d.get('bPassHi'), d.i32(-1), d.gget('wk'), d.gget('wNonPawn'))
        )))
      ])
    ]),

    // Bishop pair
    d.if_(d.ge(h.getPCnt(d.i32(3)), d.i32(2)), [
      d.set('mg', d.add(d.get('mg'), d.i32(34))),
      d.set('eg', d.add(d.get('eg'), d.i32(52)))
    ]),
    d.if_(d.ge(h.getPCnt(d.i32(10)), d.i32(2)), [
      d.set('mg', d.sub(d.get('mg'), d.i32(34))),
      d.set('eg', d.sub(d.get('eg'), d.i32(52)))
    ]),

    d.set('mg', d.add(d.get('mg'), d.call('evaluateOpeningAndShield',
      d.get('phase'), d.get('wMinorsHome'), d.get('bMinorsHome'), d.get('wQueenSq'), d.get('bQueenSq'),
      d.get('wFiles'), d.get('bFiles'), d.get('wPawnAtk'), d.get('bPawnAtk')))),

    d.if_(d.or(d.gt(d.get('wmc'), d.i32(0)), d.gt(d.get('bmc'), d.i32(0))), [
      d.call('evaluatePins', d.get('wmc'), d.get('bmc'), d.get('wQueenSq'), d.get('bQueenSq'), d.get('wPawnAtk'), d.get('bPawnAtk')),
      d.set('mg', d.add(d.get('mg'), d.gget('evalResMg'))),
      d.set('eg', d.add(d.get('eg'), d.gget('evalResEg'))),
      d.call('evaluateMobility', d.get('wmc'), d.get('bmc'), d.get('wFiles'), d.get('bFiles'),
        d.get('wPawnAtk'), d.get('bPawnAtk'), d.get('wPassHi'), d.get('bPassHi'), d.get('wQueenSq'), d.get('bQueenSq')),
      d.set('mg', d.add(d.get('mg'), d.gget('evalResMg'))),
      d.set('eg', d.add(d.get('eg'), d.gget('evalResEg')))
    ]),

    // Optional space & pawn levers ablation (default: enabled).
    d.if_(d.and(d.i32(spaceEnabled ? 1 : 0), d.ge(d.get('phase'), d.i32(12))), [
      d.set('mg', d.add(d.get('mg'), d.call('evaluateSpaceAndLevers', d.get('wPawnAtk'), d.get('bPawnAtk'))))
    ]),

    // Trade discipline (integer math matching computeLazyEval)
    d.set('rawDiff', d.sub(d.get('wRaw'), d.get('bRaw'))),
    d.set('tradedPhase', d.sub(d.i32(24), d.min32(d.i32(24), d.add(d.get('wPhase'), d.get('bPhase'))))),
    d.if_(d.ge(d.get('rawDiff'), d.i32(120)), [
      d.set('sc', d.min32(d.sub(d.get('rawDiff'), d.i32(60)), d.i32(396))),
      d.set('adj', d.div(d.add(d.mul(d.mul(d.get('tradedPhase'), d.get('sc')), d.i32(26)), d.i32(900)), d.i32(1800))),
      d.set('mg', d.add(d.get('mg'), d.get('adj'))),
      d.set('eg', d.add(d.get('eg'), d.get('adj')))
    ], [
      d.if_(d.le(d.get('rawDiff'), d.i32(-120)), [
        d.set('sc', d.min32(d.sub(d.neg(d.get('rawDiff')), d.i32(60)), d.i32(396))),
        d.set('adj', d.div(d.add(d.mul(d.mul(d.get('tradedPhase'), d.get('sc')), d.i32(28)), d.i32(900)), d.i32(1800))),
        d.set('mg', d.sub(d.get('mg'), d.get('adj'))),
        d.set('eg', d.sub(d.get('eg'), d.get('adj')))
      ])
    ]),

    // Opposite-colored bishops endgame scaling
    d.if_(d.and(
      d.and(d.eq(h.getPCnt(d.i32(3)), d.i32(1)), d.eq(h.getPCnt(d.i32(10)), d.i32(1))),
      d.and(d.eqz(h.getPCnt(d.i32(2))), d.eqz(h.getPCnt(d.i32(9))))
    ), [
      d.set('wBSq', d.ctz64(d.gget('wBishops'))),
      d.set('bBSq', d.ctz64(d.gget('bBishops'))),
      d.set('ocb', d.ne(
        d.and(d.add(d.and(d.get('wBSq'), d.i32(7)), d.shr(d.get('wBSq'), d.i32(3))), d.i32(1)),
        d.and(d.add(d.and(d.get('bBSq'), d.i32(7)), d.shr(d.get('bBSq'), d.i32(3))), d.i32(1))
      )),
      d.if_(d.and(d.get('ocb'), d.le(d.abs32(d.sub(d.get('wpc'), d.get('bpc'))), d.i32(2))), [
        d.if_(d.and(
          d.and(d.eqz(h.getPCnt(d.i32(4))), d.eqz(h.getPCnt(d.i32(11)))),
          d.and(d.eqz(h.getPCnt(d.i32(5))), d.eqz(h.getPCnt(d.i32(12))))
        ), [
          d.set('eg', d.div(d.mul(d.get('eg'), d.i32(70)), d.i32(100)))
        ], [
          d.if_(d.and(d.eq(h.getPCnt(d.i32(4)), h.getPCnt(d.i32(11))),
            d.eq(h.getPCnt(d.i32(5)), h.getPCnt(d.i32(12)))), [
            d.set('eg', d.div(d.mul(d.get('eg'), d.i32(88)), d.i32(100)))
          ])
        ])
      ])
    ]),

    // Wrong-color bishop + rook pawn fortress scaling
    d.if_(d.and(
      d.and(d.eq(d.get('wmc'), d.i32(1)), d.eq(h.getPCnt(d.i32(3)), d.i32(1))),
      d.and(d.eqz(d.get('bmc')), d.and(d.eqz(d.get('bpc')), d.gt(d.get('wpc'), d.i32(0))))
    ), [
      d.set('wBSq', d.ctz64(d.gget('wBishops'))),
      d.set('bColor', d.and(d.add(d.and(d.get('wBSq'), d.i32(7)), d.shr(d.get('wBSq'), d.i32(3))), d.i32(1))),
      d.set('defKf', d.and(d.gget('bk'), d.i32(7))),
      d.set('defKr', d.shr(d.gget('bk'), d.i32(3))),
      d.if_(d.ge(d.get('defKr'), d.i32(6)), [
        d.if_(d.or(
          d.and(d.i64_eqz(d.i64_and(d.get('wPawnsL'), d.i64(~A_FILE_64))), d.and(d.eqz(d.get('bColor')), d.le(d.get('defKf'), d.i32(1)))),
          d.and(d.i64_eqz(d.i64_and(d.get('wPawnsL'), d.i64(~H_FILE_64))), d.and(d.eq(d.get('bColor'), d.i32(1)), d.ge(d.get('defKf'), d.i32(6))))
        ), [
          d.set('eg', d.div(d.mul(d.get('eg'), d.i32(35)), d.i32(100)))
        ])
      ])
    ]),
    d.if_(d.and(
      d.and(d.eq(d.get('bmc'), d.i32(1)), d.eq(h.getPCnt(d.i32(10)), d.i32(1))),
      d.and(d.eqz(d.get('wmc')), d.and(d.eqz(d.get('wpc')), d.gt(d.get('bpc'), d.i32(0))))
    ), [
      d.set('bBSq', d.ctz64(d.gget('bBishops'))),
      d.set('bColor', d.and(d.add(d.and(d.get('bBSq'), d.i32(7)), d.shr(d.get('bBSq'), d.i32(3))), d.i32(1))),
      d.set('defKf', d.and(d.gget('wk'), d.i32(7))),
      d.set('defKr', d.shr(d.gget('wk'), d.i32(3))),
      d.if_(d.le(d.get('defKr'), d.i32(1)), [
        d.if_(d.or(
          d.and(d.i64_eqz(d.i64_and(d.get('bPawnsL'), d.i64(~A_FILE_64))), d.and(d.eq(d.get('bColor'), d.i32(1)), d.le(d.get('defKf'), d.i32(1)))),
          d.and(d.i64_eqz(d.i64_and(d.get('bPawnsL'), d.i64(~H_FILE_64))), d.and(d.eqz(d.get('bColor')), d.ge(d.get('defKf'), d.i32(6))))
        ), [
          d.set('eg', d.div(d.mul(d.get('eg'), d.i32(35)), d.i32(100)))
        ])
      ])
    ]),

    d.set('clampedPhase', d.min32(d.get('phase'), d.i32(24))),
    d.set('tapered', d.add(d.mul(d.get('mg'), d.get('clampedPhase')),
      d.mul(d.get('eg'), d.sub(d.i32(24), d.get('clampedPhase'))))),

    d.if_(d.and(d.le(d.get('clampedPhase'), d.i32(6)), d.gt(d.abs32(d.get('eg')), d.i32(220))), [
      d.set('tapered', d.add(d.get('tapered'), d.mul(d.i32(24), d.call('evaluateEndgameDrive', d.get('eg')))))
    ]),

    d.set('tempo', d.div(d.add(d.mul(d.i32(16), d.get('clampedPhase')), d.mul(d.i32(10), d.sub(d.i32(24), d.get('clampedPhase')))), d.i32(24))),
    d.set('tapered', d.add(d.mul(d.get('tapered'), d.gget('side')), d.i32(12))),
    d.set('val', d.add(d.get('tempo'), d.div(
      d.sub(d.get('tapered'), d.and(d.shr(d.get('tapered'), d.i32(31)), d.i32(23))), d.i32(24)))),
    d.if_(d.gget('evalCacheEnabled'), [
      d.st64(d.get('entryPtr'), d.gget('hash'), 0),
      d.st32(d.get('entryPtr'), d.get('val'), 8),
      d.st32(d.get('entryPtr'), d.gget('evalCacheEpochCount'), 12)
    ]),
    d.get('val')
  ));

  // Two adjacent entries share a bucket, retaining the direct slot on full collisions.
  // Probe both full hashes before selecting a stale slot; never accept a partial key.
  const evalTwoWay = process.env.STONEFISH_V65_EVAL_2WAY === '1';
  const fusedProbe = evalTwoWay && process.env.STONEFISH_FULLWASM_FUSED_CACHE === '1';
  if (fusedProbe) b.addFunc('evalCacheProbe', [['idx', T_I32]], T_I32,
    [['p0', T_I32], ['p1', T_I32], ['live0', T_I32], ['live1', T_I32]], () => d.seq(
      d.set('p0', h.addr16(M.evalCache, d.get('idx'))),
      d.set('live0', d.eq(d.ld32(d.get('p0'),12),d.gget('evalCacheEpochCount'))),
      d.if_(d.get('live0'),[
        d.if_(d.i64_eq(d.ld64(d.get('p0'),0),d.gget('hash')),[d.ret(d.get('p0'))])
      ]),
      d.set('p1',d.xor(d.get('p0'),d.i32(16))),
      d.set('live1',d.eq(d.ld32(d.get('p1'),12),d.gget('evalCacheEpochCount'))),
      d.if_(d.get('live1'),[
        d.if_(d.i64_eq(d.ld64(d.get('p1'),0),d.gget('hash')),[d.ret(d.get('p1'))])
      ]),
      // Positive = exact hit; negative = chosen insertion address.
      // Cache base is 32-byte aligned and never zero.
      d.neg(d.ifVal(d.and(d.get('live0'),d.eqz(d.get('live1'))),T_I32,d.get('p1'),d.get('p0')))
    ));
  if (evalTwoWay && !fusedProbe) b.addFunc('evalCacheSlot', [['idx', T_I32]], T_I32,
    [['p0', T_I32], ['p1', T_I32]], () => d.seq(
      d.set('p0', h.addr16(M.evalCache, d.get('idx'))),
      d.set('p1', h.addr16(M.evalCache, d.xor(d.get('idx'), d.i32(1)))),
      d.if_(d.ifVal(d.eq(d.ld32(d.get('p0'), 12), d.gget('evalCacheEpochCount')), T_I32,
        d.i64_eq(d.ld64(d.get('p0'), 0), d.gget('hash')), d.i32(0)), [d.ret(d.get('p0'))]),
      d.if_(d.ifVal(d.eq(d.ld32(d.get('p1'), 12), d.gget('evalCacheEpochCount')), T_I32,
        d.i64_eq(d.ld64(d.get('p1'), 0), d.gget('hash')), d.i32(0)), [d.ret(d.get('p1'))]),
      d.if_(d.eq(d.ld32(d.get('p0'), 12), d.gget('evalCacheEpochCount')), [
        d.if_(d.eqz(d.eq(d.ld32(d.get('p1'), 12), d.gget('evalCacheEpochCount'))), [d.ret(d.get('p1'))])
      ]),
      d.get('p0')
    ));

  b.addFunc('evaluate', [], T_I32, [['entryPtr', T_I32]], () => d.seq(
    d.set('entryPtr', d.i32(0)),
    d.if_(d.gget('evalCacheEnabled'), [
      d.set('entryPtr', fusedProbe ? d.call('evalCacheProbe',h.evalCacheIdx()) : evalTwoWay ? d.call('evalCacheSlot', h.evalCacheIdx()) : h.addr16(M.evalCache, h.evalCacheIdx())),
      d.if_(fusedProbe ? d.gt(d.get('entryPtr'),d.i32(0)) : d.ifVal(d.eq(d.ld32(d.get('entryPtr'), 12), d.gget('evalCacheEpochCount')), T_I32,
        d.i64_eq(d.ld64(d.get('entryPtr'), 0), d.gget('hash')), d.i32(0)), [
        d.gset('evalCacheHits', d.add(d.gget('evalCacheHits'), d.i32(1))),
        d.ret(d.ld32(d.get('entryPtr'), 8))
      ]),
      ...(fusedProbe ? [d.set('entryPtr',d.neg(d.get('entryPtr')))] : [])
    ]),
    d.call('evaluateMiss', d.get('entryPtr'))
  ), true);

  // 12. computeLazyEval() -> i32 (32767 means bail out to full evaluate())
  b.addFunc('computeLazyEval', [], T_I32, [
    ['cp', T_I32], ['lazyMg', T_I32], ['lazyEg', T_I32], ['noHiPassers', T_I32],
    ['pIdx', T_I32], ['rawDiff', T_I32], ['sc', T_I32], ['totP', T_I32], ['tp', T_I32],
    ['adj', T_I32], ['absEg', T_I32], ['lazyRaw', T_I32]
  ], () => d.seq(
    d.set('cp', d.min32(d.gget('incPhase'), d.i32(24))),
    d.set('lazyMg', d.gget('incMg')),
    d.set('lazyEg', d.gget('incEg')),
    d.set('noHiPassers', d.i32(0)),

    d.set('pIdx', h.pawnTTIdx()),
    d.if_(d.ifVal(h.ld8uA(M.pawnTTValid, d.get('pIdx')), T_I32,
      d.i64_eq(pawnLoad('pawnTTKey',d.get('pIdx'),'ld64'), d.gget('pawnHash')), d.i32(0)), [
      d.set('lazyMg', d.add(d.get('lazyMg'), pawnLoad('pawnTTMg',d.get('pIdx'),'ld16s'))),
      d.set('lazyEg', d.add(d.get('lazyEg'), pawnLoad('pawnTTEg',d.get('pIdx'),'ld16s'))),
      d.set('noHiPassers', d.i64_eqz(d.i64_or(pawnLoad('pawnTTWPass',d.get('pIdx'),'ld64'), pawnLoad('pawnTTBPass',d.get('pIdx'),'ld64'))))
    ]),

    d.set('rawDiff', d.sub(d.gget('incWRawMat'), d.gget('incBRawMat'))),
    d.if_(d.ge(d.get('rawDiff'), d.i32(120)), [
      d.set('sc', d.min32(d.sub(d.get('rawDiff'), d.i32(60)), d.i32(396))),
      d.set('totP', d.add(d.gget('incWPhase'), d.gget('incBPhase'))),
      d.set('tp', d.sub(d.i32(24), d.min32(d.i32(24), d.get('totP')))),
      d.set('adj', d.div(d.mul(d.mul(d.get('tp'), d.get('sc')), d.i32(26)), d.i32(1800))),
      d.set('lazyMg', d.add(d.get('lazyMg'), d.get('adj'))),
      d.set('lazyEg', d.add(d.get('lazyEg'), d.get('adj')))
    ], [
      d.if_(d.le(d.get('rawDiff'), d.i32(-120)), [
        d.set('sc', d.min32(d.sub(d.neg(d.get('rawDiff')), d.i32(60)), d.i32(396))),
        d.set('totP', d.add(d.gget('incWPhase'), d.gget('incBPhase'))),
        d.set('tp', d.sub(d.i32(24), d.min32(d.i32(24), d.get('totP')))),
        d.set('adj', d.div(d.mul(d.mul(d.get('tp'), d.get('sc')), d.i32(28)), d.i32(1800))),
        d.set('lazyMg', d.sub(d.get('lazyMg'), d.get('adj'))),
        d.set('lazyEg', d.sub(d.get('lazyEg'), d.get('adj')))
      ])
    ]),

    d.set('absEg', d.abs32(d.get('lazyEg'))),
    d.if_(d.and(d.le(d.gget('incPhase'), d.i32(6)),
      d.or(d.eqz(d.get('noHiPassers')), d.and(d.gt(d.get('absEg'), d.i32(180)), d.lt(d.get('absEg'), d.i32(540))))), [
      d.ret(d.i32(32767))
    ]),
    d.set('lazyRaw', d.div(d.add(d.mul(d.get('lazyMg'), d.get('cp')), d.mul(d.get('lazyEg'), d.sub(d.i32(24), d.get('cp')))), d.i32(24))),
    d.if_(d.and(d.le(d.get('cp'), d.i32(6)), d.ge(d.get('absEg'), d.i32(540))), [
      d.set('lazyRaw', d.add(d.get('lazyRaw'), d.call('evaluateEndgameDrive', d.get('lazyEg'))))
    ]),
    d.add(d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.get('lazyRaw'), d.neg(d.get('lazyRaw'))), d.i32(12))
  ));
}

module.exports = { addEvalFuncs };
