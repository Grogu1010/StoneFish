'use strict';

const d = require('./wasm_dsl.cjs');
const { T_I32, T_I64 } = d;

// Stonefish v6.7: Fixed 258-page WASM memory layout matching models/v6_7.js
const MEM_PAGES = 258;

const M = {
  // IO & Root buffers (0x0000..0x0900)
  board: 0x0000,            // i8[64]
  pieceCnt: 0x0040,         // i8[16]
  params: 0x0050,           // i32[16]
  out: 0x0090,              // i32[28]
  rootMoveBuf: 0x0100,      // i32[256]
  rootScoreBuf: 0x0500,     // i32[256]

  // Static tables (0x1000..0xFF00)
  MG_VAL: 0x1000,           // i32[8]
  EG_VAL: 0x1020,           // i32[8]
  SEE_VAL: 0x1040,          // i32[8]
  PHASE_INC: 0x1060,        // i32[8]
  PASSED_MG: 0x1080,        // i32[8]
  PASSED_EG: 0x10A0,        // i32[8]
  KNIGHT_DF: 0x10C0,        // i32[8]
  KNIGHT_DR: 0x10E0,        // i32[8]
  ALL_DF: 0x1100,           // i32[8]
  ALL_DR: 0x1120,           // i32[8]
  MG_PST: 0x1200,           // i32[7*64] = 1792B
  EG_PST: 0x1900,           // i32[7*64] = 1792B
  LMR_TABLE: 0x2000,        // u8[32*64] = 2048B
  LINE_TYPE: 0x2800,        // u8[4096] = 4096B

  // i64 static tables (8-byte aligned)
  Z_PIECE: 0x3800,          // i64[13*64] = 6656B
  Z_CASTLE: 0x5200,         // i64[16] = 128B
  Z_EP: 0x5280,             // i64[65] = 520B
  Z_SIDE: 0x5488,           // i64[1] = 8B
  PASSED_W: 0x5500,         // i64[64] = 512B
  PASSED_B: 0x5700,         // i64[64] = 512B
  ADJ_FILE: 0x5900,         // i64[8] = 64B
  FILE_BB: 0x5940,          // i64[8] = 64B
  KNIGHT_ATK: 0x5980,       // i64[64] = 512B
  KING_ATK: 0x5B80,         // i64[64] = 512B
  DIAG_MASK: 0x5D80,        // i64[64] = 512B
  ORTH_MASK: 0x5F80,        // i64[64] = 512B
  RAY_BB: 0x6180,           // i64[8*64] = 4096B
  BETWEEN_BB: 0x7180,       // i64[4096] = 32768B -> 0xF180
  W_PAWN_ATK_TO: 0xF180,    // i64[64] = 512B
  B_PAWN_ATK_TO: 0xF380,    // i64[64] = 512B
  QUEEN_MASK: 0xF580,       // i64[64] = 512B
  PACKED_PST: 0xF800,       // i32[7*64] = 1792B -> 0xFF00

  // Search stacks & history
  moveBuf: 0x10000,         // i32[64*256] = 65536B
  scoreBuf: 0x20000,        // i32[64*256] = 65536B
  quietTriedBuf: 0x30000,   // i32[64*128] = 32768B
  staticEvalStack: 0x38000, // i32[64]
  killer1: 0x38100,         // i32[64]
  killer2: 0x38200,         // i32[64]
  counterMoves: 0x38400,    // i32[4096] = 16384B
  historyTable: 0x3C400,    // i32[2*4096] = 32768B -> 0x44400

  undoCap: 0x5C400,         // i8[64]
  undoState: 0x5C480,       // i32[64]
  undoHalf: 0x5C580,        // i32[64]
  undoHash: 0x5C680,        // i64[64]
  undoPawnHash: 0x5C880,    // i64[64]
  undoMg: 0x5CA80,          // i32[64]
  undoEg: 0x5CB80,          // i32[64]
  undoPhases: 0x5CC80,      // i32[64]
  undoWRaw: 0x5CD80,        // i32[64]
  undoBRaw: 0x5CE80,        // i32[64]
  repPathHash: 0x5CF80,     // i64[72]

  rootHistHash: 0x5D200,    // i64[512] = 4096B
  rootHistHashMap: 0x5E200, // i64[2048] = 16384B
  rootHistHashValid: 0x62200,// u8[2048] = 2048B

  evalWPawnSqs: 0x62A00,    // i32[16]
  evalBPawnSqs: 0x62A40,    // i32[16]
  evalWPieceSqs: 0x62A80,   // i32[16]
  evalWPieceTypes: 0x62AC0, // i32[16]
  evalBPieceSqs: 0x62B00,   // i32[16]
  evalBPieceTypes: 0x62B40, // i32[16]
  seeGain: 0x62B80,         // i32[32]
  seeRemSq: 0x62C00,        // i32[32]
  seeRemPiece: 0x62C80,     // i32[32]
  rootHistCounts: 0x63000,  // u8[512]
  undoNullPly: 0x63200,     // i32[64]
  checkStack: 0x63300,      // i32[65]
  kingExposure: 0x64000,    // i32[2*4096] = 32768B -> 0x6C000

  // Compact Learning Tables
  CORR_SIZE: 16384,
  CORR_MASK: 16383,
  corrHist: 0x6C000,        // i16[2*16384] = 65536B -> 0x7C000 (pawnHash)
  captureHist: 0x7C000,     // i16[12*64*6] = 9216B  -> 0x7E400

  // Curved Mobility Tables (32 i32s each = 128B each -> 0x7E800)
  MOB_N_MG: 0x7E400,
  MOB_N_EG: 0x7E480,
  MOB_B_MG: 0x7E500,
  MOB_B_EG: 0x7E580,
  MOB_R_MG: 0x7E600,
  MOB_R_EG: 0x7E680,
  MOB_Q_MG: 0x7E700,
  MOB_Q_EG: 0x7E780,

  // Pawn Hash Table (Unpacked, 16384 entries -> 0x114000)
  PAWN_TT_SIZE: 16384,
  PAWN_TT_MASK: 16383,
  pawnTTKey: 0x80000,       // i64[16384] = 131072B -> 0xA0000
  pawnTTWPass: 0xA0000,     // i64[16384] = 131072B -> 0xC0000
  pawnTTBPass: 0xC0000,     // i64[16384] = 131072B -> 0xE0000
  pawnTTMg: 0xE0000,        // i16[16384] = 32768B  -> 0xE8000
  pawnTTEg: 0xE8000,        // i16[16384] = 32768B  -> 0xF0000
  pawnTTWFiles: 0xF0000,    // i32[16384] = 65536B  -> 0x100000
  pawnTTBFiles: 0x100000,   // i32[16384] = 65536B  -> 0x110000
  pawnTTValid: 0x110000,    // u8[16384]  = 16384B  -> 0x114000

  // 2 MiB Evaluation Cache (131072 * 16B = 0x200000 -> 0x320000)
  EVAL_CACHE_SIZE: 131072,
  EVAL_CACHE_MASK: 131071,
  evalCache: 0x120000,

  // Piece-aware 1-ply Continuation History (2 * 384 * 384 * 2B = 589,824B = 0x90000 -> 0x4B0000)
  CONT_WIDTH: 384,
  CONT_ENTRIES: 2 * 384 * 384,
  contHist: 0x420000,

  // Additional Non-Pawn Correction Tables & Non-Pawn Undo / Move Stack
  corr2: 0x4B0000,          // i16[2*16384] = 65536B -> 0x4C0000 (wNonPawnHash)
  corr3: 0x4C0000,          // i16[2*16384] = 65536B -> 0x4D0000 (bNonPawnHash)
  undoWNonPawnHash: 0x4D0000,// i64[64] = 512B -> 0x4D0200
  undoBNonPawnHash: 0x4D0200,// i64[64] = 512B -> 0x4D0400
  moveStack: 0x4D0400,      // i32[65] = 260B -> 0x4D0504

  // Fancy Magic Bitboard tables (0x520000..0x5F5000)
  MAGIC_SEEDS: 0x520000,
  B_MAGIC_META: 0x520400,
  R_MAGIC_META: 0x520C00,
  W_BEHIND_ADJ: 0x521400,
  B_BEHIND_ADJ: 0x521600,
  W_OUTPOST_THREAT: 0x521800,
  B_OUTPOST_THREAT: 0x521A00,
  B_MAGIC_ATT: 0x522000,
  R_MAGIC_ATT: 0x52D000,

  // 8 MiB 2-Way Bucketed 16B TT (262,144 buckets * 32B = 8,388,608B = 0x800000 -> 0xE00000)
  TT_BUCKETS: 262144,
  TT_BUCKET_MASK: 262143,
  TT_SIZE: 524288,
  ttTable: 0x600000,

  // Piece-aware 2-ply Continuation History (2 * 384 * 384 * 2B = 589,824B = 0x90000 -> 0xE90000)
  cont2Hist: 0xE00000
};

