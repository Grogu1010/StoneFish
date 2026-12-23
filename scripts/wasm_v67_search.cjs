'use strict';

const d = require('./wasm_dsl.cjs');
const { T_I32, T_I64, T_VOID } = d;
const { M, h } = require('./wasm_v67_layout.cjs');
const { zPieceIdx, capHistIdxExpr } = require('./wasm_v67_movegen.cjs');
const {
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
} = require('./wasm_v67_search_helpers.cjs');

function addSearchFuncs(b, vectorPicker = true, forge = false, compass = false, pulse = false, forcing = false) {
  addSearchHelperFuncs(b, vectorPicker, forge, compass);
  // Compare TT depths in the same units used at storage. A singular
  // exclusion search at the same ply already received its depth budget.
  const checkDepth = () => [
    d.set('inCheck', checkAtPly()),
    d.if_(d.and(forcing ? d.and(d.ne(d.get('inCheck'), d.i32(0)), d.eqz(d.get('excludedMove'))) : d.ne(d.get('inCheck'), d.i32(0)), d.lt(d.get('ply'), d.i32(16))),
      [d.set('depth', d.add(d.get('depth'), d.i32(1)))])
  ];

  // 15. alphaBeta(depth, alpha, beta, ply, allowNull, prevMove, cutNode, excludedMove) -> i32
  b.addFunc('alphaBeta', [
    ['depth', T_I32], ['alpha', T_I32], ['beta', T_I32], ['ply', T_I32],
    ['allowNull', T_I32], ['prevMove', T_I32], ['cutNode', T_I32], ['excludedMove', T_I32]
  ], T_I32, [
    ['isPV', T_I32], ['isTtPv', T_I32], ['ttPvBit', T_I32], ['origAlpha', T_I32],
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
    ['triedTT', T_I32], ['sIdxCur', T_I32], ['contBase', T_I32], ['cont2Base', T_I32], ['prev2Move', T_I32],
    ['ext', T_I32], ['destRank', T_I32], ['isPromo', T_I32], ['base', T_I32], ['mPtr', T_I32],
    ['futMargin', T_I32], ['canFutility', T_I32], ['lmpLimit', T_I32], ['histPruneThresh', T_I32], ['cutoff', T_I32],
    ['capCount', T_I32], ['badCapCount', T_I32], ['i', T_I32], ['m', T_I32], ['sc', T_I32],
    ['k1', T_I32], ['k2', T_I32], ['cm', T_I32], ['triedK1', T_I32], ['triedK2', T_I32], ['triedCM', T_I32],
    ['qLen', T_I32], ['qPhase', T_I32], ['qIdx', T_I32], ['qPack', T_I32], ['qPosEnd', T_I32], ['qAnyNeg', T_I32],
    ['fastCheckOnly', T_I32], ['flags', T_I32],
    ['toSq', T_I32], ['hCur', T_I32], ['preCheck', T_I32], ['preRed', T_I32], ['gc', T_I32],
    ['lmrDepthPre', T_I32], ['givesCheck', T_I32], ['reduction', T_I32],
    ['lmrSearchedDepth', T_I32], ['reDepth', T_I32], ['doDeeper', T_I32], ['doShallower', T_I32],
    ['cIdx', T_I32], ['cIdx2', T_I32], ['cIdx3', T_I32], ['cOld', T_I32], ['cTarget', T_I32], ['cWeight', T_I32],
    ['bestPromo', T_I32], ['bestCap', T_I32]
  ], () => d.seq(
    // Extend real recaptures on the principal variation before handing
    // depth zero to quiescence. Checks already have a separate extension.
    // A capture consumes material and the ply bound limits repeated trades.
    ...(forcing ? [
      d.if_(d.and(
        d.and(d.ge(d.get('depth'), d.i32(0)), d.le(d.get('depth'), d.i32(7))),
        d.and(d.and(d.ge(d.get('ply'), d.i32(2)), d.lt(d.get('ply'), d.i32(18))),
          d.and(d.eqz(d.get('excludedMove')), d.and(
            d.gt(d.sub(d.get('beta'), d.get('alpha')), d.i32(1)),
            d.ne(d.and(d.get('prevMove'), d.i32(7 << 15)), d.i32(0)))))), [
        d.set('prev2Move', h.ld32A(M.moveStack, d.sub(d.get('ply'), d.i32(2)))),
        d.if_(andThen(d.and(
          d.ne(d.and(d.get('prev2Move'), d.i32(7 << 15)), d.i32(0)),
          d.eqz(d.and(d.xor(d.get('prevMove'), d.get('prev2Move')), d.i32(63 << 6)))),
          d.eqz(checkAtPly())), [
          d.set('depth', d.add(d.get('depth'), d.i32(1)))
        ])
      ])
    ] : []),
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
    d.set('isTtPv', d.get('isPV')),
    d.set('origAlpha', d.get('alpha')),

    d.set('ttBest', d.i32(0)),
    d.set('ttStaticEval', d.i32(32767)),
    d.set('ttVal', d.i32(0)),
    d.set('ttDepth', d.i32(-128)),
    d.set('ttFlag', d.i32(0)),
    d.set('oppEvidence', d.i32(0)),

    ...(forcing ? checkDepth() : []),
    emitTTProbe(),
    d.if_(d.get('ttHit'), [
      d.set('ttStaticEval', d.ld16s(d.get('ttPtr'), 10)),
      d.if_(d.eqz(d.get('excludedMove')), [
        d.set('ttFlag', d.and(d.get('flag'), d.i32(3))),
        d.set('ttDepth', d.shr(d.shl(d.get('ttWord2'), d.i32(24)), d.i32(24))),
        d.set('ttPvBit', d.ifVal(
          d.and(d.eq(d.shru(d.get('ttWord2'), d.i32(16)), d.gget('searchAge')), d.ge(d.get('ttDepth'), d.sub(d.get('depth'), d.i32(2)))),
          T_I32,
          d.and(d.shru(d.get('flag'), d.i32(2)), d.i32(1)),
          d.i32(0)
        )),
        d.set('isTtPv', d.or(d.get('isPV'), d.get('ttPvBit'))),
        d.set('ttBest', d.ld32(d.get('ttPtr'), 4)),
        d.set('ttVal', d.ld16s(d.get('ttPtr'), 8)),
        d.if_(d.gt(d.get('ttVal'), d.i32(MATE_BOUND)), [d.set('ttVal', d.sub(d.get('ttVal'), d.get('ply')))],
          [d.if_(d.lt(d.get('ttVal'), d.i32(-MATE_BOUND)), [d.set('ttVal', d.add(d.get('ttVal'), d.get('ply')))])]),
        d.if_(andThen(d.and(d.eq(d.get('ttFlag'), d.i32(3)), d.eq(d.shru(d.get('ttWord2'), d.i32(16)), d.gget('searchAge'))),
          d.and(d.ge(d.get('ttDepth'), d.sub(d.get('depth'), d.i32(1))),
            d.and(d.lt(d.abs32(d.get('ttVal')), d.i32(MATE_BOUND)), d.lt(d.get('ttVal'), d.get('beta'))))), [
          d.set('oppEvidence', d.i32(1))
        ]),
        // Exact PV TT reuse when deep result exists in current search
        d.if_(andThen(d.and(d.get('isPV'), d.eq(d.get('ttFlag'), d.i32(1))),
          andThen(d.and(d.ge(d.get('ttDepth'), d.add(d.get('depth'), d.i32(2))),
            d.eq(d.shru(d.get('ttWord2'), d.i32(16)), d.gget('searchAge'))),
            andThen(d.and(d.lt(d.gget('halfmove'), d.i32(80)), d.lt(d.abs32(d.get('ttVal')), d.i32(MATE_BOUND))),
              andThen(d.ne(d.get('ttBest'), d.i32(0)), d.call('isPseudoLegal', d.get('ttBest')))))),
          [d.ret(d.get('ttVal'))]),
        d.if_(d.and(d.eqz(d.get('isPV')), d.ge(d.get('ttDepth'), d.get('depth'))), [
          d.if_(d.eq(d.get('ttFlag'), d.i32(1)), [d.ret(d.get('ttVal'))]),
          d.if_(d.and(d.eq(d.get('ttFlag'), d.i32(2)), d.ge(d.get('ttVal'), d.get('beta'))), [d.ret(d.get('ttVal'))]),
          d.if_(d.and(d.eq(d.get('ttFlag'), d.i32(3)), d.le(d.get('ttVal'), d.get('alpha'))), [d.ret(d.get('ttVal'))])
        ])
      ])
    ]),

    d.set('myKing', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk'))),
    ...(!forcing ? checkDepth() : []),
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
      d.set('corr', corrOffsetExpr()),
      d.set('evalHit', d.i32(0)),
      d.if_(d.ne(d.get('ttStaticEval'), d.i32(32767)), [
        d.set('rawStaticEval', d.get('ttStaticEval')),
        d.gset('ttEvalHits', d.add(d.gget('ttEvalHits'), d.i32(1))),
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
            d.if_(d.and(d.le(d.get('depth'), d.i32(6)),
              d.and(d.eqz(d.get('oppEvidence')), d.ge(d.sub(d.sub(d.get('lazy'), d.mul(d.i32(76), d.get('depth'))), d.get('lazyMargin')), d.get('beta')))), [
              d.ret(d.sub(d.sub(d.get('lazy'), d.mul(d.i32(76), d.get('depth'))), d.get('lazyMargin')))
            ]),
            d.if_(d.and(d.eq(d.get('depth'), d.i32(1)),
              d.and(d.le(d.add(d.add(d.get('lazy'), d.get('lazyMargin')), d.i32(150)), d.get('alpha')), d.lt(d.abs32(d.get('alpha')), d.i32(MATE_BOUND)))), [
              d.ret(d.call('qsearch', d.get('alpha'), d.add(d.get('alpha'), d.i32(1)), d.get('ply'), d.i32(6)))
            ]),
            d.if_(d.and(d.eq(d.get('depth'), d.i32(2)),
              d.and(d.le(d.add(d.add(d.get('lazy'), d.get('lazyMargin')), d.i32(305)), d.get('alpha')), d.lt(d.abs32(d.get('alpha')), d.i32(MATE_BOUND)))), [
              d.set('score', d.call('qsearch', d.get('alpha'), d.add(d.get('alpha'), d.i32(1)), d.get('ply'), d.i32(6))),
              d.if_(d.le(d.get('score'), d.get('alpha')), [d.ret(d.get('score'))])
            ]),
            d.if_(d.and(
              d.and(d.and(d.eqz(d.get('excludedMove')), d.and(d.get('allowNull'), d.eqz(d.get('oppEvidence')))), d.ge(d.get('depth'), d.i32(3))),
              d.and(d.and(d.gt(d.gget('incPhase'), d.i32(6)), d.and(d.gt(d.gget('incWPhase'), d.i32(0)), d.gt(d.gget('incBPhase'), d.i32(0)))),
                d.and(d.ge(d.sub(d.get('lazy'), d.i32(260)), d.get('beta')), d.call('hasNonPawnMaterial', d.gget('side'))))
            ), [
              d.set('R', d.add(
                d.ifVal(d.ge(d.get('depth'), d.i32(10)), T_I32, d.i32(4), d.ifVal(d.ge(d.get('depth'), d.i32(6)), T_I32, d.i32(3), d.i32(2))),
                d.ifVal(d.ge(d.sub(d.sub(d.get('lazy'), d.i32(260)), d.get('beta')), d.i32(205)), T_I32, d.i32(1), d.i32(0)))),
              h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),
              // A failed lazy null probe already searched the pass at this node.
              ...(forge ? [d.set('allowNull',d.i32(0))] : []),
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
            d.if_(d.and(d.le(d.get('depth'), d.i32(4)),
              d.and(d.lt(d.abs32(d.get('alpha')), d.i32(MATE_BOUND)),
                d.le(d.add(d.add(d.get('lazy'), d.get('lazyMargin')), d.add(d.i32(105), d.mul(d.i32(85), d.get('depth')))), d.get('alpha')))), [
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

      // Train quiet ordering on changes in static evaluation, even when
      // a move never causes a cutoff. Both scores are side-to-move relative.
      ...(forge ? [
        d.if_(d.and(d.and(d.eqz(d.get('lazyFutility')),d.gt(d.get('ply'),d.i32(1))),
          d.and(d.ne(d.get('prevMove'),d.i32(0)),d.eqz(d.and(d.get('prevMove'),d.i32(0x1f8000))))),[
          d.call('learnQuietSwing',d.get('prevMove'),h.ld32A(M.staticEvalStack,d.sub(d.get('ply'),d.i32(1))),d.get('staticEval'))
        ])
      ] : []),
      // RFP
      d.if_(d.and(d.eqz(d.get('lazyFutility')), d.and(d.le(d.get('depth'), d.i32(6)), d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND)))), [
        d.set('rfpBase', d.ifVal(d.and(d.le(d.gget('incPhase'), d.i32(6)), d.and(d.eqz(d.get('improving')), d.eq(d.get('depth'), d.i32(1)))),
          T_I32, d.i32(52), d.ifVal(d.get('improving'), T_I32, d.i32(66), d.i32(78)))),
        d.set('margin', d.sub(d.mul(d.get('rfpBase'), d.get('depth')), d.ifVal(d.get('improving'), T_I32, d.i32(12), d.i32(0)))),
        d.if_(d.and(d.eqz(d.get('oppEvidence')), d.ge(d.sub(d.get('staticEval'), d.get('margin')), d.get('beta'))), [d.ret(d.sub(d.get('staticEval'), d.get('margin')))])
      ]),

      // Razoring
      d.if_(d.eqz(d.get('lazyFutility')), [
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
          d.set('R', d.add(
            d.ifVal(d.ge(d.get('depth'), d.i32(10)), T_I32, d.i32(4), d.ifVal(d.ge(d.get('depth'), d.i32(6)), T_I32, d.i32(3), d.i32(2))),
            d.ifVal(d.ge(d.sub(d.get('staticEval'), d.get('beta')), d.i32(205)), T_I32, d.i32(1), d.i32(0)))),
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
    d.set('prev2Move', d.ifVal(d.ge(d.get('ply'), d.i32(2)), T_I32, h.ld32A(M.moveStack, d.sub(d.get('ply'), d.i32(2))), d.i32(0))),
    d.set('cont2Base', contBaseExpr(d.get('prev2Move'))),
    d.set('quietBase', d.shl(d.get('ply'), d.i32(7))),

    h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),

    // Stage 1: TT move + Singular Extensions & Multi-Cut
    d.if_(andThen(d.and(d.eqz(d.get('excludedMove')), d.ne(d.get('ttBest'), d.i32(0))), d.call('isPseudoLegal', d.get('ttBest'))), [
      d.set('ext', d.i32(0)),
      d.if_(d.and(
        d.and(d.gt(d.get('ply'), d.i32(0)), d.ge(d.get('depth'), d.i32(9))),
        d.and(d.or(d.eq(d.get('ttFlag'), d.i32(1)), d.eq(d.get('ttFlag'), d.i32(2))),
          d.and(d.ge(d.get('ttDepth'), d.sub(d.get('depth'), d.i32(3))), d.lt(d.abs32(d.get('ttVal')), d.i32(MATE_BOUND))))
      ), [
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
        h.st32A(M.moveStack, d.get('ply'), d.get('ttBest')),
        d.set('triedTT', d.get('ttBest')),
        d.set('legalMoves', d.i32(1)),
        d.set('isPromo', d.ne(d.and(d.shru(d.get('ttBest'), d.i32(18)), d.i32(7)), d.i32(0))),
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
                d.get('prevMove'), d.get('sIdxCur'), d.get('contBase'), d.get('cont2Base'), d.get('quietBase'), d.i32(0))
            ], [
              d.call('updateCapCutoffStats', d.get('ttBest'), d.get('depth'), d.get('quietBase'), d.i32(0))
            ]),
            d.call('storeTT', d.get('ttBucket'), d.get('depth'), d.get('bestScore'), d.get('bestMove'), d.get('ply'),
              d.or(d.i32(2), d.shl(d.get('isTtPv'), d.i32(2))),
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
    ...filterEvasionList('capCount', 'inCheck', d.get('ply')),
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
                d.or(d.ne(d.get('inCheck'), d.i32(0)), forge ? d.or(d.ne(d.get('isPV'), d.i32(0)),
                  d.call('quietGivesCheckBeforeMake',d.get('m'))) : d.ne(d.get('isPV'), d.i32(0))),
                d.or(d.or(d.gt(d.get('depth'), d.i32(4)), d.ne(d.get('isPromo'), d.i32(0))),
                  d.or(d.eqz(d.get('legalMoves')),
                    d.ge(d.get('sc'), d.sub(d.i32(-50000), d.mul(d.ifVal(d.le(d.get('depth'), d.i32(2)), T_I32, d.i32(40), d.i32(95)), d.get('depth'))))))
              ), [
                h.st32A(M.moveBuf, d.add(d.add(d.get('base'), d.i32(220)), d.get('badCapCount')), d.get('m')),
                h.st32A(M.scoreBuf, d.add(d.add(d.get('base'), d.i32(220)), d.get('badCapCount')), d.get('sc')),
                d.set('badCapCount', d.add(d.get('badCapCount'), d.i32(1)))
              ])
            ], [
              d.if_(d.call('makeMove', d.get('m'), d.get('ply'), d.get('inCheck')), [
                h.st32A(M.moveStack, d.get('ply'), d.get('m')),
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
                d.if_(d.and(d.ge(d.get('depth'), d.i32(2)), d.lt(d.get('capTriedCount'), d.i32(64))), [
                  h.st32A(M.quietTriedBuf, d.add(d.get('quietBase'), d.get('capTriedCount')), d.get('m')),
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
        d.shr(d.add(d.i32(3), d.mul(d.get('depth'), d.get('depth'))), d.eqz(d.get('improving'))),
        d.i32(999)
      )),
      d.set('histPruneThresh', d.ifVal(
        d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))), d.le(d.get('depth'), d.i32(3))),
        T_I32,
        d.mul(d.i32(-2600), d.get('depth')),
        d.i32(-999999)
      )),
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
        ...filterEvasionList('qLen', 'inCheck', d.get('ply')),
        d.set('fastCheckOnly', d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))),
          d.and(d.ge(d.get('legalMoves'), d.i32(1)), d.or(d.get('canFutility'), d.ge(d.get('legalMoves'), d.get('lmpLimit')))))),
        d.if_(d.and(d.eqz(d.get('fastCheckOnly')), d.gt(d.get('qLen'), d.i32(0))), [
          d.set('qPack', d.call('scoreQuietMoves', d.get('ply'), d.get('qLen'), d.get('contBase'), d.get('cont2Base'), ...(compass ? [d.get('depth')] : []))),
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
            ...filterEvasionList('qLen', 'inCheck', d.get('ply')),
            d.brIfL('qDone', d.eqz(d.get('qLen'))),
            d.set('fastCheckOnly', d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))),
              d.and(d.ge(d.get('legalMoves'), d.i32(1)), d.or(d.get('canFutility'), d.ge(d.get('legalMoves'), d.get('lmpLimit')))))),
            d.if_(d.eqz(d.get('fastCheckOnly')), [
              d.set('qPack', d.call('scoreQuietMoves', d.get('ply'), d.get('qLen'), d.get('contBase'), d.get('cont2Base'), ...(compass ? [d.get('depth')] : []))),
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
            d.brIfL('qNext', andThen(d.and(d.ne(d.get('fastCheckOnly'), d.i32(0)), d.eqz(d.and(d.get('flags'), d.i32(14)))),
              d.eqz(d.call('quietGivesCheckBeforeMake', d.get('m'))))),

            d.set('toSq', d.and(d.shru(d.get('m'), d.i32(6)), d.i32(63))),
            d.set('hCur', d.ifVal(
              d.or(d.eqz(d.get('qPhase')), d.ne(d.get('fastCheckOnly'), d.i32(0))),
              T_I32,
              d.add(
                h.ld32A(M.historyTable, d.add(d.get('sIdxCur'), d.or(d.shl(d.and(d.get('m'), d.i32(63)), d.i32(6)), d.get('toSq')))),
                d.add(
                  d.ifVal(d.ge(d.get('contBase'), d.i32(0)), T_I32, h.ld16sA(M.contHist, contIdxExpr('contBase', d.get('m'), d.get('toSq'))), d.i32(0)),
                  d.ifVal(d.ge(d.get('cont2Base'), d.i32(0)), T_I32, h.ld16sA(M.cont2Hist, contIdxExpr('cont2Base', d.get('m'), d.get('toSq'))), d.i32(0))
                )
              ),
              d.sub(d.get('sc'),
                d.ifVal(d.ne(d.and(d.get('flags'), d.i32(12)), d.i32(0)), T_I32, d.i32(6000), d.i32(0)))
            )),

            d.brIfL('qNext', andThen(d.and(d.and(d.eq(d.get('qPhase'), d.i32(1)), d.ge(d.get('legalMoves'), d.i32(1))),
              d.and(d.gt(d.get('histPruneThresh'), d.i32(-900000)), d.lt(d.get('hCur'), d.get('histPruneThresh')))),
              andThen(d.eqz(d.and(d.get('flags'), d.i32(14))), d.eqz(d.call('quietGivesCheckBeforeMake', d.get('m')))))),

            d.set('preCheck', d.ifVal(d.and(d.ne(d.get('fastCheckOnly'), d.i32(0)), d.eqz(d.and(d.get('flags'), d.i32(14)))), T_I32, d.i32(1), d.i32(-1))),
            d.set('preRed', d.i32(0)),
            d.if_(d.and(d.ge(d.get('legalMoves'), d.i32(1)), d.and(d.eqz(d.get('inCheck')), d.eqz(d.and(d.get('flags'), d.i32(14))))), [
              d.if_(d.and(d.ne(d.get('preCheck'), d.i32(1)), d.or(d.get('canFutility'), d.ge(d.get('legalMoves'), d.get('lmpLimit')))), [
                d.set('gc', d.call('quietGivesCheckBeforeMake', d.get('m'))),
                d.set('preCheck', d.ifVal(d.get('gc'), T_I32, d.i32(1), d.i32(0))),
                d.brIfL('qNext', d.eqz(d.get('gc')))
              ]),
              d.if_(d.and(d.and(d.ge(d.get('depth'), d.i32(2)), d.ge(d.get('legalMoves'), d.i32(2))), d.ne(d.get('preCheck'), d.i32(1))), [
                d.if_(d.or(d.gt(d.get('depth'), d.i32(2)), d.or(d.ge(d.get('legalMoves'), d.i32(3)),
                  d.and(d.eqz(d.get('isPV')), d.or(d.eqz(d.get('improving')), d.lt(d.get('hCur'), d.i32(2048)))))), [
                  d.set('preRed', d.ifVal(d.eq(d.get('depth'), d.i32(2)), T_I32, d.i32(1),
                    h.ld8uA(M.LMR_TABLE, d.or(d.shl(d.min32(d.get('depth'), d.i32(31)), d.i32(6)), d.min32(d.add(d.get('legalMoves'), d.i32(1)), d.i32(63)))))),
                  d.if_(d.and(d.eqz(d.get('isPV')), d.ge(d.get('legalMoves'), d.i32(3))), [d.set('preRed', d.add(d.get('preRed'), d.i32(1)))]),
                  d.if_(d.and(d.eqz(d.get('improving')), d.ge(d.get('legalMoves'), d.i32(4))), [d.set('preRed', d.add(d.get('preRed'), d.i32(1)))]),
                  d.if_(d.and(d.eqz(d.get('isPV')), d.ne(d.get('cutNode'), d.i32(0))), [d.set('preRed', d.add(d.get('preRed'), d.i32(1)))]),
                  d.if_(d.ne(d.get('isTtPv'), d.i32(0)), [d.set('preRed', d.max32(d.i32(0), d.sub(d.get('preRed'), d.i32(1))))]),
                  d.if_(d.or(d.eq(d.get('m'), d.get('k1')), d.eq(d.get('m'), d.get('k2'))), [d.set('preRed', d.max32(d.i32(0), d.sub(d.get('preRed'), d.i32(1))))]),
                  d.if_(d.gt(d.get('hCur'), d.i32(5000)), [d.set('preRed', d.max32(d.i32(0), d.sub(d.get('preRed'), d.i32(1))))],
                    [d.if_(d.lt(d.get('hCur'), d.i32(-5000)), [d.set('preRed', d.add(d.get('preRed'), d.i32(1)))])]),
                  // Preserve a quiet reply at depth 5+ even when several
                  // independent late-move penalties stack on the same move.
                  d.if_(d.ge(d.get('depth'), d.i32(5)), [
                    d.set('preRed', d.min32(d.get('preRed'), d.shr(d.add(d.get('depth'), d.i32(1)), d.i32(1))))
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
            h.st32A(M.moveStack, d.get('ply'), d.get('m')),
            d.set('legalMoves', d.add(d.get('legalMoves'), d.i32(1))),

            d.set('givesCheck', d.ifVal(
              d.ge(d.get('preCheck'), d.i32(0)),
              T_I32,
              d.eq(d.get('preCheck'), d.i32(1)),
              d.ifVal(d.or(d.get('canFutility'), d.or(d.ge(d.get('legalMoves'), d.i32(2)), d.gt(d.get('legalMoves'), d.get('lmpLimit')))),
                T_I32, checkChild(d.add(d.get('ply'), d.i32(1))), d.i32(0))
            )),

            d.if_(d.and(d.or(d.get('canFutility'), d.gt(d.get('legalMoves'), d.get('lmpLimit'))),
              d.and(d.gt(d.get('legalMoves'), d.i32(1)), d.eqz(d.get('givesCheck')))), [
              d.call('unmakeMove', d.get('m'), d.get('ply')),
              d.brL('qNext')
            ]),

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
                d.and(d.ge(d.get('depth'), d.i32(2)), d.ge(d.get('legalMoves'), d.i32(2))),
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
                  d.if_(d.ne(d.get('isTtPv'), d.i32(0)), [d.set('reduction', d.max32(d.i32(0), d.sub(d.get('reduction'), d.i32(1))))]),
                  d.if_(d.or(d.eq(d.get('m'), d.get('k1')), d.eq(d.get('m'), d.get('k2'))), [d.set('reduction', d.max32(d.i32(0), d.sub(d.get('reduction'), d.i32(1))))]),
                  d.if_(d.gt(d.get('hCur'), d.i32(5000)), [d.set('reduction', d.max32(d.i32(0), d.sub(d.get('reduction'), d.i32(1))))],
                    [d.if_(d.lt(d.get('hCur'), d.i32(-5000)), [d.set('reduction', d.add(d.get('reduction'), d.i32(1)))])]),
                  d.if_(d.ge(d.get('reduction'), d.get('depth')), [d.set('reduction', d.sub(d.get('depth'), d.i32(1)))]),
                  d.if_(d.lt(d.get('reduction'), d.i32(0)), [d.set('reduction', d.i32(0))])
                ])
              ]),
              d.set('lmrSearchedDepth', d.sub(d.sub(d.get('depth'), d.i32(1)), d.get('reduction'))),
              d.set('score', d.neg(d.call('alphaBeta', d.get('lmrSearchedDepth'),
                d.sub(d.neg(d.get('alpha')), d.i32(1)), d.neg(d.get('alpha')), d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'),
                d.i32(1), d.i32(0)))),
              d.if_(d.and(d.and(d.gt(d.get('reduction'), d.i32(0)), d.gt(d.get('score'), d.get('alpha'))), d.eqz(d.gget('abortSearch'))), [
                d.if_(d.get('isPV'), [
                  d.set('score', d.neg(d.call('alphaBeta', d.sub(d.get('depth'), d.i32(1)), d.neg(d.get('beta')), d.neg(d.get('alpha')),
                    d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'), d.i32(0), d.i32(0)))),
                  d.set('reduction', d.i32(-1))
                ], [
                  d.set('doDeeper', d.ifVal(d.gt(d.get('bestScore'), d.i32(-INF)), T_I32,
                    d.gt(d.get('score'), d.add(d.get('bestScore'), d.add(d.i32(55), d.shl(d.get('depth'), d.i32(1))))), d.i32(0))),
                  d.set('doShallower', d.i32(0)),
                  d.set('reDepth', d.max32(d.i32(1), d.add(d.sub(d.get('depth'), d.i32(1)), d.get('doDeeper')))),
                  d.if_(d.ne(d.get('reDepth'), d.get('lmrSearchedDepth')), [
                    d.set('score', d.neg(d.call('alphaBeta', d.get('reDepth'), d.sub(d.neg(d.get('alpha')), d.i32(1)), d.neg(d.get('alpha')),
                      d.add(d.get('ply'), d.i32(1)), d.i32(1), d.get('m'), d.xor(d.get('cutNode'), d.i32(1)), d.i32(0))))
                  ])
                ])
              ]),
              d.if_(d.and(d.ge(d.get('reduction'), d.i32(0)), d.and(d.and(d.gt(d.get('score'), d.get('alpha')), d.lt(d.get('score'), d.get('beta'))), d.eqz(d.gget('abortSearch')))), [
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
                  d.call('updateQuietCutoffStats', d.get('m'), d.get('ply'), d.get('depth'),
                    d.get('prevMove'), d.get('sIdxCur'), d.get('contBase'), d.get('cont2Base'), d.get('quietBase'), d.get('quietCount')),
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
          d.set('m', h.ld32A(M.moveBuf, d.add(d.add(d.get('base'), d.i32(220)), d.get('i')))),
          d.set('sc', h.ld32A(M.scoreBuf, d.add(d.add(d.get('base'), d.i32(220)), d.get('i')))),
          d.set('i', d.add(d.get('i'), d.i32(1))),
          d.set('isPromo', d.ne(d.and(d.shru(d.get('m'), d.i32(18)), d.i32(7)), d.i32(0))),
          d.if_(d.and(d.ne(d.get('m'), d.get('excludedMove')), d.or(
            d.or(d.ne(d.get('inCheck'), d.i32(0)), d.ne(d.get('isPV'), d.i32(0))),
            d.or(d.or(d.gt(d.get('depth'), d.i32(4)), d.ne(d.get('isPromo'), d.i32(0))),
              d.or(d.eqz(d.get('legalMoves')),
                d.ge(d.get('sc'), d.sub(d.i32(-50000), d.mul(d.ifVal(d.le(d.get('depth'), d.i32(2)), T_I32, d.i32(40), d.i32(95)), d.get('depth'))))))
          )), [
            d.if_(d.call('makeMove', d.get('m'), d.get('ply'), d.get('inCheck')), [
              h.st32A(M.moveStack, d.get('ply'), d.get('m')),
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
                    d.call('updateCapCutoffStats', d.get('m'), d.get('depth'), d.get('quietBase'), d.i32(0)),
                    d.brL('s5Done')
                  ])
                ])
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
        d.or(
          d.ifVal(d.le(d.get('bestScore'), d.get('origAlpha')), T_I32, d.i32(3),
            d.ifVal(d.ge(d.get('bestScore'), d.get('beta')), T_I32, d.i32(2), d.i32(1))),
          d.shl(d.get('isTtPv'), d.i32(2))
        ),
        d.ifVal(
          d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))),
            d.and(d.eqz(d.get('lazyFutility')), d.lt(d.abs32(d.get('rawStaticEval')), d.i32(32000)))),
          T_I32, d.get('rawStaticEval'), d.i32(32767))),

      // Update 3-table Correction History on quiet/non-tactical bounds
      d.if_(d.and(
        d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))),
        d.and(d.eqz(d.get('lazyFutility')), d.and(d.lt(d.abs32(d.get('rawStaticEval')), d.i32(25000)), d.lt(d.abs32(d.get('bestScore')), d.i32(MATE_BOUND))))
      ), [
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
            d.set('cTarget', d.shl(clamp32(d.sub(d.get('bestScore'), d.get('rawStaticEval')), -140, 140), d.i32(4))),
            d.set('cWeight', d.min32(d.i32(18), d.add(d.mul(d.get('depth'), d.get('depth')), d.i32(1)))),
            d.set('cIdx', h.corrIdx()),
            d.set('cOld', h.ld16sA(M.corrHist, d.get('cIdx'))),
            h.st16A(M.corrHist, d.get('cIdx'),
              d.add(d.get('cOld'), d.div(d.mul(d.sub(d.get('cTarget'), d.get('cOld')), d.get('cWeight')), d.i32(128)))),
            d.set('cIdx2', h.corr2Idx()),
            d.set('cOld', h.ld16sA(M.corr2, d.get('cIdx2'))),
            h.st16A(M.corr2, d.get('cIdx2'),
              d.add(d.get('cOld'), d.div(d.mul(d.sub(d.get('cTarget'), d.get('cOld')), d.get('cWeight')), d.i32(128)))),
            d.set('cIdx3', h.corr3Idx()),
            d.set('cOld', h.ld16sA(M.corr3, d.get('cIdx3'))),
            h.st16A(M.corr3, d.get('cIdx3'),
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
    ['totalPieces', T_I32], ['idx', T_I32], ['hKey', T_I64], ['pKey', T_I64], ['npKey', T_I64], ['bit', T_I64]
  ], () => d.seq(
    h.st32A(M.checkStack, d.i32(0), d.i32(-1)),
    h.st32A(M.moveStack, d.i32(0), d.i32(0)),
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
    d.gset('wNonPawnHash', d.i64(0n)),
    d.gset('bNonPawnHash', d.i64(0n)),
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
        d.set('npKey', h.ld64A(M.Z_PIECE, zPieceIdx(d.get('p'), d.get('i')))),
        d.set('hKey', d.i64_xor(d.get('hKey'), d.get('npKey'))),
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
            d.set('pKey', d.i64_xor(d.get('pKey'), d.get('npKey')))
          ], [
            d.gset('wNonPawnHash', d.i64_xor(d.gget('wNonPawnHash'), d.get('npKey'))),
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
            d.set('pKey', d.i64_xor(d.get('pKey'), d.get('npKey')))
          ], [
            d.gset('bNonPawnHash', d.i64_xor(d.gget('bNonPawnHash'), d.get('npKey'))),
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

    d.gset('evalCacheEnabled', d.i32(0)),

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
    ...(pulse ? [d.call('pulseReset')] : []),
    d.get('totalPieces')
  ), true);

  // 17. prepareSearch() -> rootLen
  b.addFunc('prepareSearch', [], T_I32, [
    ['rootCount', T_I32], ['rootInCheck', T_I32], ['rLen', T_I32], ['i', T_I32], ['m', T_I32],
    ['historyWord', T_I64], ['historySigns', T_I64]
  ], () => d.seq(
    d.gset('evalCacheEnabled', d.i32(pulse ? 1 : 0)),
    d.gset('rootSide', d.gget('side')),
    d.gset('nodeCount', d.i32(0)),
    d.gset('abortSearch', d.i32(0)),
    d.set('rootCount', d.call('generatePseudoMoves', d.i32(0), d.i32(0))),
    d.if_(d.eqz(d.get('rootCount')), [
      d.gset('rootLen', d.i32(0)),
      d.ret(d.i32(0))
    ]),
    d.set('rootInCheck', d.call('isSquareAttacked', d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.gget('wk'), d.gget('bk')), d.neg(d.gget('side')))),
    ...filterEvasionList('rootCount', 'rootInCheck', d.i32(0)),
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
      h.st32A(M.historyTable, d.get('i'), d.shr(h.ld32A(M.historyTable, d.get('i')), d.i32(1)))
    ),
    d.if_(d.eqz(d.and(d.gget('searchAge'), d.i32(3))), [
      d.for_('i', d.i32(0), d.lt(d.get('i'), d.i32(M.CONT_ENTRIES / 4)), d.add(d.get('i'), d.i32(1)),
        d.set('historyWord', h.ld64A(M.contHist, d.get('i'))),
        d.set('historySigns', d.i64_and(d.get('historyWord'), d.i64(BigInt.asIntN(64, 0x8000800080008000n)))),
        h.st64A(M.contHist, d.get('i'), d.i64_or(
          d.i64_and(d.i64_shru(d.get('historyWord'), d.i64(2n)), d.i64(0x3fff3fff3fff3fffn)),
          d.i64_or(d.get('historySigns'), d.i64_shru(d.get('historySigns'), d.i64(1n)))
        )),
        d.set('historyWord', h.ld64A(M.cont2Hist, d.get('i'))),
        d.set('historySigns', d.i64_and(d.get('historyWord'), d.i64(BigInt.asIntN(64, 0x8000800080008000n)))),
        h.st64A(M.cont2Hist, d.get('i'), d.i64_or(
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
      )
    ]),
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

  b.addFunc('rootDepthHint', [], T_I32, [
    ['ttBucket', T_I32], ['ttPtr', T_I32], ['ttPtr2', T_I32], ['ttTag', T_I32],
    ['ttHit', T_I32], ['w2', T_I32], ['fl2', T_I32], ['ttWord2', T_I32], ['flag', T_I32]
  ], () => d.seq(
    emitTTProbe(),
    d.if_(d.eqz(d.get('ttHit')), [d.ret(d.i32(0))]),
    d.if_(d.ne(d.and(d.get('flag'), d.i32(3)), d.i32(1)), [d.ret(d.i32(0))]),
    d.if_(d.ne(d.ld32(d.get('ttPtr'), 4), h.ld32A(M.rootMoveBuf, d.i32(0))), [d.ret(d.i32(0))]),
    d.max32(d.i32(0), d.shr(d.shl(d.get('ttWord2'), d.i32(24)), d.i32(24)))
  ), true);

  // 19. searchDepth(depth, alpha, beta, hardLimit) -> abortFlag
  b.addFunc('searchDepth', [
    ['depth', T_I32], ['alpha', T_I32], ['beta', T_I32], ['hardLimit', T_I32]
  ], T_I32, [
    ['rLen', T_I32], ['curAlpha', T_I32], ['bestSc', T_I32], ['secSc', T_I32], ['bestM', T_I32],
    ['i', T_I32], ['m', T_I32], ['sc', T_I32], ['bIdx', T_I32], ['ri', T_I32], ['reduceRootMoves', T_I32],
    ['replyDepth', T_I32], ['reduction', T_I32], ['rootInCheck', T_I32], ['rankRoot', T_I32],
    ...(forge ? [['bestEffort', T_I32]] : []), ['leaderSc', T_I32], ['nodesBeforeRoot', T_I32], ['effortRank', T_I32]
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
    d.blockL('sdDone', [
      d.loopL('sdLp', [
        d.brIfL('sdDone', d.ge(d.get('i'), d.get('rLen'))),
        d.set('m', h.ld32A(M.rootMoveBuf, d.get('i'))),
        d.set('nodesBeforeRoot', d.gget('nodeCount')),
        d.drop(d.call('makeMove', d.get('m'), d.i32(0), d.i32(1))),
        h.st32A(M.moveStack, d.i32(0), d.get('m')),
        d.if_(d.eqz(d.get('i')), [
          d.set('sc', d.neg(d.call('alphaBeta', d.sub(d.get('depth'), d.i32(1)), d.neg(d.get('beta')), d.neg(d.get('curAlpha')), d.i32(1), d.i32(1), d.get('m'), d.i32(0), d.i32(0))))
        ], [
          d.set('reduction', d.i32(0)),
          d.if_(andThen(
            d.and(d.and(d.get('reduceRootMoves'), d.eqz(d.get('rootInCheck'))),
              d.and(d.and(d.ge(d.get('depth'), d.i32(9)), d.ge(d.get('i'), d.max32(d.i32(2), h.ld32A(M.params, d.i32(14))))),
                d.eqz(d.and(d.get('m'), d.i32(0x1f8000))))),
            d.eqz(checkChild(d.i32(1)))),
            [d.set('reduction', d.min32(d.i32(2), d.shr(d.sub(d.get('depth'), d.i32(6)), d.i32(2))))]),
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
          ...(forge ? [d.set('bestEffort',d.sub(d.gget('nodeCount'),d.get('nodesBeforeRoot')))] : []),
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

    h.st32A(M.out, d.i32(0), d.get('bestM')),
    h.st32A(M.out, d.i32(1), d.get('bestSc')),
    h.st32A(M.out, d.i32(2), d.get('secSc')),
    h.st32A(M.out, d.i32(3), d.get('leaderSc')),
    h.st32A(M.out, d.i32(4), d.get('i')),
    ...(forge ? [h.st32A(M.out,d.i32(5),d.get('bestEffort'))] : []),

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
    d.gset('hardNodeLimit', d.get('hardLimit')),
    d.gset('abortSearch', d.i32(0)),
    d.set('m', h.ld32A(M.rootMoveBuf, d.get('moveIdx'))),
    d.drop(d.call('makeMove', d.get('m'), d.i32(0), d.i32(1))),
    h.st32A(M.moveStack, d.i32(0), d.get('m')),
    d.set('sc', d.neg(d.call('alphaBeta', d.get('reviewDepth'), d.get('alpha'), d.get('beta'), d.i32(1), d.i32(1), d.get('m'), d.i32(0), d.i32(0)))),
    d.call('unmakeMove', d.get('m'), d.i32(0)),
    d.ifVal(d.gget('abortSearch'), T_I32, d.i32(-INF), d.get('sc'))
  ), true);

  // 21. Utility / stats / reset exports
  const state32 = ['side', 'castling', 'ep', 'halfmove', 'wk', 'bk', 'incMg', 'incEg', 'incPhase', 'incWPhase', 'incBPhase', 'incWRawMat', 'incBRawMat'];
  const state64 = ['hash', 'pawnHash', 'wOcc', 'bOcc', 'wPawns', 'bPawns', 'wNonPawn', 'bNonPawn', 'wKnights', 'wBishops', 'wRooks', 'wQueens', 'bKnights', 'bBishops', 'bRooks', 'bQueens', 'wNonPawnHash', 'bNonPawnHash'];
  b.addFunc('debugState', [['index', T_I32]], T_I64, [], () => d.seq(
    ...state32.map((name, i) => d.if_(d.eq(d.get('index'), d.i32(i)), [d.ret(d.ext_s(d.gget(name)))])),
    ...state64.map((name, i) => d.if_(d.eq(d.get('index'), d.i32(state32.length + i)), [d.ret(d.gget(name))])),
    d.i64(0n)
  ), true);
  b.addFunc('getNodeCount', [], T_I32, [], () => d.gget('nodeCount'), true);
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
    d.memoryClear(M.cont2Hist, M.CONT_ENTRIES * 2),
    d.memoryClear(M.captureHist, 4608 * 2),
    d.memoryClear(M.corrHist, 2 * M.CORR_SIZE * 2),
    d.memoryClear(M.corr2, 2 * M.CORR_SIZE * 2),
    d.memoryClear(M.corr3, 2 * M.CORR_SIZE * 2),
    d.memoryClear(M.counterMoves, 4096 * 4),
    d.memoryClear(M.moveStack, 65 * 4)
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
