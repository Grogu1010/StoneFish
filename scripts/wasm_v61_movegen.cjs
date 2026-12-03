'use strict';

const d = require('./wasm_dsl.cjs');
const { T_I32, T_I64, T_VOID } = d;
const { M, h } = require('./wasm_v61_layout.cjs');

const NOT_A_64 = -72340172838076674n; // 0xFEFEFEFEFEFEFEFEn
const NOT_H_64 = 0x7F7F7F7F7F7F7F7Fn;

function emitPushMove(idxVar, from, to, piece, cap, promo, flags) {
  return d.seq(
    h.st32A(M.moveBuf, d.get(idxVar), h.packMove(from, to, piece, cap, promo, flags)),
    d.set(idxVar, d.add(d.get(idxVar), d.i32(1)))
  );
}

function emitPushPromos(idxVar, from, to, cap) {
  return d.seq(
    emitPushMove(idxVar, from, to, d.i32(1), cap, d.i32(5), d.i32(0)),
    emitPushMove(idxVar, from, to, d.i32(1), cap, d.i32(4), d.i32(0)),
    emitPushMove(idxVar, from, to, d.i32(1), cap, d.i32(3), d.i32(0)),
    emitPushMove(idxVar, from, to, d.i32(1), cap, d.i32(2), d.i32(0))
  );
}

function firstBlockerSq(dirExpr, blockersExpr) {
  return d.ifVal(
    d.eqz(d.and(dirExpr, d.i32(1))),
    T_I32,
    d.ctz64(blockersExpr),
    d.sub(d.i32(63), d.clz64(blockersExpr))
  );
}

function swapBit64(gName, setBit, clrBit) {
  return d.gset(gName, d.i64_and(d.i64_or(d.gget(gName), setBit), d.not64(clrBit)));
}

function zPieceIdx(pieceExpr, sqExpr) {
  return d.add(d.shl(d.add(pieceExpr, d.i32(6)), d.i32(6)), sqExpr);
}