function addGlobals(b) {
  const g32 = [
    ['side', 1], ['castling', 15], ['ep', -1], ['halfmove', 0], ['wk', 4], ['bk', 60],
    ['incMg', 0], ['incEg', 0], ['incPhase', 0], ['incWPhase', 0], ['incBPhase', 0],
    ['incWRawMat', 0], ['incBRawMat', 0],
    ['nodeCount', 0], ['nodeHigh', 0], ['hardNodeLimit', 160000], ['abortSearch', 0], ['searchAge', 0],
    ['evalCacheEnabled', 0], ['evalCacheEpochCount', 1], ['evalCacheHits', 0], ['evalCacheMisses', 0], ['ttEvalHits', 0],
    ['rootSide', 1], ['armx11Contempt', 0], ['rootHistLen', 0],
    ['exactRepetition', 0], ['nullPly', -1],
    ['evalResMg', 0], ['evalResEg', 0], ['rootLen', 0]
  ];
  for (const [name, init] of g32) b.addGlobal(name, T_I32, true, init);

  const g64 = [
    ['wOcc', 0n], ['bOcc', 0n], ['wPawns', 0n], ['bPawns', 0n],
    ['wNonPawn', 0n], ['bNonPawn', 0n], ['hash', 0n], ['pawnHash', 0n],
    ['mobAtt', 0n], ['zSide', 0n],
    ['wKnights', 0n], ['wBishops', 0n], ['wRooks', 0n], ['wQueens', 0n],
    ['bKnights', 0n], ['bBishops', 0n], ['bRooks', 0n], ['bQueens', 0n],
    ['wNonPawnHash', 0n], ['bNonPawnHash', 0n]
  ];
  for (const [name, init] of g64) b.addGlobal(name, T_I64, true, init);
}