function addMovegenFuncs(b) {
  // 1. isSquareAttacked(sq, bySide) -> i32 (0 or 1)
  b.addFunc('isSquareAttacked', [['sq', T_I32], ['bySide', T_I32]], T_I32, [
    ['baseIdx', T_I32], ['kn', T_I32], ['oppK', T_I32],
    ['bs', T_I32], ['rs', T_I32], ['qs', T_I32], ['dir', T_I32], ['nsq', T_I32], ['p', T_I32],
    ['oppNp', T_I64], ['allOcc', T_I64], ['nMask', T_I64], ['ray', T_I64], ['blk', T_I64]
  ], () => d.seq(
    // Pawns via precomputed reverse-attack bitboards
    d.if_(d.eqz(d.i64_eqz(d.i64_and(
      d.ifVal(d.eq(d.get('bySide'), d.i32(1)), T_I64,
        h.ld64A(M.W_PAWN_ATK_TO, d.get('sq')),
        h.ld64A(M.B_PAWN_ATK_TO, d.get('sq'))),
      d.ifVal(d.eq(d.get('bySide'), d.i32(1)), T_I64, d.gget('wPawns'), d.gget('bPawns'))
    ))), [d.ret(d.i32(1))]),

    // King via bitboard lookup (before oppNp === 0 bailout, since kings are excluded from oppNp)
    d.set('oppK', d.ifVal(d.eq(d.get('bySide'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk'))),
    d.if_(d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.KING_ATK, d.get('sq')), d.bit64(d.get('oppK'))))), [d.ret(d.i32(1))]),

    // Fast bailout if attacker has no knights/bishops/rooks/queens (crucial in endgames)
    d.set('oppNp', d.ifVal(d.eq(d.get('bySide'), d.i32(1)), T_I64, d.gget('wNonPawn'), d.gget('bNonPawn'))),
    d.if_(d.i64_eqz(d.get('oppNp')), [d.ret(d.i32(0))]),

    d.set('baseIdx', d.ifVal(d.eq(d.get('bySide'), d.i32(1)), T_I32, d.i32(0), d.i32(7))),

    // Knights
    d.set('nMask', d.i64_and(h.ld64A(M.KNIGHT_ATK, d.get('sq')), d.get('oppNp'))),
    d.if_(d.and(d.eqz(d.i64_eqz(d.get('nMask'))), d.gt(h.getPCnt(d.add(d.get('baseIdx'), d.i32(2))), d.i32(0))), [
      d.set('kn', d.shl(d.get('bySide'), d.i32(1))),
      d.while_(d.eqz(d.i64_eqz(d.get('nMask'))),
        h.popLsb('nMask', 'nsq'),
        d.if_(d.eq(h.getBoard(d.get('nsq')), d.get('kn')), [d.ret(d.i32(1))])
      )
    ]),

    // Fast bailout if no attacker non-pawn sits on any queen ray of sq
    d.if_(d.i64_eqz(d.i64_and(h.ld64A(M.QUEEN_MASK, d.get('sq')), d.get('oppNp'))), [d.ret(d.i32(0))]),

    d.set('allOcc', d.i64_or(d.gget('wOcc'), d.gget('bOcc'))),
    d.set('qs', d.mul(d.get('bySide'), d.i32(5))),

    // Diagonal sliders
    d.if_(d.and(
      d.gt(d.add(h.getPCnt(d.add(d.get('baseIdx'), d.i32(3))), h.getPCnt(d.add(d.get('baseIdx'), d.i32(5)))), d.i32(0)),
      d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.DIAG_MASK, d.get('sq')), d.get('oppNp'))))
    ), [
      d.set('bs', d.mul(d.get('bySide'), d.i32(3))),
      d.for_('dir', d.i32(0), d.lt(d.get('dir'), d.i32(4)), d.add(d.get('dir'), d.i32(1)),
        d.set('ray', h.ld64A(M.RAY_BB, d.or(d.shl(d.get('dir'), d.i32(6)), d.get('sq')))),
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('ray'), d.get('oppNp')))), [
          d.set('blk', d.i64_and(d.get('allOcc'), d.get('ray'))),
          d.if_(d.eqz(d.i64_eqz(d.get('blk'))), [
            d.set('nsq', firstBlockerSq(d.get('dir'), d.get('blk'))),
            d.set('p', h.getBoard(d.get('nsq'))),
            d.if_(d.or(d.eq(d.get('p'), d.get('bs')), d.eq(d.get('p'), d.get('qs'))), [d.ret(d.i32(1))])
          ])
        ])
      )
    ]),

    // Orthogonal sliders
    d.if_(d.and(
      d.gt(d.add(h.getPCnt(d.add(d.get('baseIdx'), d.i32(4))), h.getPCnt(d.add(d.get('baseIdx'), d.i32(5)))), d.i32(0)),
      d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.ORTH_MASK, d.get('sq')), d.get('oppNp'))))
    ), [
      d.set('rs', d.shl(d.get('bySide'), d.i32(2))),
      d.for_('dir', d.i32(4), d.lt(d.get('dir'), d.i32(8)), d.add(d.get('dir'), d.i32(1)),
        d.set('ray', h.ld64A(M.RAY_BB, d.or(d.shl(d.get('dir'), d.i32(6)), d.get('sq')))),
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('ray'), d.get('oppNp')))), [
          d.set('blk', d.i64_and(d.get('allOcc'), d.get('ray'))),
          d.if_(d.eqz(d.i64_eqz(d.get('blk'))), [
            d.set('nsq', firstBlockerSq(d.get('dir'), d.get('blk'))),
            d.set('p', h.getBoard(d.get('nsq'))),
            d.if_(d.or(d.eq(d.get('p'), d.get('rs')), d.eq(d.get('p'), d.get('qs'))), [d.ret(d.i32(1))])
          ])
        ])
      )
    ]),

    d.i32(0)
  ), true);

  // 1b. givesCheckAfterMake(m) -> i32 (exact check test AFTER makeMove; side is now defender)
  b.addFunc('givesCheckAfterMake', [['m', T_I32]], T_I32, [
    ['oppKing', T_I32], ['flags', T_I32], ['from', T_I32], ['to', T_I32],
    ['promo', T_I32], ['pt', T_I32], ['tIdx', T_I32], ['fIdx', T_I32], ['lt', T_I32],
    ['toBit', T_I64], ['allOcc', T_I64], ['attNp', T_I64]
  ], () => d.seq(
    d.set('oppKing', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk'))),
    d.set('flags', d.and(d.shru(d.get('m'), d.i32(21)), d.i32(15))),
    d.if_(d.ne(d.and(d.get('flags'), d.i32(14)), d.i32(0)), [
      d.ret(d.call('isSquareAttacked', d.get('oppKing'), d.neg(d.gget('side'))))
    ]),
    d.set('to', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
    d.set('promo', d.and(d.shru(d.get('m'), d.i32(18)), d.i32(7))),
    d.set('pt', d.ifVal(d.ne(d.get('promo'), d.i32(0)), T_I32, d.get('promo'), d.and(d.shru(d.get('m'), d.i32(12)), d.i32(7)))),
    d.set('toBit', d.bit64(d.get('to'))),
    d.set('allOcc', d.i64_or(d.gget('wOcc'), d.gget('bOcc'))),
    d.if_(d.eq(d.get('pt'), d.i32(1)), [
      d.if_(d.eqz(d.i64_eqz(d.i64_and(
        d.ifVal(d.eq(d.gget('side'), d.i32(-1)), T_I64,
          h.ld64A(M.W_PAWN_ATK_TO, d.get('oppKing')),
          h.ld64A(M.B_PAWN_ATK_TO, d.get('oppKing'))),
        d.get('toBit')
      ))), [d.ret(d.i32(1))])
    ], [
      d.if_(d.eq(d.get('pt'), d.i32(2)), [
        d.if_(d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.KNIGHT_ATK, d.get('oppKing')), d.get('toBit')))), [d.ret(d.i32(1))])
      ], [
        d.if_(d.le(d.get('pt'), d.i32(5)), [
          d.set('tIdx', d.or(d.shl(d.get('to'), d.i32(6)), d.get('oppKing'))),
          d.set('lt', h.ld8sA(M.LINE_TYPE, d.get('tIdx'))),
          d.if_(d.and(
            d.or(d.and(d.eq(d.get('pt'), d.i32(5)), d.ne(d.get('lt'), d.i32(0))),
              d.or(d.and(d.eq(d.get('pt'), d.i32(3)), d.eq(d.get('lt'), d.i32(1))),
                d.and(d.eq(d.get('pt'), d.i32(4)), d.eq(d.get('lt'), d.i32(2))))),
            d.i64_eqz(d.i64_and(d.get('allOcc'), h.ld64A(M.BETWEEN_BB, d.get('tIdx'))))
          ), [d.ret(d.i32(1))])
        ])
      ])
    ]),
    // Discovered check from vacated from-square
    d.set('from', d.and(d.get('m'), d.i32(63))),
    d.if_(d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.QUEEN_MASK, d.get('oppKing')), d.bit64(d.get('from'))))), [
      d.set('fIdx', d.or(d.shl(d.get('from'), d.i32(6)), d.get('oppKing'))),
      d.set('lt', h.ld8sA(M.LINE_TYPE, d.get('fIdx'))),
      d.set('attNp', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I64, d.gget('bNonPawn'), d.gget('wNonPawn'))),
      d.if_(d.and(
        d.eqz(d.i64_eqz(d.i64_and(
          d.ifVal(d.eq(d.get('lt'), d.i32(1)), T_I64, h.ld64A(M.DIAG_MASK, d.get('oppKing')), h.ld64A(M.ORTH_MASK, d.get('oppKing'))),
          d.get('attNp')
        ))),
        d.i64_eqz(d.i64_and(d.get('allOcc'), h.ld64A(M.BETWEEN_BB, d.get('fIdx'))))
      ), [
        d.ret(d.call('isSquareAttacked', d.get('oppKing'), d.neg(d.gget('side'))))
      ])
    ]),
    d.i32(0)
  ), true);

  // 2. generateCaptures(ply) -> count
  b.addFunc('generateCaptures', [['ply', T_I32]], T_I32, [
    ['idx', T_I32], ['startIdx', T_I32], ['us', T_I32],
    ['from', T_I32], ['to', T_I32], ['cap', T_I32], ['p', T_I32], ['type', T_I32],
    ['dStart', T_I32], ['dEnd', T_I32], ['dir', T_I32], ['kSq', T_I32],
    ['oppOcc', T_I64], ['allOcc', T_I64], ['tgt', T_I64], ['epMask', T_I64],
    ['bits', T_I64], ['cMask', T_I64], ['ray', T_I64], ['blk', T_I64]
  ], () => d.seq(
    d.set('startIdx', d.shl(d.get('ply'), d.i32(8))),
    d.set('idx', d.get('startIdx')),
    d.set('us', d.gget('side')),
    d.set('oppOcc', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I64, d.gget('bOcc'), d.gget('wOcc'))),
    d.set('allOcc', d.i64_or(d.gget('wOcc'), d.gget('bOcc'))),
    d.set('epMask', d.ifVal(d.ge(d.gget('ep'), d.i32(0)), T_I64, d.bit64(d.gget('ep')), d.i64(0n))),
    d.set('tgt', d.i64_or(d.get('oppOcc'), d.get('epMask'))),

    d.if_(d.eq(d.get('us'), d.i32(1)), [
      // White pawn promo pushes
      d.set('cMask', d.i64_and(d.i64_shl(d.i64_and(d.gget('wPawns'), d.i64(0x00FF000000000000n)), d.i64(8n)), d.not64(d.get('allOcc')))),
      d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
        h.popLsb('cMask', 'to'),
        d.set('from', d.sub(d.get('to'), d.i32(8))),
        emitPushPromos('idx', d.get('from'), d.get('to'), d.i32(0))
      ),
      // White pawn captures left (+7)
      d.set('cMask', d.i64_and(d.i64_shl(d.i64_and(d.gget('wPawns'), d.i64(NOT_A_64)), d.i64(7n)), d.get('tgt'))),
      d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
        h.popLsb('cMask', 'to'),
        d.set('from', d.sub(d.get('to'), d.i32(7))),
        d.if_(d.eq(d.get('to'), d.gget('ep')), [
          emitPushMove('idx', d.get('from'), d.get('to'), d.i32(1), d.i32(1), d.i32(0), d.i32(2))
        ], [
          d.set('cap', d.neg(h.getBoard(d.get('to')))),
          d.if_(d.ge(d.get('to'), d.i32(56)), [
            emitPushPromos('idx', d.get('from'), d.get('to'), d.get('cap'))
          ], [
            emitPushMove('idx', d.get('from'), d.get('to'), d.i32(1), d.get('cap'), d.i32(0), d.i32(0))
          ])
        ])
      ),
      // White pawn captures right (+9)
      d.set('cMask', d.i64_and(d.i64_shl(d.i64_and(d.gget('wPawns'), d.i64(NOT_H_64)), d.i64(9n)), d.get('tgt'))),
      d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
        h.popLsb('cMask', 'to'),
        d.set('from', d.sub(d.get('to'), d.i32(9))),
        d.if_(d.eq(d.get('to'), d.gget('ep')), [
          emitPushMove('idx', d.get('from'), d.get('to'), d.i32(1), d.i32(1), d.i32(0), d.i32(2))
        ], [
          d.set('cap', d.neg(h.getBoard(d.get('to')))),
          d.if_(d.ge(d.get('to'), d.i32(56)), [
            emitPushPromos('idx', d.get('from'), d.get('to'), d.get('cap'))
          ], [
            emitPushMove('idx', d.get('from'), d.get('to'), d.i32(1), d.get('cap'), d.i32(0), d.i32(0))
          ])
        ])
      )
    ], [
      // Black pawn promo pushes
      d.set('cMask', d.i64_and(d.i64_shru(d.i64_and(d.gget('bPawns'), d.i64(0x000000000000FF00n)), d.i64(8n)), d.not64(d.get('allOcc')))),
      d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
        h.popLsb('cMask', 'to'),
        d.set('from', d.add(d.get('to'), d.i32(8))),
        emitPushPromos('idx', d.get('from'), d.get('to'), d.i32(0))
      ),
      // Black pawn captures left (-9)
      d.set('cMask', d.i64_and(d.i64_shru(d.i64_and(d.gget('bPawns'), d.i64(NOT_A_64)), d.i64(9n)), d.get('tgt'))),
      d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
        h.popLsb('cMask', 'to'),
        d.set('from', d.add(d.get('to'), d.i32(9))),
        d.if_(d.eq(d.get('to'), d.gget('ep')), [
          emitPushMove('idx', d.get('from'), d.get('to'), d.i32(1), d.i32(1), d.i32(0), d.i32(2))
        ], [
          d.set('cap', h.getBoard(d.get('to'))),
          d.if_(d.le(d.get('to'), d.i32(7)), [
            emitPushPromos('idx', d.get('from'), d.get('to'), d.get('cap'))
          ], [
            emitPushMove('idx', d.get('from'), d.get('to'), d.i32(1), d.get('cap'), d.i32(0), d.i32(0))
          ])
        ])
      ),
      // Black pawn captures right (-7)
      d.set('cMask', d.i64_and(d.i64_shru(d.i64_and(d.gget('bPawns'), d.i64(NOT_H_64)), d.i64(7n)), d.get('tgt'))),
      d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
        h.popLsb('cMask', 'to'),
        d.set('from', d.add(d.get('to'), d.i32(7))),
        d.if_(d.eq(d.get('to'), d.gget('ep')), [
          emitPushMove('idx', d.get('from'), d.get('to'), d.i32(1), d.i32(1), d.i32(0), d.i32(2))
        ], [
          d.set('cap', h.getBoard(d.get('to'))),
          d.if_(d.le(d.get('to'), d.i32(7)), [
            emitPushPromos('idx', d.get('from'), d.get('to'), d.get('cap'))
          ], [
            emitPushMove('idx', d.get('from'), d.get('to'), d.i32(1), d.get('cap'), d.i32(0), d.i32(0))
          ])
        ])
      )
    ]),

    // Non-pawn pieces
    d.set('bits', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I64, d.gget('wNonPawn'), d.gget('bNonPawn'))),
    d.while_(d.eqz(d.i64_eqz(d.get('bits'))),
      h.popLsb('bits', 'from'),
      d.set('type', d.abs32(h.getBoard(d.get('from')))),
      d.if_(d.eq(d.get('type'), d.i32(2)), [
        d.set('cMask', d.i64_and(h.ld64A(M.KNIGHT_ATK, d.get('from')), d.get('oppOcc'))),
        d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
          h.popLsb('cMask', 'to'),
          d.set('cap', d.abs32(h.getBoard(d.get('to')))),
          emitPushMove('idx', d.get('from'), d.get('to'), d.i32(2), d.get('cap'), d.i32(0), d.i32(0))
        )
      ], [
        d.set('p', d.ifVal(d.eq(d.get('type'), d.i32(3)), T_I32,
          d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.DIAG_MASK, d.get('from')), d.get('oppOcc')))),
          d.ifVal(d.eq(d.get('type'), d.i32(4)), T_I32,
            d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.ORTH_MASK, d.get('from')), d.get('oppOcc')))),
            d.eqz(d.i64_eqz(d.i64_and(d.i64_or(h.ld64A(M.DIAG_MASK, d.get('from')), h.ld64A(M.ORTH_MASK, d.get('from'))), d.get('oppOcc'))))
          )
        )),
        d.if_(d.get('p'), [
          d.set('dStart', d.ifVal(d.eq(d.get('type'), d.i32(4)), T_I32, d.i32(4), d.i32(0))),
          d.set('dEnd', d.ifVal(d.eq(d.get('type'), d.i32(3)), T_I32, d.i32(4), d.i32(8))),
          d.for_('dir', d.get('dStart'), d.lt(d.get('dir'), d.get('dEnd')), d.add(d.get('dir'), d.i32(1)),
            d.set('ray', h.ld64A(M.RAY_BB, d.or(d.shl(d.get('dir'), d.i32(6)), d.get('from')))),
            d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('ray'), d.get('oppOcc')))), [
              d.set('blk', d.i64_and(d.get('allOcc'), d.get('ray'))),
              d.set('to', firstBlockerSq(d.get('dir'), d.get('blk'))),
              d.set('cap', h.getBoard(d.get('to'))),
              d.if_(d.eq(d.ifVal(d.gt(d.get('cap'), d.i32(0)), T_I32, d.i32(1), d.i32(-1)), d.neg(d.get('us'))), [
                emitPushMove('idx', d.get('from'), d.get('to'), d.get('type'), d.abs32(d.get('cap')), d.i32(0), d.i32(0))
              ])
            ])
          )
        ])
      ])
    ),

    // King captures
    d.set('kSq', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk'))),
    d.set('cMask', d.i64_and(h.ld64A(M.KING_ATK, d.get('kSq')), d.get('oppOcc'))),
    d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
      h.popLsb('cMask', 'to'),
      d.set('cap', d.abs32(h.getBoard(d.get('to')))),
      emitPushMove('idx', d.get('kSq'), d.get('to'), d.i32(6), d.get('cap'), d.i32(0), d.i32(0))
    ),

    d.sub(d.get('idx'), d.get('startIdx'))
  ));

  // 3. generatePseudoMoves(ply, capturesOnly) -> count
  b.addFunc('generatePseudoMoves', [['ply', T_I32], ['capturesOnly', T_I32]], T_I32, [
    ['idx', T_I32], ['startIdx', T_I32], ['us', T_I32], ['promoRank', T_I32], ['pawnStart', T_I32], ['step', T_I32],
    ['from', T_I32], ['to', T_I32], ['one', T_I32], ['two', T_I32], ['type', T_I32], ['file', T_I32], ['rank', T_I32],
    ['t', T_I32], ['cap', T_I32], ['dStart', T_I32], ['dEnd', T_I32], ['dir', T_I32], ['df', T_I32], ['dr', T_I32], ['f', T_I32], ['r', T_I32],
    ['bits', T_I64], ['tMask', T_I64], ['cMask', T_I64]
  ], () => d.seq(
    d.if_(d.get('capturesOnly'), [d.ret(d.call('generateCaptures', d.get('ply')))]),
    d.set('startIdx', d.shl(d.get('ply'), d.i32(8))),
    d.set('idx', d.get('startIdx')),
    d.set('us', d.gget('side')),
    d.set('promoRank', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(7), d.i32(0))),
    d.set('pawnStart', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(1), d.i32(6))),
    d.set('step', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(8), d.i32(-8))),
    d.set('tMask', d.not64(d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I64, d.gget('wOcc'), d.gget('bOcc')))),
    d.set('bits', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I64, d.gget('wOcc'), d.gget('bOcc'))),

    d.while_(d.eqz(d.i64_eqz(d.get('bits'))),
      h.popLsb('bits', 'from'),
      d.set('type', d.abs32(h.getBoard(d.get('from')))),
      d.set('file', d.and(d.get('from'), d.i32(7))),
      d.set('rank', d.shr(d.get('from'), d.i32(3))),

      d.if_(d.eq(d.get('type'), d.i32(1)), [
        d.set('one', d.add(d.get('from'), d.get('step'))),
        d.if_(d.and(d.ge(d.get('one'), d.i32(0)), d.lt(d.get('one'), d.i32(64))), [
          d.if_(d.eqz(h.getBoard(d.get('one'))), [
            d.if_(d.eq(d.shr(d.get('one'), d.i32(3)), d.get('promoRank')), [
              emitPushPromos('idx', d.get('from'), d.get('one'), d.i32(0))
            ], [
              emitPushMove('idx', d.get('from'), d.get('one'), d.i32(1), d.i32(0), d.i32(0), d.i32(0)),
              d.if_(d.eq(d.get('rank'), d.get('pawnStart')), [
                d.set('two', d.add(d.get('one'), d.get('step'))),
                d.if_(d.eqz(h.getBoard(d.get('two'))), [
                  emitPushMove('idx', d.get('from'), d.get('two'), d.i32(1), d.i32(0), d.i32(0), d.i32(1))
                ])
              ])
            ])
          ])
        ]),
        d.if_(d.gt(d.get('file'), d.i32(0)), [
          d.set('to', d.sub(d.get('one'), d.i32(1))),
          d.set('t', h.getBoard(d.get('to'))),
          d.if_(d.and(d.ne(d.get('t'), d.i32(0)), d.eq(d.ifVal(d.gt(d.get('t'), d.i32(0)), T_I32, d.i32(1), d.i32(-1)), d.neg(d.get('us')))), [
            d.set('cap', d.abs32(d.get('t'))),
            d.if_(d.eq(d.shr(d.get('to'), d.i32(3)), d.get('promoRank')), [
              emitPushPromos('idx', d.get('from'), d.get('to'), d.get('cap'))
            ], [
              emitPushMove('idx', d.get('from'), d.get('to'), d.i32(1), d.get('cap'), d.i32(0), d.i32(0))
            ])
          ], [
            d.if_(d.eq(d.get('to'), d.gget('ep')), [
              emitPushMove('idx', d.get('from'), d.get('to'), d.i32(1), d.i32(1), d.i32(0), d.i32(2))
            ])
          ])
        ]),
        d.if_(d.lt(d.get('file'), d.i32(7)), [
          d.set('to', d.add(d.get('one'), d.i32(1))),
          d.set('t', h.getBoard(d.get('to'))),
          d.if_(d.and(d.ne(d.get('t'), d.i32(0)), d.eq(d.ifVal(d.gt(d.get('t'), d.i32(0)), T_I32, d.i32(1), d.i32(-1)), d.neg(d.get('us')))), [
            d.set('cap', d.abs32(d.get('t'))),
            d.if_(d.eq(d.shr(d.get('to'), d.i32(3)), d.get('promoRank')), [
              emitPushPromos('idx', d.get('from'), d.get('to'), d.get('cap'))
            ], [
              emitPushMove('idx', d.get('from'), d.get('to'), d.i32(1), d.get('cap'), d.i32(0), d.i32(0))
            ])
          ], [
            d.if_(d.eq(d.get('to'), d.gget('ep')), [
              emitPushMove('idx', d.get('from'), d.get('to'), d.i32(1), d.i32(1), d.i32(0), d.i32(2))
            ])
          ])
        ])
      ], [
        d.if_(d.eq(d.get('type'), d.i32(2)), [
          d.set('cMask', d.i64_and(h.ld64A(M.KNIGHT_ATK, d.get('from')), d.get('tMask'))),
          d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
            h.popLsb('cMask', 'to'),
            d.set('t', d.abs32(h.getBoard(d.get('to')))),
            emitPushMove('idx', d.get('from'), d.get('to'), d.i32(2), d.get('t'), d.i32(0), d.i32(0))
          )
        ], [
          d.if_(d.eq(d.get('type'), d.i32(6)), [
            d.set('cMask', d.i64_and(h.ld64A(M.KING_ATK, d.get('from')), d.get('tMask'))),
            d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
              h.popLsb('cMask', 'to'),
              d.set('t', d.abs32(h.getBoard(d.get('to')))),
              emitPushMove('idx', d.get('from'), d.get('to'), d.i32(6), d.get('t'), d.i32(0), d.i32(0))
            ),
            d.if_(d.and(d.eq(d.get('us'), d.i32(1)), d.eq(d.get('from'), d.i32(4))), [
              d.if_(d.and(
                d.and(d.ne(d.and(d.gget('castling'), d.i32(1)), d.i32(0)), d.eq(h.getBoard(d.i32(7)), d.i32(4))),
                d.and(d.and(d.eqz(h.getBoard(d.i32(5))), d.eqz(h.getBoard(d.i32(6)))),
                  d.and(d.eqz(d.call('isSquareAttacked', d.i32(4), d.i32(-1))),
                    d.and(d.eqz(d.call('isSquareAttacked', d.i32(5), d.i32(-1))),
                      d.eqz(d.call('isSquareAttacked', d.i32(6), d.i32(-1))))))
              ), [
                emitPushMove('idx', d.i32(4), d.i32(6), d.i32(6), d.i32(0), d.i32(0), d.i32(4))
              ]),
              d.if_(d.and(
                d.and(d.ne(d.and(d.gget('castling'), d.i32(2)), d.i32(0)), d.eq(h.getBoard(d.i32(0)), d.i32(4))),
                d.and(d.and(d.eqz(h.getBoard(d.i32(1))), d.and(d.eqz(h.getBoard(d.i32(2))), d.eqz(h.getBoard(d.i32(3))))),
                  d.and(d.eqz(d.call('isSquareAttacked', d.i32(4), d.i32(-1))),
                    d.and(d.eqz(d.call('isSquareAttacked', d.i32(3), d.i32(-1))),
                      d.eqz(d.call('isSquareAttacked', d.i32(2), d.i32(-1))))))
              ), [
                emitPushMove('idx', d.i32(4), d.i32(2), d.i32(6), d.i32(0), d.i32(0), d.i32(8))
              ])
            ], [
              d.if_(d.and(d.eq(d.get('us'), d.i32(-1)), d.eq(d.get('from'), d.i32(60))), [
                d.if_(d.and(
                  d.and(d.ne(d.and(d.gget('castling'), d.i32(4)), d.i32(0)), d.eq(h.getBoard(d.i32(63)), d.i32(-4))),
                  d.and(d.and(d.eqz(h.getBoard(d.i32(61))), d.eqz(h.getBoard(d.i32(62)))),
                    d.and(d.eqz(d.call('isSquareAttacked', d.i32(60), d.i32(1))),
                      d.and(d.eqz(d.call('isSquareAttacked', d.i32(61), d.i32(1))),
                        d.eqz(d.call('isSquareAttacked', d.i32(62), d.i32(1))))))
                ), [
                  emitPushMove('idx', d.i32(60), d.i32(62), d.i32(6), d.i32(0), d.i32(0), d.i32(4))
                ]),
                d.if_(d.and(
                  d.and(d.ne(d.and(d.gget('castling'), d.i32(8)), d.i32(0)), d.eq(h.getBoard(d.i32(56)), d.i32(-4))),
                  d.and(d.and(d.eqz(h.getBoard(d.i32(57))), d.and(d.eqz(h.getBoard(d.i32(58))), d.eqz(h.getBoard(d.i32(59))))),
                    d.and(d.eqz(d.call('isSquareAttacked', d.i32(60), d.i32(1))),
                      d.and(d.eqz(d.call('isSquareAttacked', d.i32(59), d.i32(1))),
                        d.eqz(d.call('isSquareAttacked', d.i32(58), d.i32(1))))))
                ), [
                  emitPushMove('idx', d.i32(60), d.i32(58), d.i32(6), d.i32(0), d.i32(0), d.i32(8))
                ])
              ])
            ])
          ], [
            d.set('dStart', d.ifVal(d.eq(d.get('type'), d.i32(4)), T_I32, d.i32(4), d.i32(0))),
            d.set('dEnd', d.ifVal(d.eq(d.get('type'), d.i32(3)), T_I32, d.i32(4), d.i32(8))),
            d.for_('dir', d.get('dStart'), d.lt(d.get('dir'), d.get('dEnd')), d.add(d.get('dir'), d.i32(1)),
              d.set('df', h.ld32A(M.ALL_DF, d.get('dir'))),
              d.set('dr', h.ld32A(M.ALL_DR, d.get('dir'))),
              d.set('f', d.add(d.get('file'), d.get('df'))),
              d.set('r', d.add(d.get('rank'), d.get('dr'))),
              d.blockL('slideDone', [
                d.loopL('slideLp', [
                  d.brIfL('slideDone', d.or(d.or(d.lt(d.get('f'), d.i32(0)), d.ge(d.get('f'), d.i32(8))),
                    d.or(d.lt(d.get('r'), d.i32(0)), d.ge(d.get('r'), d.i32(8))))),
                  d.set('to', d.or(d.shl(d.get('r'), d.i32(3)), d.get('f'))),
                  d.set('t', h.getBoard(d.get('to'))),
                  d.if_(d.eqz(d.get('t')), [
                    emitPushMove('idx', d.get('from'), d.get('to'), d.get('type'), d.i32(0), d.i32(0), d.i32(0))
                  ], [
                    d.if_(d.eq(d.ifVal(d.gt(d.get('t'), d.i32(0)), T_I32, d.i32(1), d.i32(-1)), d.neg(d.get('us'))), [
                      emitPushMove('idx', d.get('from'), d.get('to'), d.get('type'), d.abs32(d.get('t')), d.i32(0), d.i32(0))
                    ]),
                    d.brL('slideDone')
                  ]),
                  d.set('f', d.add(d.get('f'), d.get('df'))),
                  d.set('r', d.add(d.get('r'), d.get('dr'))),
                  d.brL('slideLp')
                ])
              ])
            )
          ])
        ])
      ])
    ),
    d.sub(d.get('idx'), d.get('startIdx'))
  ));

  // 4. generateQuietMoves(ply) -> count
  b.addFunc('generateQuietMoves', [['ply', T_I32]], T_I32, [
    ['idx', T_I32], ['startIdx', T_I32], ['us', T_I32], ['promoRank', T_I32], ['pawnStart', T_I32], ['step', T_I32],
    ['from', T_I32], ['to', T_I32], ['one', T_I32], ['two', T_I32], ['type', T_I32], ['rank', T_I32],
    ['dStart', T_I32], ['dEnd', T_I32], ['dir', T_I32], ['bs', T_I32],
    ['bits', T_I64], ['emptyMask', T_I64], ['allOcc', T_I64], ['cMask', T_I64], ['ray', T_I64], ['blk', T_I64], ['qRay', T_I64]
  ], () => d.seq(
    d.set('startIdx', d.shl(d.get('ply'), d.i32(8))),
    d.set('idx', d.get('startIdx')),
    d.set('us', d.gget('side')),
    d.set('promoRank', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(7), d.i32(0))),
    d.set('pawnStart', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(1), d.i32(6))),
    d.set('step', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(8), d.i32(-8))),
    d.set('allOcc', d.i64_or(d.gget('wOcc'), d.gget('bOcc'))),
    d.set('emptyMask', d.not64(d.get('allOcc'))),
    d.set('bits', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I64, d.gget('wOcc'), d.gget('bOcc'))),

    d.while_(d.eqz(d.i64_eqz(d.get('bits'))),
      h.popLsb('bits', 'from'),
      d.set('type', d.abs32(h.getBoard(d.get('from')))),
      d.set('rank', d.shr(d.get('from'), d.i32(3))),

      d.if_(d.eq(d.get('type'), d.i32(1)), [
        d.set('one', d.add(d.get('from'), d.get('step'))),
        d.if_(d.and(d.and(d.ge(d.get('one'), d.i32(0)), d.lt(d.get('one'), d.i32(64))),
          d.and(d.eqz(h.getBoard(d.get('one'))), d.ne(d.shr(d.get('one'), d.i32(3)), d.get('promoRank')))), [
          emitPushMove('idx', d.get('from'), d.get('one'), d.i32(1), d.i32(0), d.i32(0), d.i32(0)),
          d.if_(d.eq(d.get('rank'), d.get('pawnStart')), [
            d.set('two', d.add(d.get('one'), d.get('step'))),
            d.if_(d.eqz(h.getBoard(d.get('two'))), [
              emitPushMove('idx', d.get('from'), d.get('two'), d.i32(1), d.i32(0), d.i32(0), d.i32(1))
            ])
          ])
        ])
      ], [
        d.if_(d.eq(d.get('type'), d.i32(2)), [
          d.set('cMask', d.i64_and(h.ld64A(M.KNIGHT_ATK, d.get('from')), d.get('emptyMask'))),
          d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
            h.popLsb('cMask', 'to'),
            emitPushMove('idx', d.get('from'), d.get('to'), d.i32(2), d.i32(0), d.i32(0), d.i32(0))
          )
        ], [
          d.if_(d.eq(d.get('type'), d.i32(6)), [
            d.set('cMask', d.i64_and(h.ld64A(M.KING_ATK, d.get('from')), d.get('emptyMask'))),
            d.while_(d.eqz(d.i64_eqz(d.get('cMask'))),
              h.popLsb('cMask', 'to'),
              emitPushMove('idx', d.get('from'), d.get('to'), d.i32(6), d.i32(0), d.i32(0), d.i32(0))
            ),
            d.if_(d.and(d.eq(d.get('us'), d.i32(1)), d.eq(d.get('from'), d.i32(4))), [
              d.if_(d.and(
                d.and(d.ne(d.and(d.gget('castling'), d.i32(1)), d.i32(0)), d.eq(h.getBoard(d.i32(7)), d.i32(4))),
                d.and(d.and(d.eqz(h.getBoard(d.i32(5))), d.eqz(h.getBoard(d.i32(6)))),
                  d.and(d.eqz(d.call('isSquareAttacked', d.i32(4), d.i32(-1))),
                    d.and(d.eqz(d.call('isSquareAttacked', d.i32(5), d.i32(-1))),
                      d.eqz(d.call('isSquareAttacked', d.i32(6), d.i32(-1))))))
              ), [
                emitPushMove('idx', d.i32(4), d.i32(6), d.i32(6), d.i32(0), d.i32(0), d.i32(4))
              ]),
              d.if_(d.and(
                d.and(d.ne(d.and(d.gget('castling'), d.i32(2)), d.i32(0)), d.eq(h.getBoard(d.i32(0)), d.i32(4))),
                d.and(d.and(d.eqz(h.getBoard(d.i32(1))), d.and(d.eqz(h.getBoard(d.i32(2))), d.eqz(h.getBoard(d.i32(3))))),
                  d.and(d.eqz(d.call('isSquareAttacked', d.i32(4), d.i32(-1))),
                    d.and(d.eqz(d.call('isSquareAttacked', d.i32(3), d.i32(-1))),
                      d.eqz(d.call('isSquareAttacked', d.i32(2), d.i32(-1))))))
              ), [
                emitPushMove('idx', d.i32(4), d.i32(2), d.i32(6), d.i32(0), d.i32(0), d.i32(8))
              ])
            ], [
              d.if_(d.and(d.eq(d.get('us'), d.i32(-1)), d.eq(d.get('from'), d.i32(60))), [
                d.if_(d.and(
                  d.and(d.ne(d.and(d.gget('castling'), d.i32(4)), d.i32(0)), d.eq(h.getBoard(d.i32(63)), d.i32(-4))),
                  d.and(d.and(d.eqz(h.getBoard(d.i32(61))), d.eqz(h.getBoard(d.i32(62)))),
                    d.and(d.eqz(d.call('isSquareAttacked', d.i32(60), d.i32(1))),
                      d.and(d.eqz(d.call('isSquareAttacked', d.i32(61), d.i32(1))),
                        d.eqz(d.call('isSquareAttacked', d.i32(62), d.i32(1))))))
                ), [
                  emitPushMove('idx', d.i32(60), d.i32(62), d.i32(6), d.i32(0), d.i32(0), d.i32(4))
                ]),
                d.if_(d.and(
                  d.and(d.ne(d.and(d.gget('castling'), d.i32(8)), d.i32(0)), d.eq(h.getBoard(d.i32(56)), d.i32(-4))),
                  d.and(d.and(d.eqz(h.getBoard(d.i32(57))), d.and(d.eqz(h.getBoard(d.i32(58))), d.eqz(h.getBoard(d.i32(59))))),
                    d.and(d.eqz(d.call('isSquareAttacked', d.i32(60), d.i32(1))),
                      d.and(d.eqz(d.call('isSquareAttacked', d.i32(59), d.i32(1))),
                        d.eqz(d.call('isSquareAttacked', d.i32(58), d.i32(1))))))
                ), [
                  emitPushMove('idx', d.i32(60), d.i32(58), d.i32(6), d.i32(0), d.i32(0), d.i32(8))
                ])
              ])
            ])
          ], [
            d.set('dStart', d.ifVal(d.eq(d.get('type'), d.i32(4)), T_I32, d.i32(4), d.i32(0))),
            d.set('dEnd', d.ifVal(d.eq(d.get('type'), d.i32(3)), T_I32, d.i32(4), d.i32(8))),
            d.for_('dir', d.get('dStart'), d.lt(d.get('dir'), d.get('dEnd')), d.add(d.get('dir'), d.i32(1)),
              d.set('ray', h.ld64A(M.RAY_BB, d.or(d.shl(d.get('dir'), d.i32(6)), d.get('from')))),
              d.set('blk', d.i64_and(d.get('allOcc'), d.get('ray'))),
              d.if_(d.i64_eqz(d.get('blk')), [
                d.set('qRay', d.get('ray'))
              ], [
                d.set('bs', firstBlockerSq(d.get('dir'), d.get('blk'))),
                d.set('qRay', d.i64_and(d.i64_xor(d.get('ray'), h.ld64A(M.RAY_BB, d.or(d.shl(d.get('dir'), d.i32(6)), d.get('bs')))), d.not64(d.bit64(d.get('bs')))))
              ]),
              d.while_(d.eqz(d.i64_eqz(d.get('qRay'))),
                h.popLsb('qRay', 'to'),
                emitPushMove('idx', d.get('from'), d.get('to'), d.get('type'), d.i32(0), d.i32(0), d.i32(0))
              )
            )
          ])
        ])
      ])
    ),
    d.sub(d.get('idx'), d.get('startIdx'))
  ));

  // 5. unmakeSpecialMove
  b.addFunc('unmakeSpecialMove', [
    ['from', T_I32], ['to', T_I32], ['piece', T_I32], ['promo', T_I32],
    ['flags', T_I32], ['us', T_I32], ['capPiece', T_I32],
    ['fromBit', T_I64], ['toBit', T_I64]
  ], T_VOID, [
    ['ct', T_I32], ['epCapSq', T_I32], ['isK', T_I32], ['rf', T_I32], ['rt', T_I32],
    ['epBit', T_I64], ['rfBit', T_I64], ['rtBit', T_I64]
  ], () => d.seq(
    d.if_(d.eq(d.get('us'), d.i32(1)), [
      d.if_(d.ne(d.get('promo'), d.i32(0)), [
        h.incPCnt(d.i32(1), d.i32(1)),
        h.incPCnt(d.get('promo'), d.i32(-1)),
        d.gset('wPawns', d.i64_or(d.gget('wPawns'), d.get('fromBit'))),
        d.gset('wNonPawn', d.i64_and(d.gget('wNonPawn'), d.not64(d.get('toBit'))))
      ], [
        d.if_(d.eq(d.get('piece'), d.i32(1)), [
          swapBit64('wPawns', d.get('fromBit'), d.get('toBit'))
        ], [
          d.if_(d.lt(d.get('piece'), d.i32(6)), [
            swapBit64('wNonPawn', d.get('fromBit'), d.get('toBit'))
          ])
        ])
      ])
    ], [
      d.if_(d.ne(d.get('promo'), d.i32(0)), [
        h.incPCnt(d.i32(8), d.i32(1)),
        h.incPCnt(d.add(d.i32(7), d.get('promo')), d.i32(-1)),
        d.gset('bPawns', d.i64_or(d.gget('bPawns'), d.get('fromBit'))),
        d.gset('bNonPawn', d.i64_and(d.gget('bNonPawn'), d.not64(d.get('toBit'))))
      ], [
        d.if_(d.eq(d.get('piece'), d.i32(1)), [
          swapBit64('bPawns', d.get('fromBit'), d.get('toBit'))
        ], [
          d.if_(d.lt(d.get('piece'), d.i32(6)), [
            swapBit64('bNonPawn', d.get('fromBit'), d.get('toBit'))
          ])
        ])
      ])
    ]),

    d.if_(d.ne(d.and(d.get('flags'), d.i32(2)), d.i32(0)), [
      h.setBoard(d.get('to'), d.i32(0)),
      d.set('epCapSq', d.add(d.get('to'), d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(-8), d.i32(8)))),
      h.setBoard(d.get('epCapSq'), d.get('capPiece')),
      d.set('epBit', d.bit64(d.get('epCapSq'))),
      d.if_(d.eq(d.get('us'), d.i32(1)), [
        h.incPCnt(d.i32(8), d.i32(1)),
        d.gset('bOcc', d.i64_or(d.gget('bOcc'), d.get('epBit'))),
        d.gset('bPawns', d.i64_or(d.gget('bPawns'), d.get('epBit')))
      ], [
        h.incPCnt(d.i32(1), d.i32(1)),
        d.gset('wOcc', d.i64_or(d.gget('wOcc'), d.get('epBit'))),
        d.gset('wPawns', d.i64_or(d.gget('wPawns'), d.get('epBit')))
      ])
    ], [
      h.setBoard(d.get('to'), d.get('capPiece')),
      d.if_(d.ne(d.get('capPiece'), d.i32(0)), [
        d.if_(d.eq(d.get('us'), d.i32(1)), [
          d.set('ct', d.neg(d.get('capPiece'))),
          h.incPCnt(d.add(d.i32(7), d.get('ct')), d.i32(1)),
          d.gset('bOcc', d.i64_or(d.gget('bOcc'), d.get('toBit'))),
          d.if_(d.eq(d.get('ct'), d.i32(1)), [
            d.gset('bPawns', d.i64_or(d.gget('bPawns'), d.get('toBit')))
          ], [
            d.if_(d.lt(d.get('ct'), d.i32(6)), [
              d.gset('bNonPawn', d.i64_or(d.gget('bNonPawn'), d.get('toBit')))
            ])
          ])
        ], [
          d.set('ct', d.get('capPiece')),
          h.incPCnt(d.get('ct'), d.i32(1)),
          d.gset('wOcc', d.i64_or(d.gget('wOcc'), d.get('toBit'))),
          d.if_(d.eq(d.get('ct'), d.i32(1)), [
            d.gset('wPawns', d.i64_or(d.gget('wPawns'), d.get('toBit')))
          ], [
            d.if_(d.lt(d.get('ct'), d.i32(6)), [
              d.gset('wNonPawn', d.i64_or(d.gget('wNonPawn'), d.get('toBit')))
            ])
          ])
        ])
      ])
    ]),

    d.if_(d.ne(d.and(d.get('flags'), d.i32(12)), d.i32(0)), [
      d.set('isK', d.ne(d.and(d.get('flags'), d.i32(4)), d.i32(0))),
      d.set('rf', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32,
        d.ifVal(d.get('isK'), T_I32, d.i32(7), d.i32(0)),
        d.ifVal(d.get('isK'), T_I32, d.i32(63), d.i32(56)))),
      d.set('rt', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32,
        d.ifVal(d.get('isK'), T_I32, d.i32(5), d.i32(3)),
        d.ifVal(d.get('isK'), T_I32, d.i32(61), d.i32(59)))),
      h.setBoard(d.get('rf'), h.getBoard(d.get('rt'))),
      h.setBoard(d.get('rt'), d.i32(0)),
      d.set('rfBit', d.bit64(d.get('rf'))),
      d.set('rtBit', d.bit64(d.get('rt'))),
      d.if_(d.eq(d.get('us'), d.i32(1)), [
        swapBit64('wOcc', d.get('rfBit'), d.get('rtBit')),
        swapBit64('wNonPawn', d.get('rfBit'), d.get('rtBit'))
      ], [
        swapBit64('bOcc', d.get('rfBit'), d.get('rtBit')),
        swapBit64('bNonPawn', d.get('rfBit'), d.get('rtBit'))
      ])
    ])
  ));

  // 6. unmakeMove(m, ply)
  b.addFunc('unmakeMove', [['m', T_I32], ['ply', T_I32]], T_VOID, [
    ['from', T_I32], ['to', T_I32], ['piece', T_I32], ['promo', T_I32], ['flags', T_I32], ['us', T_I32],
    ['packedState', T_I32], ['packedPh', T_I32], ['capPiece', T_I32], ['ct', T_I32],
    ['fromBit', T_I64], ['toBit', T_I64]
  ], () => d.seq(
    d.set('from', d.and(d.get('m'), d.i32(63))),
    d.set('to', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
    d.set('piece', d.and(d.shru(d.get('m'), d.i32(12)), d.i32(7))),
    d.set('promo', d.and(d.shru(d.get('m'), d.i32(18)), d.i32(7))),
    d.set('flags', d.and(d.shru(d.get('m'), d.i32(21)), d.i32(15))),
    d.set('us', d.neg(d.gget('side'))),
    d.gset('side', d.get('us')),

    d.set('packedState', h.ld32A(M.undoState, d.get('ply'))),
    d.gset('castling', d.and(d.get('packedState'), d.i32(15))),
    d.gset('ep', d.sub(d.and(d.shru(d.get('packedState'), d.i32(4)), d.i32(127)), d.i32(1))),
    d.gset('wk', d.and(d.shru(d.get('packedState'), d.i32(11)), d.i32(63))),
    d.gset('bk', d.and(d.shru(d.get('packedState'), d.i32(17)), d.i32(63))),
    d.gset('halfmove', h.ld32A(M.undoHalf, d.get('ply'))),
    d.gset('hash', h.ld64A(M.undoHash, d.get('ply'))),
    d.gset('incMg', h.ld32A(M.undoMg, d.get('ply'))),
    d.gset('incEg', h.ld32A(M.undoEg, d.get('ply'))),
    d.set('packedPh', h.ld32A(M.undoPhases, d.get('ply'))),
    d.gset('incPhase', d.and(d.get('packedPh'), d.i32(255))),
    d.gset('incWPhase', d.and(d.shru(d.get('packedPh'), d.i32(8)), d.i32(255))),
    d.gset('incBPhase', d.and(d.shru(d.get('packedPh'), d.i32(16)), d.i32(255))),
    d.gset('incWRawMat', h.ld32A(M.undoWRaw, d.get('ply'))),
    d.gset('incBRawMat', h.ld32A(M.undoBRaw, d.get('ply'))),
    d.gset('pawnHash', h.ld64A(M.undoPawnHash, d.get('ply'))),

    d.set('capPiece', h.ld8sA(M.undoCap, d.get('ply'))),
    h.setBoard(d.get('from'), d.mul(d.get('us'), d.get('piece'))),
    d.set('fromBit', d.bit64(d.get('from'))),
    d.set('toBit', d.bit64(d.get('to'))),

    d.if_(d.eq(d.get('us'), d.i32(1)), [
      swapBit64('wOcc', d.get('fromBit'), d.get('toBit'))
    ], [
      swapBit64('bOcc', d.get('fromBit'), d.get('toBit'))
    ]),

    d.if_(d.or(d.ne(d.get('promo'), d.i32(0)), d.ne(d.and(d.get('flags'), d.i32(14)), d.i32(0))), [
      d.call('unmakeSpecialMove', d.get('from'), d.get('to'), d.get('piece'), d.get('promo'),
        d.get('flags'), d.get('us'), d.get('capPiece'), d.get('fromBit'), d.get('toBit')),
      d.ret()
    ]),

    h.setBoard(d.get('to'), d.get('capPiece')),
    d.if_(d.eq(d.get('us'), d.i32(1)), [
      d.if_(d.eq(d.get('piece'), d.i32(1)), [
        swapBit64('wPawns', d.get('fromBit'), d.get('toBit'))
      ], [
        d.if_(d.lt(d.get('piece'), d.i32(6)), [
          swapBit64('wNonPawn', d.get('fromBit'), d.get('toBit'))
        ])
      ]),
      d.if_(d.ne(d.get('capPiece'), d.i32(0)), [
        d.set('ct', d.neg(d.get('capPiece'))),
        h.incPCnt(d.add(d.i32(7), d.get('ct')), d.i32(1)),
        d.gset('bOcc', d.i64_or(d.gget('bOcc'), d.get('toBit'))),
        d.if_(d.eq(d.get('ct'), d.i32(1)), [
          d.gset('bPawns', d.i64_or(d.gget('bPawns'), d.get('toBit')))
        ], [
          d.if_(d.lt(d.get('ct'), d.i32(6)), [
            d.gset('bNonPawn', d.i64_or(d.gget('bNonPawn'), d.get('toBit')))
          ])
        ])
      ])
    ], [
      d.if_(d.eq(d.get('piece'), d.i32(1)), [
        swapBit64('bPawns', d.get('fromBit'), d.get('toBit'))
      ], [
        d.if_(d.lt(d.get('piece'), d.i32(6)), [
          swapBit64('bNonPawn', d.get('fromBit'), d.get('toBit'))
        ])
      ]),
      d.if_(d.ne(d.get('capPiece'), d.i32(0)), [
        d.set('ct', d.get('capPiece')),
        h.incPCnt(d.get('ct'), d.i32(1)),
        d.gset('wOcc', d.i64_or(d.gget('wOcc'), d.get('toBit'))),
        d.if_(d.eq(d.get('ct'), d.i32(1)), [
          d.gset('wPawns', d.i64_or(d.gget('wPawns'), d.get('toBit')))
        ], [
          d.if_(d.lt(d.get('ct'), d.i32(6)), [
            d.gset('wNonPawn', d.i64_or(d.gget('wNonPawn'), d.get('toBit')))
          ])
        ])
      ])
    ])
  ), true);

  // 7. makeSpecialMove(m, ply, from, to, piece, promo, flags, us, hKey) -> i32
  b.addFunc('makeSpecialMove', [
    ['m', T_I32], ['ply', T_I32], ['from', T_I32], ['to', T_I32],
    ['piece', T_I32], ['promo', T_I32], ['flags', T_I32], ['us', T_I32], ['hKey', T_I64]
  ], T_I32, [
    ['capPiece', T_I32], ['epCapSq', T_I32], ['ps', T_I32], ['ct', T_I32], ['ph', T_I32],
    ['placedType', T_I32], ['placed', T_I32], ['pTo', T_I32], ['isK', T_I32],
    ['rf', T_I32], ['rt', T_I32], ['rook', T_I32], ['myKingSq', T_I32],
    ['epBit', T_I64], ['toBit', T_I64], ['rfBit', T_I64], ['rtBit', T_I64]
  ], () => d.seq(
    d.set('capPiece', h.getBoard(d.get('to'))),
    d.set('toBit', d.bit64(d.get('to'))),

    d.if_(d.ne(d.and(d.get('flags'), d.i32(2)), d.i32(0)), [
      d.set('epCapSq', d.add(d.get('to'), d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.i32(-8), d.i32(8)))),
      d.set('capPiece', h.getBoard(d.get('epCapSq'))),
      h.setBoard(d.get('epCapSq'), d.i32(0)),
      d.set('epBit', d.bit64(d.get('epCapSq'))),
      d.set('hKey', d.i64_xor(d.get('hKey'), h.ld64A(M.Z_PIECE, zPieceIdx(d.get('capPiece'), d.get('epCapSq'))))),
      d.gset('pawnHash', d.i64_xor(d.gget('pawnHash'), h.ld64A(M.Z_PIECE, zPieceIdx(d.get('capPiece'), d.get('epCapSq'))))),
      d.if_(d.eq(d.get('us'), d.i32(1)), [
        d.gset('bOcc', d.i64_and(d.gget('bOcc'), d.not64(d.get('epBit')))),
        d.gset('bPawns', d.i64_and(d.gget('bPawns'), d.not64(d.get('epBit')))),
        h.incPCnt(d.i32(8), d.i32(-1)),
        d.set('ps', d.xor(d.get('epCapSq'), d.i32(56))),
        d.gset('incMg', d.add(d.gget('incMg'), d.add(d.i32(100), h.ld32A(M.MG_PST, d.add(d.i32(64), d.get('ps')))))),
        d.gset('incEg', d.add(d.gget('incEg'), d.add(d.i32(110), h.ld32A(M.EG_PST, d.add(d.i32(64), d.get('ps')))))),
        d.gset('incBRawMat', d.sub(d.gget('incBRawMat'), d.i32(100)))
      ], [
        d.gset('wOcc', d.i64_and(d.gget('wOcc'), d.not64(d.get('epBit')))),
        d.gset('wPawns', d.i64_and(d.gget('wPawns'), d.not64(d.get('epBit')))),
        h.incPCnt(d.i32(1), d.i32(-1)),
        d.gset('incMg', d.sub(d.gget('incMg'), d.add(d.i32(100), h.ld32A(M.MG_PST, d.add(d.i32(64), d.get('epCapSq')))))),
        d.gset('incEg', d.sub(d.gget('incEg'), d.add(d.i32(110), h.ld32A(M.EG_PST, d.add(d.i32(64), d.get('epCapSq')))))),
        d.gset('incWRawMat', d.sub(d.gget('incWRawMat'), d.i32(100)))
      ])
    ], [
      d.if_(d.ne(d.get('capPiece'), d.i32(0)), [
        d.set('hKey', d.i64_xor(d.get('hKey'), h.ld64A(M.Z_PIECE, zPieceIdx(d.get('capPiece'), d.get('to'))))),
        d.if_(d.eq(d.get('us'), d.i32(1)), [
          d.set('ct', d.neg(d.get('capPiece'))),
          d.gset('bOcc', d.i64_and(d.gget('bOcc'), d.not64(d.get('toBit')))),
          h.incPCnt(d.add(d.i32(7), d.get('ct')), d.i32(-1)),
          d.set('ps', d.xor(d.get('to'), d.i32(56))),
          d.gset('incMg', d.add(d.gget('incMg'), d.add(h.ld32A(M.MG_VAL, d.get('ct')), h.ld32A(M.MG_PST, d.add(d.shl(d.get('ct'), d.i32(6)), d.get('ps')))))),
          d.gset('incEg', d.add(d.gget('incEg'), d.add(h.ld32A(M.EG_VAL, d.get('ct')), h.ld32A(M.EG_PST, d.add(d.shl(d.get('ct'), d.i32(6)), d.get('ps')))))),
          d.set('ph', h.ld32A(M.PHASE_INC, d.get('ct'))),
          d.gset('incPhase', d.sub(d.gget('incPhase'), d.get('ph'))),
          d.if_(d.eq(d.get('ct'), d.i32(1)), [
            d.gset('bPawns', d.i64_and(d.gget('bPawns'), d.not64(d.get('toBit')))),
            d.gset('incBRawMat', d.sub(d.gget('incBRawMat'), d.i32(100))),
            d.gset('pawnHash', d.i64_xor(d.gget('pawnHash'), h.ld64A(M.Z_PIECE, zPieceIdx(d.i32(-1), d.get('to')))))
          ], [
            d.if_(d.lt(d.get('ct'), d.i32(6)), [
              d.gset('bNonPawn', d.i64_and(d.gget('bNonPawn'), d.not64(d.get('toBit')))),
              d.gset('incBPhase', d.sub(d.gget('incBPhase'), d.get('ph'))),
              d.gset('incBRawMat', d.sub(d.gget('incBRawMat'), h.ld32A(M.MG_VAL, d.get('ct'))))
            ])
          ])
        ], [
          d.set('ct', d.get('capPiece')),
          d.gset('wOcc', d.i64_and(d.gget('wOcc'), d.not64(d.get('toBit')))),
          h.incPCnt(d.get('ct'), d.i32(-1)),
          d.gset('incMg', d.sub(d.gget('incMg'), d.add(h.ld32A(M.MG_VAL, d.get('ct')), h.ld32A(M.MG_PST, d.add(d.shl(d.get('ct'), d.i32(6)), d.get('to')))))),
          d.gset('incEg', d.sub(d.gget('incEg'), d.add(h.ld32A(M.EG_VAL, d.get('ct')), h.ld32A(M.EG_PST, d.add(d.shl(d.get('ct'), d.i32(6)), d.get('to')))))),
          d.set('ph', h.ld32A(M.PHASE_INC, d.get('ct'))),
          d.gset('incPhase', d.sub(d.gget('incPhase'), d.get('ph'))),
          d.if_(d.eq(d.get('ct'), d.i32(1)), [
            d.gset('wPawns', d.i64_and(d.gget('wPawns'), d.not64(d.get('toBit')))),
            d.gset('incWRawMat', d.sub(d.gget('incWRawMat'), d.i32(100))),
            d.gset('pawnHash', d.i64_xor(d.gget('pawnHash'), h.ld64A(M.Z_PIECE, zPieceIdx(d.i32(1), d.get('to')))))
          ], [
            d.if_(d.lt(d.get('ct'), d.i32(6)), [
              d.gset('wNonPawn', d.i64_and(d.gget('wNonPawn'), d.not64(d.get('toBit')))),
              d.gset('incWPhase', d.sub(d.gget('incWPhase'), d.get('ph'))),
              d.gset('incWRawMat', d.sub(d.gget('incWRawMat'), h.ld32A(M.MG_VAL, d.get('ct'))))
            ])
          ])
        ])
      ])
    ]),

    h.st8A(M.undoCap, d.get('ply'), d.get('capPiece')),
    d.set('placedType', d.ifVal(d.ne(d.get('promo'), d.i32(0)), T_I32, d.get('promo'), d.get('piece'))),
    d.set('placed', d.mul(d.get('us'), d.get('placedType'))),
    h.setBoard(d.get('to'), d.get('placed')),
    d.set('hKey', d.i64_xor(d.get('hKey'), h.ld64A(M.Z_PIECE, zPieceIdx(d.get('placed'), d.get('to'))))),

    d.if_(d.eq(d.get('us'), d.i32(1)), [
      d.gset('wOcc', d.i64_or(d.gget('wOcc'), d.get('toBit'))),
      d.if_(d.ne(d.get('promo'), d.i32(0)), [
        h.incPCnt(d.i32(1), d.i32(-1)),
        h.incPCnt(d.get('promo'), d.i32(1)),
        d.gset('wNonPawn', d.i64_or(d.gget('wNonPawn'), d.get('toBit'))),
        d.set('ph', h.ld32A(M.PHASE_INC, d.get('promo'))),
        d.gset('incPhase', d.add(d.gget('incPhase'), d.get('ph'))),
        d.gset('incWPhase', d.add(d.gget('incWPhase'), d.get('ph'))),
        d.gset('incWRawMat', d.add(d.gget('incWRawMat'), d.sub(h.ld32A(M.MG_VAL, d.get('promo')), d.i32(100)))),
        d.gset('incMg', d.add(d.gget('incMg'), d.add(d.sub(h.ld32A(M.MG_VAL, d.get('promo')), d.i32(100)), h.ld32A(M.MG_PST, d.add(d.shl(d.get('promo'), d.i32(6)), d.get('to')))))),
        d.gset('incEg', d.add(d.gget('incEg'), d.add(d.sub(h.ld32A(M.EG_VAL, d.get('promo')), d.i32(110)), h.ld32A(M.EG_PST, d.add(d.shl(d.get('promo'), d.i32(6)), d.get('to'))))))
      ], [
        d.if_(d.eq(d.get('piece'), d.i32(1)), [
          d.gset('wPawns', d.i64_or(d.gget('wPawns'), d.get('toBit'))),
          d.gset('pawnHash', d.i64_xor(d.gget('pawnHash'), h.ld64A(M.Z_PIECE, zPieceIdx(d.i32(1), d.get('to')))))
        ], [
          d.if_(d.lt(d.get('piece'), d.i32(6)), [
            d.gset('wNonPawn', d.i64_or(d.gget('wNonPawn'), d.get('toBit')))
          ])
        ]),
        d.gset('incMg', d.add(d.gget('incMg'), h.ld32A(M.MG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('to'))))),
        d.gset('incEg', d.add(d.gget('incEg'), h.ld32A(M.EG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('to')))))
      ])
    ], [
      d.gset('bOcc', d.i64_or(d.gget('bOcc'), d.get('toBit'))),
      d.set('pTo', d.xor(d.get('to'), d.i32(56))),
      d.if_(d.ne(d.get('promo'), d.i32(0)), [
        h.incPCnt(d.i32(8), d.i32(-1)),
        h.incPCnt(d.add(d.i32(7), d.get('promo')), d.i32(1)),
        d.gset('bNonPawn', d.i64_or(d.gget('bNonPawn'), d.get('toBit'))),
        d.set('ph', h.ld32A(M.PHASE_INC, d.get('promo'))),
        d.gset('incPhase', d.add(d.gget('incPhase'), d.get('ph'))),
        d.gset('incBPhase', d.add(d.gget('incBPhase'), d.get('ph'))),
        d.gset('incBRawMat', d.add(d.gget('incBRawMat'), d.sub(h.ld32A(M.MG_VAL, d.get('promo')), d.i32(100)))),
        d.gset('incMg', d.sub(d.gget('incMg'), d.add(d.sub(h.ld32A(M.MG_VAL, d.get('promo')), d.i32(100)), h.ld32A(M.MG_PST, d.add(d.shl(d.get('promo'), d.i32(6)), d.get('pTo')))))),
        d.gset('incEg', d.sub(d.gget('incEg'), d.add(d.sub(h.ld32A(M.EG_VAL, d.get('promo')), d.i32(110)), h.ld32A(M.EG_PST, d.add(d.shl(d.get('promo'), d.i32(6)), d.get('pTo'))))))
      ], [
        d.if_(d.eq(d.get('piece'), d.i32(1)), [
          d.gset('bPawns', d.i64_or(d.gget('bPawns'), d.get('toBit'))),
          d.gset('pawnHash', d.i64_xor(d.gget('pawnHash'), h.ld64A(M.Z_PIECE, zPieceIdx(d.i32(-1), d.get('to')))))
        ], [
          d.if_(d.lt(d.get('piece'), d.i32(6)), [
            d.gset('bNonPawn', d.i64_or(d.gget('bNonPawn'), d.get('toBit')))
          ])
        ]),
        d.gset('incMg', d.sub(d.gget('incMg'), h.ld32A(M.MG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('pTo'))))),
        d.gset('incEg', d.sub(d.gget('incEg'), h.ld32A(M.EG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('pTo')))))
      ])
    ]),

    d.if_(d.eq(d.get('piece'), d.i32(6)), [
      d.if_(d.eq(d.get('us'), d.i32(1)), [
        d.gset('wk', d.get('to')),
        d.gset('castling', d.and(d.gget('castling'), d.i32(~3)))
      ], [
        d.gset('bk', d.get('to')),
        d.gset('castling', d.and(d.gget('castling'), d.i32(~12)))
      ]),
      d.if_(d.ne(d.and(d.get('flags'), d.i32(12)), d.i32(0)), [
        d.set('isK', d.ne(d.and(d.get('flags'), d.i32(4)), d.i32(0))),
        d.set('rf', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32,
          d.ifVal(d.get('isK'), T_I32, d.i32(7), d.i32(0)),
          d.ifVal(d.get('isK'), T_I32, d.i32(63), d.i32(56)))),
        d.set('rt', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32,
          d.ifVal(d.get('isK'), T_I32, d.i32(5), d.i32(3)),
          d.ifVal(d.get('isK'), T_I32, d.i32(61), d.i32(59)))),
        d.set('rook', h.getBoard(d.get('rf'))),
        h.setBoard(d.get('rf'), d.i32(0)),
        h.setBoard(d.get('rt'), d.get('rook')),
        d.set('hKey', d.i64_xor(d.get('hKey'),
          d.i64_xor(h.ld64A(M.Z_PIECE, zPieceIdx(d.get('rook'), d.get('rf'))),
            h.ld64A(M.Z_PIECE, zPieceIdx(d.get('rook'), d.get('rt')))))),
        d.set('rfBit', d.bit64(d.get('rf'))),
        d.set('rtBit', d.bit64(d.get('rt'))),
        d.if_(d.eq(d.get('us'), d.i32(1)), [
          swapBit64('wOcc', d.get('rtBit'), d.get('rfBit')),
          swapBit64('wNonPawn', d.get('rtBit'), d.get('rfBit')),
          d.gset('incMg', d.add(d.gget('incMg'), d.sub(h.ld32A(M.MG_PST, d.add(d.i32(256), d.get('rt'))), h.ld32A(M.MG_PST, d.add(d.i32(256), d.get('rf')))))),
          d.gset('incEg', d.add(d.gget('incEg'), d.sub(h.ld32A(M.EG_PST, d.add(d.i32(256), d.get('rt'))), h.ld32A(M.EG_PST, d.add(d.i32(256), d.get('rf'))))))
        ], [
          swapBit64('bOcc', d.get('rtBit'), d.get('rfBit')),
          swapBit64('bNonPawn', d.get('rtBit'), d.get('rfBit')),
          d.gset('incMg', d.sub(d.gget('incMg'), d.sub(h.ld32A(M.MG_PST, d.add(d.i32(256), d.xor(d.get('rt'), d.i32(56)))), h.ld32A(M.MG_PST, d.add(d.i32(256), d.xor(d.get('rf'), d.i32(56))))))),
          d.gset('incEg', d.sub(d.gget('incEg'), d.sub(h.ld32A(M.EG_PST, d.add(d.i32(256), d.xor(d.get('rt'), d.i32(56)))), h.ld32A(M.EG_PST, d.add(d.i32(256), d.xor(d.get('rf'), d.i32(56)))))))
        ])
      ])
    ]),

    d.if_(d.or(d.eq(d.get('from'), d.i32(0)), d.eq(d.get('to'), d.i32(0))), [d.gset('castling', d.and(d.gget('castling'), d.i32(~2)))]),
    d.if_(d.or(d.eq(d.get('from'), d.i32(7)), d.eq(d.get('to'), d.i32(7))), [d.gset('castling', d.and(d.gget('castling'), d.i32(~1)))]),
    d.if_(d.or(d.eq(d.get('from'), d.i32(56)), d.eq(d.get('to'), d.i32(56))), [d.gset('castling', d.and(d.gget('castling'), d.i32(~8)))]),
    d.if_(d.or(d.eq(d.get('from'), d.i32(63)), d.eq(d.get('to'), d.i32(63))), [d.gset('castling', d.and(d.gget('castling'), d.i32(~4)))]),

    d.gset('ep', d.ifVal(d.ne(d.and(d.get('flags'), d.i32(1)), d.i32(0)), T_I32, d.shr(d.add(d.get('from'), d.get('to')), d.i32(1)), d.i32(-1))),
    d.gset('halfmove', d.ifVal(d.or(d.eq(d.get('piece'), d.i32(1)), d.ne(d.get('capPiece'), d.i32(0))), T_I32, d.i32(0), d.add(d.gget('halfmove'), d.i32(1)))),
    d.gset('hash', d.i64_xor(d.get('hKey'), d.i64_xor(h.ld64A(M.Z_CASTLE, d.gget('castling')), h.ld64A(M.Z_EP, d.add(d.gget('ep'), d.i32(1)))))),
    d.gset('side', d.neg(d.get('us'))),

    d.set('myKingSq', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk'))),
    d.if_(d.call('isSquareAttacked', d.get('myKingSq'), d.neg(d.get('us'))), [
      d.call('unmakeMove', d.get('m'), d.get('ply')),
      d.ret(d.i32(0))
    ]),
    d.i32(1)
  ));

  // 8. makeMove(m, ply, wasInCheck) -> i32
  b.addFunc('makeMove', [['m', T_I32], ['ply', T_I32], ['wasInCheck', T_I32]], T_I32, [
    ['from', T_I32], ['to', T_I32], ['piece', T_I32], ['promo', T_I32], ['flags', T_I32], ['us', T_I32],
    ['moving', T_I32], ['pFrom', T_I32], ['pTo', T_I32], ['capPiece', T_I32], ['ct', T_I32], ['ps', T_I32], ['ph', T_I32],
    ['myKingSq', T_I32], ['kIdx', T_I32], ['lt', T_I32],
    ['hKey', T_I64], ['fromBit', T_I64], ['toBit', T_I64], ['oppNp', T_I64], ['allOcc', T_I64]
  ], () => d.seq(
    d.set('from', d.and(d.get('m'), d.i32(63))),
    d.set('to', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
    d.set('piece', d.and(d.shru(d.get('m'), d.i32(12)), d.i32(7))),
    d.set('promo', d.and(d.shru(d.get('m'), d.i32(18)), d.i32(7))),
    d.set('flags', d.and(d.shru(d.get('m'), d.i32(21)), d.i32(15))),
    d.set('us', d.gget('side')),

    h.st32A(M.undoState, d.get('ply'), d.or(d.gget('castling'), d.or(d.shl(d.add(d.gget('ep'), d.i32(1)), d.i32(4)), d.or(d.shl(d.gget('wk'), d.i32(11)), d.shl(d.gget('bk'), d.i32(17)))))),
    h.st32A(M.undoHalf, d.get('ply'), d.gget('halfmove')),
    h.st64A(M.undoHash, d.get('ply'), d.gget('hash')),
    h.st32A(M.undoMg, d.get('ply'), d.gget('incMg')),
    h.st32A(M.undoEg, d.get('ply'), d.gget('incEg')),
    h.st32A(M.undoPhases, d.get('ply'), d.or(d.gget('incPhase'), d.or(d.shl(d.gget('incWPhase'), d.i32(8)), d.shl(d.gget('incBPhase'), d.i32(16))))),
    h.st32A(M.undoWRaw, d.get('ply'), d.gget('incWRawMat')),
    h.st32A(M.undoBRaw, d.get('ply'), d.gget('incBRawMat')),
    h.st64A(M.undoPawnHash, d.get('ply'), d.gget('pawnHash')),

    d.set('moving', d.mul(d.get('us'), d.get('piece'))),
    d.set('hKey', d.i64_xor(d.gget('hash'),
      d.i64_xor(h.ld64A(M.Z_CASTLE, d.gget('castling')),
        d.i64_xor(h.ld64A(M.Z_EP, d.add(d.gget('ep'), d.i32(1))),
          d.i64_xor(d.gget('zSide'), h.ld64A(M.Z_PIECE, zPieceIdx(d.get('moving'), d.get('from')))))))),

    h.setBoard(d.get('from'), d.i32(0)),
    d.set('fromBit', d.bit64(d.get('from'))),
    d.if_(d.eq(d.get('us'), d.i32(1)), [
      d.gset('wOcc', d.i64_and(d.gget('wOcc'), d.not64(d.get('fromBit')))),
      d.if_(d.eq(d.get('piece'), d.i32(1)), [
        d.gset('wPawns', d.i64_and(d.gget('wPawns'), d.not64(d.get('fromBit')))),
        d.gset('pawnHash', d.i64_xor(d.gget('pawnHash'), h.ld64A(M.Z_PIECE, zPieceIdx(d.i32(1), d.get('from')))))
      ], [
        d.if_(d.lt(d.get('piece'), d.i32(6)), [
          d.gset('wNonPawn', d.i64_and(d.gget('wNonPawn'), d.not64(d.get('fromBit'))))
        ])
      ]),
      d.gset('incMg', d.sub(d.gget('incMg'), h.ld32A(M.MG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('from'))))),
      d.gset('incEg', d.sub(d.gget('incEg'), h.ld32A(M.EG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('from')))))
    ], [
      d.gset('bOcc', d.i64_and(d.gget('bOcc'), d.not64(d.get('fromBit')))),
      d.if_(d.eq(d.get('piece'), d.i32(1)), [
        d.gset('bPawns', d.i64_and(d.gget('bPawns'), d.not64(d.get('fromBit')))),
        d.gset('pawnHash', d.i64_xor(d.gget('pawnHash'), h.ld64A(M.Z_PIECE, zPieceIdx(d.i32(-1), d.get('from')))))
      ], [
        d.if_(d.lt(d.get('piece'), d.i32(6)), [
          d.gset('bNonPawn', d.i64_and(d.gget('bNonPawn'), d.not64(d.get('fromBit'))))
        ])
      ]),
      d.set('pFrom', d.xor(d.get('from'), d.i32(56))),
      d.gset('incMg', d.add(d.gget('incMg'), h.ld32A(M.MG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('pFrom'))))),
      d.gset('incEg', d.add(d.gget('incEg'), h.ld32A(M.EG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('pFrom')))))
    ]),

    d.if_(d.or(d.ne(d.get('promo'), d.i32(0)), d.ne(d.and(d.get('flags'), d.i32(14)), d.i32(0))), [
      d.ret(d.call('makeSpecialMove', d.get('m'), d.get('ply'), d.get('from'), d.get('to'),
        d.get('piece'), d.get('promo'), d.get('flags'), d.get('us'), d.get('hKey')))
    ]),

    d.set('capPiece', h.getBoard(d.get('to'))),
    h.st8A(M.undoCap, d.get('ply'), d.get('capPiece')),
    d.set('toBit', d.bit64(d.get('to'))),

    d.if_(d.ne(d.get('capPiece'), d.i32(0)), [
      d.set('hKey', d.i64_xor(d.get('hKey'), h.ld64A(M.Z_PIECE, zPieceIdx(d.get('capPiece'), d.get('to'))))),
      d.if_(d.eq(d.get('us'), d.i32(1)), [
        d.set('ct', d.neg(d.get('capPiece'))),
        d.gset('bOcc', d.i64_and(d.gget('bOcc'), d.not64(d.get('toBit')))),
        h.incPCnt(d.add(d.i32(7), d.get('ct')), d.i32(-1)),
        d.set('ps', d.xor(d.get('to'), d.i32(56))),
        d.gset('incMg', d.add(d.gget('incMg'), d.add(h.ld32A(M.MG_VAL, d.get('ct')), h.ld32A(M.MG_PST, d.add(d.shl(d.get('ct'), d.i32(6)), d.get('ps')))))),
        d.gset('incEg', d.add(d.gget('incEg'), d.add(h.ld32A(M.EG_VAL, d.get('ct')), h.ld32A(M.EG_PST, d.add(d.shl(d.get('ct'), d.i32(6)), d.get('ps')))))),
        d.set('ph', h.ld32A(M.PHASE_INC, d.get('ct'))),
        d.gset('incPhase', d.sub(d.gget('incPhase'), d.get('ph'))),
        d.if_(d.eq(d.get('ct'), d.i32(1)), [
          d.gset('bPawns', d.i64_and(d.gget('bPawns'), d.not64(d.get('toBit')))),
          d.gset('incBRawMat', d.sub(d.gget('incBRawMat'), d.i32(100))),
          d.gset('pawnHash', d.i64_xor(d.gget('pawnHash'), h.ld64A(M.Z_PIECE, zPieceIdx(d.i32(-1), d.get('to')))))
        ], [
          d.if_(d.lt(d.get('ct'), d.i32(6)), [
            d.gset('bNonPawn', d.i64_and(d.gget('bNonPawn'), d.not64(d.get('toBit')))),
            d.gset('incBPhase', d.sub(d.gget('incBPhase'), d.get('ph'))),
            d.gset('incBRawMat', d.sub(d.gget('incBRawMat'), h.ld32A(M.MG_VAL, d.get('ct'))))
          ])
        ])
      ], [
        d.set('ct', d.get('capPiece')),
        d.gset('wOcc', d.i64_and(d.gget('wOcc'), d.not64(d.get('toBit')))),
        h.incPCnt(d.get('ct'), d.i32(-1)),
        d.gset('incMg', d.sub(d.gget('incMg'), d.add(h.ld32A(M.MG_VAL, d.get('ct')), h.ld32A(M.MG_PST, d.add(d.shl(d.get('ct'), d.i32(6)), d.get('to')))))),
        d.gset('incEg', d.sub(d.gget('incEg'), d.add(h.ld32A(M.EG_VAL, d.get('ct')), h.ld32A(M.EG_PST, d.add(d.shl(d.get('ct'), d.i32(6)), d.get('to')))))),
        d.set('ph', h.ld32A(M.PHASE_INC, d.get('ct'))),
        d.gset('incPhase', d.sub(d.gget('incPhase'), d.get('ph'))),
        d.if_(d.eq(d.get('ct'), d.i32(1)), [
          d.gset('wPawns', d.i64_and(d.gget('wPawns'), d.not64(d.get('toBit')))),
          d.gset('incWRawMat', d.sub(d.gget('incWRawMat'), d.i32(100))),
          d.gset('pawnHash', d.i64_xor(d.gget('pawnHash'), h.ld64A(M.Z_PIECE, zPieceIdx(d.i32(1), d.get('to')))))
        ], [
          d.if_(d.lt(d.get('ct'), d.i32(6)), [
            d.gset('wNonPawn', d.i64_and(d.gget('wNonPawn'), d.not64(d.get('toBit')))),
            d.gset('incWPhase', d.sub(d.gget('incWPhase'), d.get('ph'))),
            d.gset('incWRawMat', d.sub(d.gget('incWRawMat'), h.ld32A(M.MG_VAL, d.get('ct'))))
          ])
        ])
      ])
    ]),

    h.setBoard(d.get('to'), d.get('moving')),
    d.set('hKey', d.i64_xor(d.get('hKey'), h.ld64A(M.Z_PIECE, zPieceIdx(d.get('moving'), d.get('to'))))),

    d.if_(d.eq(d.get('us'), d.i32(1)), [
      d.gset('wOcc', d.i64_or(d.gget('wOcc'), d.get('toBit'))),
      d.if_(d.eq(d.get('piece'), d.i32(1)), [
        d.gset('wPawns', d.i64_or(d.gget('wPawns'), d.get('toBit'))),
        d.gset('pawnHash', d.i64_xor(d.gget('pawnHash'), h.ld64A(M.Z_PIECE, zPieceIdx(d.i32(1), d.get('to')))))
      ], [
        d.if_(d.lt(d.get('piece'), d.i32(6)), [
          d.gset('wNonPawn', d.i64_or(d.gget('wNonPawn'), d.get('toBit')))
        ], [
          d.gset('wk', d.get('to')),
          d.gset('castling', d.and(d.gget('castling'), d.i32(~3)))
        ])
      ]),
      d.gset('incMg', d.add(d.gget('incMg'), h.ld32A(M.MG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('to'))))),
      d.gset('incEg', d.add(d.gget('incEg'), h.ld32A(M.EG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('to')))))
    ], [
      d.gset('bOcc', d.i64_or(d.gget('bOcc'), d.get('toBit'))),
      d.if_(d.eq(d.get('piece'), d.i32(1)), [
        d.gset('bPawns', d.i64_or(d.gget('bPawns'), d.get('toBit'))),
        d.gset('pawnHash', d.i64_xor(d.gget('pawnHash'), h.ld64A(M.Z_PIECE, zPieceIdx(d.i32(-1), d.get('to')))))
      ], [
        d.if_(d.lt(d.get('piece'), d.i32(6)), [
          d.gset('bNonPawn', d.i64_or(d.gget('bNonPawn'), d.get('toBit')))
        ], [
          d.gset('bk', d.get('to')),
          d.gset('castling', d.and(d.gget('castling'), d.i32(~12)))
        ])
      ]),
      d.set('pTo', d.xor(d.get('to'), d.i32(56))),
      d.gset('incMg', d.sub(d.gget('incMg'), h.ld32A(M.MG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('pTo'))))),
      d.gset('incEg', d.sub(d.gget('incEg'), h.ld32A(M.EG_PST, d.add(d.shl(d.get('piece'), d.i32(6)), d.get('pTo')))))
    ]),

    d.if_(d.or(d.eq(d.get('from'), d.i32(0)), d.eq(d.get('to'), d.i32(0))), [d.gset('castling', d.and(d.gget('castling'), d.i32(~2)))]),
    d.if_(d.or(d.eq(d.get('from'), d.i32(7)), d.eq(d.get('to'), d.i32(7))), [d.gset('castling', d.and(d.gget('castling'), d.i32(~1)))]),
    d.if_(d.or(d.eq(d.get('from'), d.i32(56)), d.eq(d.get('to'), d.i32(56))), [d.gset('castling', d.and(d.gget('castling'), d.i32(~8)))]),
    d.if_(d.or(d.eq(d.get('from'), d.i32(63)), d.eq(d.get('to'), d.i32(63))), [d.gset('castling', d.and(d.gget('castling'), d.i32(~4)))]),

    d.gset('ep', d.ifVal(d.ne(d.and(d.get('flags'), d.i32(1)), d.i32(0)), T_I32, d.shr(d.add(d.get('from'), d.get('to')), d.i32(1)), d.i32(-1))),
    d.gset('halfmove', d.ifVal(d.or(d.eq(d.get('piece'), d.i32(1)), d.ne(d.get('capPiece'), d.i32(0))), T_I32, d.i32(0), d.add(d.gget('halfmove'), d.i32(1)))),
    d.gset('hash', d.i64_xor(d.get('hKey'), d.i64_xor(h.ld64A(M.Z_CASTLE, d.gget('castling')), h.ld64A(M.Z_EP, d.add(d.gget('ep'), d.i32(1)))))),
    d.gset('side', d.neg(d.get('us'))),

    d.set('myKingSq', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk'))),
    d.if_(d.or(d.get('wasInCheck'), d.eq(d.get('piece'), d.i32(6))), [
      d.if_(d.call('isSquareAttacked', d.get('myKingSq'), d.neg(d.get('us'))), [
        d.call('unmakeMove', d.get('m'), d.get('ply')),
        d.ret(d.i32(0))
      ])
    ], [
      d.set('kIdx', d.or(d.shl(d.get('from'), d.i32(6)), d.get('myKingSq'))),
      d.set('lt', h.ld8sA(M.LINE_TYPE, d.get('kIdx'))),
      d.if_(d.ne(d.get('lt'), d.i32(0)), [
        d.set('oppNp', d.ifVal(d.eq(d.get('us'), d.i32(1)), T_I64, d.gget('bNonPawn'), d.gget('wNonPawn'))),
        d.if_(d.eqz(d.i64_eqz(d.i64_and(
          d.ifVal(d.eq(d.get('lt'), d.i32(1)), T_I64, h.ld64A(M.DIAG_MASK, d.get('myKingSq')), h.ld64A(M.ORTH_MASK, d.get('myKingSq'))),
          d.get('oppNp')
        ))), [
          d.set('allOcc', d.i64_or(d.gget('wOcc'), d.gget('bOcc'))),
          d.if_(d.i64_eqz(d.i64_and(d.get('allOcc'), h.ld64A(M.BETWEEN_BB, d.get('kIdx')))), [
            d.if_(d.call('isSquareAttacked', d.get('myKingSq'), d.neg(d.get('us'))), [
              d.call('unmakeMove', d.get('m'), d.get('ply')),
              d.ret(d.i32(0))
            ])
          ])
        ])
      ])
    ]),
    d.i32(1)
  ), true);

  // 9. makeNullMove(ply) / unmakeNullMove(ply)
  b.addFunc('makeNullMove', [['ply', T_I32]], T_VOID, [], () => d.seq(
    d.if_(d.gget('exactRepetition'), [
      h.st32A(M.undoNullPly, d.get('ply'), d.gget('nullPly')),
      d.gset('nullPly', d.get('ply'))
    ]),
    h.st32A(M.undoState, d.get('ply'), d.gget('ep')),
    h.st32A(M.undoHalf, d.get('ply'), d.gget('halfmove')),
    h.st64A(M.undoHash, d.get('ply'), d.gget('hash')),
    d.gset('hash', d.i64_xor(d.gget('hash'),
      d.i64_xor(h.ld64A(M.Z_EP, d.add(d.gget('ep'), d.i32(1))),
        d.i64_xor(d.gget('zSide'), h.ld64A(M.Z_EP, d.i32(0)))))),
    d.gset('ep', d.i32(-1)),
    d.gset('halfmove', d.add(d.gget('halfmove'), d.i32(1))),
    d.gset('side', d.neg(d.gget('side')))
  ));

  b.addFunc('unmakeNullMove', [['ply', T_I32]], T_VOID, [], () => d.seq(
    d.if_(d.gget('exactRepetition'), [
      d.gset('nullPly', h.ld32A(M.undoNullPly, d.get('ply')))
    ]),
    d.gset('side', d.neg(d.gget('side'))),
    d.gset('ep', h.ld32A(M.undoState, d.get('ply'))),
    d.gset('halfmove', h.ld32A(M.undoHalf, d.get('ply'))),
    d.gset('hash', h.ld64A(M.undoHash, d.get('ply')))
  ));

  // 10. seeCapture(m) -> i32 (pure bitboard aliveMask - never mutates board[])
  b.addFunc('seeCapture', [['m', T_I32]], T_I32, [
    ['from', T_I32], ['to', T_I32], ['piece', T_I32], ['cap', T_I32], ['promo', T_I32],
    ['value', T_I32], ['attackerVal', T_I32], ['depth', T_I32], ['curSide', T_I32], ['curVal', T_I32],
    ['tf', T_I32], ['tr', T_I32], ['bestSq', T_I32], ['bestType', T_I32], ['pRank', T_I32], ['rBase', T_I32],
    ['sq', T_I32], ['kn', T_I32], ['bs', T_I32], ['rs', T_I32], ['qs', T_I32], ['dir', T_I32], ['p', T_I32], ['oppK', T_I32],
    ['alive', T_I64], ['occ', T_I64], ['np', T_I64], ['nMask', T_I64], ['ray', T_I64], ['blk', T_I64]
  ], () => d.seq(
    d.set('from', d.and(d.get('m'), d.i32(63))),
    d.set('to', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
    d.set('piece', d.and(d.shru(d.get('m'), d.i32(12)), d.i32(7))),
    d.set('cap', d.and(d.shru(d.get('m'), d.i32(15)), d.i32(7))),
    d.set('promo', d.and(d.shru(d.get('m'), d.i32(18)), d.i32(7))),
    d.if_(d.and(d.eqz(d.get('cap')), d.eqz(d.get('promo'))), [d.ret(d.i32(0))]),

    d.set('value', d.ifVal(d.ne(d.get('cap'), d.i32(0)), T_I32, h.ld32A(M.SEE_VAL, d.get('cap')), d.i32(0))),
    d.if_(d.ne(d.get('promo'), d.i32(0)), [
      d.set('value', d.add(d.get('value'), d.sub(h.ld32A(M.SEE_VAL, d.get('promo')), h.ld32A(M.SEE_VAL, d.i32(1)))))
    ]),
    d.set('attackerVal', h.ld32A(M.SEE_VAL, d.ifVal(d.ne(d.get('promo'), d.i32(0)), T_I32, d.get('promo'), d.get('piece')))),
    d.if_(d.ge(d.get('value'), d.get('attackerVal')), [d.ret(d.get('value'))]),

    h.st32A(M.seeGain, d.i32(0), d.get('value')),
    d.set('depth', d.i32(0)),
    d.set('curSide', d.neg(d.gget('side'))),
    d.set('curVal', d.get('attackerVal')),
    d.set('alive', d.not64(d.bit64(d.get('from')))),
    d.set('tf', d.and(d.get('to'), d.i32(7))),
    d.set('tr', d.shr(d.get('to'), d.i32(3))),

    d.blockL('seeDone', [
      d.loopL('seeLp', [
        d.brIfL('seeDone', d.ge(d.get('depth'), d.i32(30))),
        d.set('bestSq', d.i32(-1)),
        d.set('bestType', d.i32(7)),

        // 1. Pawn via bitboard lookup
        d.set('nMask', d.i64_and(
          d.ifVal(d.eq(d.get('curSide'), d.i32(1)), T_I64,
            d.i64_and(h.ld64A(M.W_PAWN_ATK_TO, d.get('to')), d.gget('wPawns')),
            d.i64_and(h.ld64A(M.B_PAWN_ATK_TO, d.get('to')), d.gget('bPawns'))),
          d.get('alive')
        )),
        d.if_(d.eqz(d.i64_eqz(d.get('nMask'))), [
          d.set('bestSq', d.ctz64(d.get('nMask'))),
          d.set('bestType', d.i32(1))
        ]),

        d.set('np', d.i64_and(d.ifVal(d.eq(d.get('curSide'), d.i32(1)), T_I64, d.gget('wNonPawn'), d.gget('bNonPawn')), d.get('alive'))),

        // 2. Knight
        d.if_(d.gt(d.get('bestType'), d.i32(2)), [
          d.set('kn', d.shl(d.get('curSide'), d.i32(1))),
          d.set('nMask', d.i64_and(h.ld64A(M.KNIGHT_ATK, d.get('to')), d.get('np'))),
          d.blockL('knDone', [
            d.loopL('knLp', [
              d.brIfL('knDone', d.i64_eqz(d.get('nMask'))),
              h.popLsb('nMask', 'sq'),
              d.if_(d.eq(h.getBoard(d.get('sq')), d.get('kn')), [
                d.set('bestSq', d.get('sq')),
                d.set('bestType', d.i32(2)),
                d.brL('knDone')
              ]),
              d.brL('knLp')
            ])
          ])
        ]),

        // 3-5. Diagonal & Orthogonal sliders + King
        d.if_(d.gt(d.get('bestType'), d.i32(3)), [
          d.set('occ', d.i64_and(d.i64_or(d.gget('wOcc'), d.gget('bOcc')), d.get('alive'))),
          d.set('bs', d.mul(d.get('curSide'), d.i32(3))),
          d.set('qs', d.mul(d.get('curSide'), d.i32(5))),
          d.if_(d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.DIAG_MASK, d.get('to')), d.get('np')))), [
            d.for_('dir', d.i32(0), d.lt(d.get('dir'), d.i32(4)), d.add(d.get('dir'), d.i32(1)),
              d.set('ray', h.ld64A(M.RAY_BB, d.or(d.shl(d.get('dir'), d.i32(6)), d.get('to')))),
              d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('ray'), d.get('np')))), [
                d.set('blk', d.i64_and(d.get('occ'), d.get('ray'))),
                d.if_(d.eqz(d.i64_eqz(d.get('blk'))), [
                  d.set('sq', firstBlockerSq(d.get('dir'), d.get('blk'))),
                  d.set('p', h.getBoard(d.get('sq'))),
                  d.if_(d.and(d.eq(d.get('p'), d.get('bs')), d.lt(d.i32(3), d.get('bestType'))), [
                    d.set('bestSq', d.get('sq')), d.set('bestType', d.i32(3))
                  ], [
                    d.if_(d.and(d.eq(d.get('p'), d.get('qs')), d.lt(d.i32(5), d.get('bestType'))), [
                      d.set('bestSq', d.get('sq')), d.set('bestType', d.i32(5))
                    ])
                  ])
                ])
              ])
            )
          ]),
          d.if_(d.and(d.gt(d.get('bestType'), d.i32(4)), d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.ORTH_MASK, d.get('to')), d.get('np'))))), [
            d.set('rs', d.shl(d.get('curSide'), d.i32(2))),
            d.for_('dir', d.i32(4), d.lt(d.get('dir'), d.i32(8)), d.add(d.get('dir'), d.i32(1)),
              d.set('ray', h.ld64A(M.RAY_BB, d.or(d.shl(d.get('dir'), d.i32(6)), d.get('to')))),
              d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('ray'), d.get('np')))), [
                d.set('blk', d.i64_and(d.get('occ'), d.get('ray'))),
                d.if_(d.eqz(d.i64_eqz(d.get('blk'))), [
                  d.set('sq', firstBlockerSq(d.get('dir'), d.get('blk'))),
                  d.set('p', h.getBoard(d.get('sq'))),
                  d.if_(d.and(d.eq(d.get('p'), d.get('rs')), d.lt(d.i32(4), d.get('bestType'))), [
                    d.set('bestSq', d.get('sq')), d.set('bestType', d.i32(4))
                  ], [
                    d.if_(d.and(d.eq(d.get('p'), d.get('qs')), d.lt(d.i32(5), d.get('bestType'))), [
                      d.set('bestSq', d.get('sq')), d.set('bestType', d.i32(5))
                    ])
                  ])
                ])
              ])
            )
          ]),
          d.if_(d.eq(d.get('bestType'), d.i32(7)), [
            d.set('oppK', d.ifVal(d.eq(d.get('curSide'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk'))),
            d.if_(d.and(
              d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.KING_ATK, d.get('to')), d.bit64(d.get('oppK'))))),
              d.eqz(d.i64_eqz(d.i64_and(d.get('alive'), d.bit64(d.get('oppK')))))
            ), [
              d.set('bestSq', d.get('oppK')),
              d.set('bestType', d.i32(6))
            ])
          ])
        ]),

        d.brIfL('seeDone', d.lt(d.get('bestSq'), d.i32(0))),
        d.set('depth', d.add(d.get('depth'), d.i32(1))),
        h.st32A(M.seeGain, d.get('depth'), d.sub(d.get('curVal'), h.ld32A(M.seeGain, d.sub(d.get('depth'), d.i32(1))))),
        d.brIfL('seeDone', d.lt(d.max32(d.neg(h.ld32A(M.seeGain, d.sub(d.get('depth'), d.i32(1)))), h.ld32A(M.seeGain, d.get('depth'))), d.i32(0))),
        d.set('curVal', h.ld32A(M.SEE_VAL, d.get('bestType'))),
        d.set('alive', d.i64_and(d.get('alive'), d.not64(d.bit64(d.get('bestSq'))))),
        d.set('curSide', d.neg(d.get('curSide'))),
        d.brL('seeLp')
      ])
    ]),

    d.while_(d.gt(d.get('depth'), d.i32(0)),
      h.st32A(M.seeGain, d.sub(d.get('depth'), d.i32(1)),
        d.neg(d.max32(d.neg(h.ld32A(M.seeGain, d.sub(d.get('depth'), d.i32(1)))), h.ld32A(M.seeGain, d.get('depth'))))),
      d.set('depth', d.sub(d.get('depth'), d.i32(1)))
    ),
    h.ld32A(M.seeGain, d.i32(0))
  ));
}

module.exports = { addMovegenFuncs, firstBlockerSq, swapBit64, zPieceIdx, NOT_A_64, NOT_H_64 };