const h = {
  addr4: (base, idx) => d.addNoWrap(d.i32(base), d.shl(idx, d.i32(2))),
  addr8: (base, idx) => d.addNoWrap(d.i32(base), d.shl(idx, d.i32(3))),
  addr2: (base, idx) => d.addNoWrap(d.i32(base), d.shl(idx, d.i32(1))),
  addr1: (base, idx) => d.addNoWrap(d.i32(base), idx),
  addr16: (base, idx) => d.addNoWrap(d.i32(base), d.shl(idx, d.i32(4))),
  ttBucketPtr: (bucket) => d.addNoWrap(d.i32(M.ttTable), d.shl(bucket, d.i32(5))),

  getBoard: (sq) => d.ld8s(d.addNoWrap(d.i32(M.board), sq), 0),
  setBoard: (sq, v) => d.st8(d.addNoWrap(d.i32(M.board), sq), v, 0),
  getPCnt: (idx) => d.ld8s(d.addNoWrap(d.i32(M.pieceCnt), idx), 0),
  setPCnt: (idx, v) => d.st8(d.addNoWrap(d.i32(M.pieceCnt), idx), v, 0),
  incPCnt: (idx, delta) => d.st8(d.addNoWrap(d.i32(M.pieceCnt), idx), d.add(d.ld8s(d.addNoWrap(d.i32(M.pieceCnt), idx), 0), delta), 0),

  ld32A: (base, idx) => d.ld32(h.addr4(base, idx), 0),
  st32A: (base, idx, v) => d.st32(h.addr4(base, idx), v, 0),
  ld64A: (base, idx) => d.ld64(h.addr8(base, idx), 0),
  st64A: (base, idx, v) => d.st64(h.addr8(base, idx), v, 0),
  ld16sA: (base, idx) => d.ld16s(h.addr2(base, idx), 0),
  st16A: (base, idx, v) => d.st16(h.addr2(base, idx), v, 0),
  ld8uA: (base, idx) => d.ld8u(h.addr1(base, idx), 0),
  ld8sA: (base, idx) => d.ld8s(h.addr1(base, idx), 0),
  st8A: (base, idx, v) => d.st8(h.addr1(base, idx), v, 0),

  hashMix32: (k, mask) => d.and(d.wrap(d.i64_xor(k, d.i64_shru(k, d.i64(32n)))), d.i32(mask)),
  ttBucketIdx: () => d.and(d.wrap(d.i64_xor(d.gget('hash'), d.i64_shru(d.gget('hash'), d.i64(32n)))), d.i32(M.TT_BUCKET_MASK)),
  pawnTTIdx: () => d.and(d.wrap(d.i64_xor(d.gget('pawnHash'), d.i64_shru(d.gget('pawnHash'), d.i64(32n)))), d.i32(M.PAWN_TT_MASK)),
  evalCacheIdx: () => d.and(d.wrap(d.i64_xor(d.gget('hash'), d.i64_shru(d.gget('hash'), d.i64(32n)))), d.i32(M.EVAL_CACHE_MASK)),
  corrIdx: () => d.add(
    d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.i32(0), d.i32(M.CORR_SIZE)),
    d.and(d.wrap(d.i64_xor(d.gget('pawnHash'), d.i64_shru(d.gget('pawnHash'), d.i64(32n)))), d.i32(M.CORR_MASK))
  ),
  corr2Idx: () => d.add(
    d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.i32(0), d.i32(M.CORR_SIZE)),
    d.and(d.wrap(d.i64_xor(d.gget('wNonPawnHash'), d.i64_shru(d.gget('wNonPawnHash'), d.i64(32n)))), d.i32(M.CORR_MASK))
  ),
  corr3Idx: () => d.add(
    d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.i32(0), d.i32(M.CORR_SIZE)),
    d.and(d.wrap(d.i64_xor(d.gget('bNonPawnHash'), d.i64_shru(d.gget('bNonPawnHash'), d.i64(32n)))), d.i32(M.CORR_MASK))
  ),

  popLsb: (bbVar, sqVar) => d.seq(
    d.set(sqVar, d.ctz64(d.get(bbVar))),
    d.set(bbVar, d.i64_and(d.get(bbVar), d.i64_sub(d.get(bbVar), d.i64(1n))))
  ),
  packMove: (from, to, piece, cap, promo, flags) =>
    d.or(from, d.or(d.shl(to, d.i32(6)), d.or(d.shl(piece, d.i32(12)), d.or(d.shl(cap, d.i32(15)), d.or(d.shl(promo, d.i32(18)), d.shl(flags, d.i32(21)))))))
};

module.exports = { MEM_PAGES, M, addGlobals, h };
