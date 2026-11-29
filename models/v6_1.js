// Stonefish_v6.1 — Deep, positionally disciplined typed-array chess engine with ARMX 1.1.
// Features:
// - High-speed internal 64-square board with zero-allocation move stacks, Zobrist TT, PVS,
//   Aspiration Windows, Null-Move Pruning, Improving-gated RFP/Futility/LMR, ProbCut,
//   passed-pawn extensions, dynamic contempt, and MVV-LVA + SEE quiescence searching 8-11+ plies.
// - Opponent-adaptive search planning and bounded deep Multi-PV finalist verification via ARMX 1.1.
// - No opening book: strong opening play emerges from piece development, center control,
//   castling discipline, and explicit central-pawn/bishop anti-blockage evaluation.
// - Preserves and reinforces Stonefish's pawn structure strength (doubled, isolated,
//   backward, connected/phalanx, passed pawns & king-passer race).
// - Absolute & relative pin detection + material-aware trade discipline (avoids equal
//   simplifications when behind, converts cleanly when ahead).
// - Decisive bare-king / winning endgame checkmate engine (K+Q, K+R, K+B+N, etc.) with
//   box restriction, opposition, edge/corner drive, stalemate & repetition avoidance.

(function initStonefishV61(globalScope) {
  'use strict';

  const MAX_PLY = 64;
  const MATE_SCORE = 30000;
  const MATE_BOUND = 29000;
  const INF = 32000;
  const TT_SIZE = 1 << 18;
  const TT_MASK = TT_SIZE - 1;

  const KNIGHT_DF = new Int8Array([1, 2, 2, 1, -1, -2, -2, -1]);
  const KNIGHT_DR = new Int8Array([2, 1, -1, -2, -2, -1, 1, 2]);
  const ALL_DF = new Int8Array([1, 1, -1, -1, 1, -1, 0, 0]);
  const ALL_DR = new Int8Array([1, -1, 1, -1, 0, 0, 1, -1]);

  // Piece values: 0=empty, 1=P, 2=N, 3=B, 4=R, 5=Q, 6=K
  const MG_VAL = new Int32Array([0, 100, 320, 335, 505, 975, 20000]);
  const EG_VAL = new Int32Array([0, 110, 310, 335, 525, 985, 20000]);
  const SEE_VAL = new Int32Array([0, 100, 320, 335, 505, 975, 20000]);
  const PHASE_INC = new Int8Array([0, 0, 1, 1, 2, 4, 0]);

  const PASSED_MG = new Int16Array([0, 0, 10, 18, 36, 68, 115, 0]);
  const PASSED_EG = new Int16Array([0, 0, 16, 34, 68, 125, 215, 0]);

  // Precomputed bitmasks (split into lo/hi 32-bit ints)
  const PASSED_W_LO = new Int32Array(64);
  const PASSED_W_HI = new Int32Array(64);
  const PASSED_B_LO = new Int32Array(64);
  const PASSED_B_HI = new Int32Array(64);
  const ADJ_FILE_LO = new Int32Array(8);
  const ADJ_FILE_HI = new Int32Array(8);
  const FILE_LO = new Int32Array(8);
  const FILE_HI = new Int32Array(8);
  const KNIGHT_ATTACK_LO = new Int32Array(64);
  const KNIGHT_ATTACK_HI = new Int32Array(64);
  const KING_ATTACK_LO = new Int32Array(64);
  const KING_ATTACK_HI = new Int32Array(64);
  const BETWEEN_LO = new Int32Array(4096);
  const BETWEEN_HI = new Int32Array(4096);
  const LINE_TYPE = new Int8Array(4096);
  const RAY_LO = new Int32Array(8 * 64);
  const RAY_HI = new Int32Array(8 * 64);
  const DIAG_MASK_LO = new Int32Array(64);
  const DIAG_MASK_HI = new Int32Array(64);
  const ORTH_MASK_LO = new Int32Array(64);
  const ORTH_MASK_HI = new Int32Array(64);

  // PSTs [type * 64 + sq] (White perspective: sq = r*8 + f)
  const MG_PST = new Int16Array(7 * 64);
  const EG_PST = new Int16Array(7 * 64);
  const LMR_TABLE = new Uint8Array(32 * 64);

  // Zobrist hash keys (signed 32-bit Int32Array avoids V8 HeapNumber boxing on bit 31)
  const Z_PIECE_HI = new Int32Array(13 * 64);
  const Z_PIECE_LO = new Int32Array(13 * 64);
  const Z_CASTLE_HI = new Int32Array(16);
  const Z_CASTLE_LO = new Int32Array(16);
  const Z_EP_HI = new Int32Array(65);
  const Z_EP_LO = new Int32Array(65);
  let Z_SIDE_HI = 0;
  let Z_SIDE_LO = 0;

  (function buildTables() {
    let seed = 0x9E3779B9;
    function nextI32() {
      seed = (seed + 0x6D2B79F5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (t ^ (t >>> 14)) | 0;
    }
    for (let i = 0; i < 13 * 64; i += 1) {
      Z_PIECE_HI[i] = nextI32();
      Z_PIECE_LO[i] = nextI32();
    }
    for (let i = 0; i < 16; i += 1) {
      Z_CASTLE_HI[i] = nextI32();
      Z_CASTLE_LO[i] = nextI32();
    }
    for (let i = 0; i < 65; i += 1) {
      Z_EP_HI[i] = nextI32();
      Z_EP_LO[i] = nextI32();
    }
    Z_SIDE_HI = nextI32();
    Z_SIDE_LO = nextI32();

    for (let f = 0; f < 8; f += 1) {
      let flo = 0;
      let fhi = 0;
      for (let r = 0; r < 8; r += 1) {
        const sq = (r << 3) | f;
        if (sq < 32) flo |= 1 << sq;
        else fhi |= 1 << (sq - 32);
      }
      FILE_LO[f] = flo;
      FILE_HI[f] = fhi;
    }
    for (let f = 0; f < 8; f += 1) {
      if (f > 0) {
        ADJ_FILE_LO[f] |= FILE_LO[f - 1];
        ADJ_FILE_HI[f] |= FILE_HI[f - 1];
      }
      if (f < 7) {
        ADJ_FILE_LO[f] |= FILE_LO[f + 1];
        ADJ_FILE_HI[f] |= FILE_HI[f + 1];
      }
    }

    for (let sq = 0; sq < 64; sq += 1) {
      const f = sq & 7;
      const r = sq >> 3;
      for (let rr = r + 1; rr < 8; rr += 1) {
        for (let ff = Math.max(0, f - 1); ff <= Math.min(7, f + 1); ff += 1) {
          const tsq = (rr << 3) | ff;
          if (tsq < 32) PASSED_W_LO[sq] |= 1 << tsq;
          else PASSED_W_HI[sq] |= 1 << (tsq - 32);
        }
      }
      for (let rr = r - 1; rr >= 0; rr -= 1) {
        for (let ff = Math.max(0, f - 1); ff <= Math.min(7, f + 1); ff += 1) {
          const tsq = (rr << 3) | ff;
          if (tsq < 32) PASSED_B_LO[sq] |= 1 << tsq;
          else PASSED_B_HI[sq] |= 1 << (tsq - 32);
        }
      }

      for (let i = 0; i < 8; i += 1) {
        const nf = f + KNIGHT_DF[i];
        const nr = r + KNIGHT_DR[i];
        if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
          const tsq = (nr << 3) | nf;
          if (tsq < 32) KNIGHT_ATTACK_LO[sq] |= 1 << tsq;
          else KNIGHT_ATTACK_HI[sq] |= 1 << (tsq - 32);
        }
        const kf = f + ALL_DF[i];
        const kr = r + ALL_DR[i];
        if (kf >= 0 && kf < 8 && kr >= 0 && kr < 8) {
          const ksq = (kr << 3) | kf;
          if (ksq < 32) KING_ATTACK_LO[sq] |= 1 << ksq;
          else KING_ATTACK_HI[sq] |= 1 << (ksq - 32);
        }
      }

      const center = 7 - Math.abs(2 * f - 7) - Math.abs(2 * r - 7); // -7..+5? Wait: max |2*3-7| = 1, 7-2 = 5; min 7-14 = -7 -> map 0..6
      const cScore = 6 - (Math.abs(2 * f - 7) + Math.abs(2 * r - 7)) * 0.5; // 0..5 -> scale carefully
      const fCenter = 7 - Math.abs(2 * f - 7); // 0..6

      // Pawn (1)
      let pMg = r * 6 + fCenter * 3;
      if (r >= 3 && f >= 2 && f <= 5) pMg += 14;
      if (r === 2 && (f === 3 || f === 4)) pMg += 10;
      if (r === 1 && (f === 3 || f === 4)) pMg -= 14; // Encourage pushing d2/e2 pawns out of bishop diagonals
      if (r >= 3 && (f === 0 || f === 7)) pMg -= 8;
      MG_PST[1 * 64 + sq] = pMg;
      EG_PST[1 * 64 + sq] = r * r * 5 + fCenter;

      // Knight (2)
      let nMg = Math.round(center * 4);
      if (r === 0) nMg -= 16;
      if (f === 0 || f === 7) nMg -= 16;
      if (r === 1 && (f === 3 || f === 4)) nMg -= 12; // Avoid Nd2/Ne2 blocking bishops/queen unless forced
      if (r >= 2 && r <= 5 && f >= 2 && f <= 5) nMg += 12;
      if (r === 4 && (f === 2 || f === 3 || f === 4 || f === 5)) nMg += 6;
      MG_PST[2 * 64 + sq] = nMg;
      EG_PST[2 * 64 + sq] = Math.round(cScore * 6) - (f === 0 || f === 7 ? 10 : 0);

      // Bishop (3)
      let bMg = Math.round(center * 4) + r * 2;
      if (r === 0) bMg -= 16;
      if ((f === 1 || f === 6) && r === 1) bMg += 12; // Fianchetto b2/g2
      if ((f === 2 || f === 5) && r === 3) bMg += 12; // Active Bc4/Bf4/c4/f4 diagonals
      if ((f === 1 || f === 6) && r === 4) bMg += 10; // Bb5/Bg5 pins
      MG_PST[3 * 64 + sq] = bMg;
      EG_PST[3 * 64 + sq] = Math.round(cScore * 4);

      // Rook (4)
      let rMg = r === 6 ? 28 : r * 2;
      if (r === 0 && (f === 3 || f === 4 || f === 2 || f === 5)) rMg += 8;
      if (r === 0 && (f === 0 || f === 7)) rMg -= 6;
      MG_PST[4 * 64 + sq] = rMg;
      EG_PST[4 * 64 + sq] = (r === 6 ? 20 : 0) + Math.round(cScore * 2);

      // Queen (5)
      let qMg = Math.round(center * 2);
      if (r > 2) qMg -= 10;
      if (r === 0 && f === 3) qMg += 6;
      if (r === 1 && (f === 3 || f === 4 || f === 2)) qMg += 5;
      MG_PST[5 * 64 + sq] = qMg;
      EG_PST[5 * 64 + sq] = Math.round(cScore * 4);

      // King (6)
      let kMg = -Math.round(center * 5) - r * 14;
      if (r === 0 && (f === 6 || f === 2 || f === 1)) kMg += 46;
      else if (r === 0 && f === 7) kMg += 24;
      else if (r === 0 && (f === 3 || f === 5)) kMg -= 12;
      MG_PST[6 * 64 + sq] = kMg;
      EG_PST[6 * 64 + sq] = Math.round(cScore * 10);
    }

    for (let s1 = 0; s1 < 64; s1 += 1) {
      const f1 = s1 & 7;
      const r1 = s1 >> 3;
      for (let d = 0; d < 8; d += 1) {
        const df = ALL_DF[d];
        const dr = ALL_DR[d];
        let f = f1 + df;
        let r = r1 + dr;
        let lo = 0;
        let hi = 0;
        while (f >= 0 && f < 8 && r >= 0 && r < 8) {
          const sq = (r << 3) | f;
          if (sq < 32) lo |= 1 << sq;
          else hi |= 1 << (sq - 32);
          f += df;
          r += dr;
        }
        RAY_LO[d * 64 + s1] = lo;
        RAY_HI[d * 64 + s1] = hi;
        if (d < 4) {
          DIAG_MASK_LO[s1] |= lo;
          DIAG_MASK_HI[s1] |= hi;
        } else {
          ORTH_MASK_LO[s1] |= lo;
          ORTH_MASK_HI[s1] |= hi;
        }
      }
      for (let s2 = 0; s2 < 64; s2 += 1) {
        if (s1 === s2) continue;
        const f2 = s2 & 7;
        const r2 = s2 >> 3;
        const df = f2 - f1;
        const dr = r2 - r1;
        const stepF = df === 0 ? 0 : df > 0 ? 1 : -1;
        const stepR = dr === 0 ? 0 : dr > 0 ? 1 : -1;
        const idx = (s1 << 6) | s2;
        if (df === 0 || dr === 0) {
          LINE_TYPE[idx] = 2;
          let f = f1 + stepF;
          let r = r1 + stepR;
          let lo = 0;
          let hi = 0;
          while (f !== f2 || r !== r2) {
            const sq = (r << 3) | f;
            if (sq < 32) lo |= 1 << sq;
            else hi |= 1 << (sq - 32);
            f += stepF;
            r += stepR;
          }
          BETWEEN_LO[idx] = lo;
          BETWEEN_HI[idx] = hi;
        } else if (Math.abs(df) === Math.abs(dr)) {
          LINE_TYPE[idx] = 1;
          let f = f1 + stepF;
          let r = r1 + stepR;
          let lo = 0;
          let hi = 0;
          while (f !== f2 || r !== r2) {
            const sq = (r << 3) | f;
            if (sq < 32) lo |= 1 << sq;
            else hi |= 1 << (sq - 32);
            f += stepF;
            r += stepR;
          }
          BETWEEN_LO[idx] = lo;
          BETWEEN_HI[idx] = hi;
        }
      }
    }

    for (let d = 1; d < 32; d += 1) {
      for (let m = 1; m < 64; m += 1) {
        LMR_TABLE[(d << 6) | m] = (0.85 + (Math.log(d) * Math.log(m)) / 1.95) | 0;
      }
    }
  })();

  // Persistent engine state (single-threaded per worker / browser tab)
  const board = new Int8Array(64);
  let side = 1;
  let castling = 15;
  let ep = -1;
  let halfmove = 0;
  let wk = 4;
  let bk = 60;
  let hashHi = 0;
  let hashLo = 0;
  let pawnHashHi = 0;
  let pawnHashLo = 0;
  // Incremental occupancy bitboards, piece counts, and eval accumulators
  let wOccLo = 0;
  let wOccHi = 0;
  let bOccLo = 0;
  let bOccHi = 0;
  let wPawnsLo = 0;
  let wPawnsHi = 0;
  let bPawnsLo = 0;
  let bPawnsHi = 0;
  let wNonPawnLo = 0;
  let wNonPawnHi = 0;
  let bNonPawnLo = 0;
  let bNonPawnHi = 0;
  let incMg = 0;
  let incEg = 0;
  let incPhase = 0;
  let incWPhase = 0;
  let incBPhase = 0;
  let incWRawMat = 0;
  let incBRawMat = 0;
  const pieceCnt = new Int8Array(14); // idx = side > 0 ? type : 7 + type (1..6)

  // Transposition table & move-ordering history
  const ttKeyHi = new Int32Array(TT_SIZE);
  const ttKeyLo = new Int32Array(TT_SIZE);
  const ttMove = new Int32Array(TT_SIZE);
  const ttScore = new Int32Array(TT_SIZE);
  const ttEval = new Int16Array(TT_SIZE);
  const ttDepth = new Int8Array(TT_SIZE);
  const ttFlag = new Uint8Array(TT_SIZE);
  const ttAge = new Uint16Array(TT_SIZE);
  // v6.1: exact static-evaluation cache for transpositions and re-searches.
  // Both halves of the Zobrist key are checked; collisions only evict entries.
  const EVAL_CACHE_SIZE = 1 << 18;
  const EVAL_CACHE_MASK = EVAL_CACHE_SIZE - 1;
  const evalCacheKeyHi = new Int32Array(EVAL_CACHE_SIZE);
  const evalCacheKeyLo = new Int32Array(EVAL_CACHE_SIZE);
  const evalCacheScore = new Int32Array(EVAL_CACHE_SIZE);
  const evalCacheEpoch = new Uint16Array(EVAL_CACHE_SIZE);
  let evalCacheEpochCount = 1;
  let evalCacheHits = 0;
  let evalCacheMisses = 0;
  let evalCacheEnabled = false;

  // Pawn structure hash table (caches pawn structure terms on non-pawn moves)
  const PAWN_TT_SIZE = 1 << 14;
  const PAWN_TT_MASK = PAWN_TT_SIZE - 1;
  const pawnTTKeyHi = new Int32Array(PAWN_TT_SIZE);
  const pawnTTKeyLo = new Int32Array(PAWN_TT_SIZE);
  const pawnTTMg = new Int16Array(PAWN_TT_SIZE);
  const pawnTTEg = new Int16Array(PAWN_TT_SIZE);
  const pawnTTWFiles = new Int32Array(PAWN_TT_SIZE);
  const pawnTTBFiles = new Int32Array(PAWN_TT_SIZE);
  const pawnTTWPassHiRankLo = new Int32Array(PAWN_TT_SIZE);
  const pawnTTWPassHiRankHi = new Int32Array(PAWN_TT_SIZE);
  const pawnTTBPassHiRankLo = new Int32Array(PAWN_TT_SIZE);
  const pawnTTBPassHiRankHi = new Int32Array(PAWN_TT_SIZE);
  const pawnTTValid = new Uint8Array(PAWN_TT_SIZE);

  const killer1 = new Int32Array(MAX_PLY);
  const killer2 = new Int32Array(MAX_PLY);
  const counterMoves = new Int32Array(4096);
  const historyTable = new Int32Array(2 * 4096);
  const contHist = new Int16Array(2 * 384 * 64);
  const quietTriedBuf = new Int32Array(MAX_PLY * 128);
  let searchAge = 0;

  // Search stacks
  const moveBuf = new Int32Array(MAX_PLY * 256);
  const scoreBuf = new Int32Array(MAX_PLY * 256);
  const staticEvalStack = new Int32Array(MAX_PLY);
  const armx11Mode = true;
  let armx11Contempt = 0;
  let rootSide = 1;

  // Undo stacks (packed state & phases reduce per-move array stores/loads)
  const undoCap = new Int8Array(MAX_PLY);
  const undoState = new Int32Array(MAX_PLY); // bits 0..3: castling, 4..10: ep+1, 11..16: wk, 17..22: bk
  const undoHalf = new Int16Array(MAX_PLY);
  const undoHashHi = new Int32Array(MAX_PLY);
  const undoHashLo = new Int32Array(MAX_PLY);
  const undoMg = new Int32Array(MAX_PLY);
  const undoEg = new Int32Array(MAX_PLY);
  const undoPhases = new Int32Array(MAX_PLY); // bits 0..7: phase, 8..15: wPhase, 16..23: bPhase
  const undoWRaw = new Int32Array(MAX_PLY);
  const undoBRaw = new Int32Array(MAX_PLY);
  const undoPawnHi = new Int32Array(MAX_PLY);
  const undoPawnLo = new Int32Array(MAX_PLY);
  const repPathHi = new Int32Array(MAX_PLY + 8);
  const repPathLo = new Int32Array(MAX_PLY + 8);
  const rootMoveBuf = new Int32Array(256);
  const rootScoreBuf = new Int32Array(256);

  // Root game history counts (for 2-fold/3-fold repetition avoidance)
  const ROOT_HIST_MAX = 512;
  const rootHistHi = new Int32Array(ROOT_HIST_MAX);
  const rootHistLo = new Int32Array(ROOT_HIST_MAX);
  const rootHistCount = new Uint8Array(ROOT_HIST_MAX);
  let rootHistLen = 0;
  // v6.1: index root-game history so every search node avoids a full history scan.
  const ROOT_HIST_HASH_SIZE = 2048;
  const ROOT_HIST_HASH_MASK = ROOT_HIST_HASH_SIZE - 1;
  const rootHistHashHi = new Int32Array(ROOT_HIST_HASH_SIZE);
  const rootHistHashLo = new Int32Array(ROOT_HIST_HASH_SIZE);
  const rootHistHashValid = new Uint8Array(ROOT_HIST_HASH_SIZE);

  function rootHistoryHashIndex(hi, lo) {
    return Math.imul(hi ^ (lo >>> 1), 0x9E3779B1) & ROOT_HIST_HASH_MASK;
  }
  function addRootHistoryHash(hi, lo) {
    let index = rootHistoryHashIndex(hi, lo);
    while (rootHistHashValid[index]) {
      if (rootHistHashHi[index] === hi && rootHistHashLo[index] === lo) return;
      index = (index + 1) & ROOT_HIST_HASH_MASK;
    }
    rootHistHashValid[index] = 1;
    rootHistHashHi[index] = hi;
    rootHistHashLo[index] = lo;
  }
  function hasRootHistoryHash(hi, lo) {
    let index = rootHistoryHashIndex(hi, lo);
    while (rootHistHashValid[index]) {
      if (rootHistHashHi[index] === hi && rootHistHashLo[index] === lo) return true;
      index = (index + 1) & ROOT_HIST_HASH_MASK;
    }
    return false;
  }

  // Control & budget
  let nodeCount = 0;
  let softNodeLimit = 18000;
  let hardNodeLimit = 42000;
  let searchDeadline = 0;
  let abortSearch = false;
  let lastEvalTemp = 0;

  function popcount32(x) {
    x = x - ((x >>> 1) & 0x55555555);
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return (Math.imul((x + (x >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24);
  }

  function computeFullHash() {
    let hi = 0;
    let lo = 0;
    for (let sq = 0; sq < 64; sq += 1) {
      const p = board[sq];
      if (p) {
        const idx = (p + 6) * 64 + sq;
        hi ^= Z_PIECE_HI[idx];
        lo ^= Z_PIECE_LO[idx];
      }
    }
    hi ^= Z_CASTLE_HI[castling];
    lo ^= Z_CASTLE_LO[castling];
    hi ^= Z_EP_HI[ep + 1];
    lo ^= Z_EP_LO[ep + 1];
    if (side === -1) {
      hi ^= Z_SIDE_HI;
      lo ^= Z_SIDE_LO;
    }
    hashHi = hi;
    hashLo = lo;
  }

  function computeHashForPositionArray(arr, s, cast, epSq) {
    let hi = 0;
    let lo = 0;
    for (let sq = 0; sq < 64; sq += 1) {
      const p = arr[sq];
      if (p) {
        const idx = (p + 6) * 64 + sq;
        hi ^= Z_PIECE_HI[idx];
        lo ^= Z_PIECE_LO[idx];
      }
    }
    hi ^= Z_CASTLE_HI[cast];
    lo ^= Z_CASTLE_LO[cast];
    hi ^= Z_EP_HI[epSq + 1];
    lo ^= Z_EP_LO[epSq + 1];
    if (s === -1) {
      hi ^= Z_SIDE_HI;
      lo ^= Z_SIDE_LO;
    }
    return [hi, lo];
  }

  function loadFromGame(game) {
    const b = game.boardState;
    wOccLo = 0;
    wOccHi = 0;
    bOccLo = 0;
    bOccHi = 0;
    wPawnsLo = 0;
    wPawnsHi = 0;
    bPawnsLo = 0;
    bPawnsHi = 0;
    wNonPawnLo = 0;
    wNonPawnHi = 0;
    bNonPawnLo = 0;
    bNonPawnHi = 0;
    incMg = 0;
    incEg = 0;
    incPhase = 0;
    incWPhase = 0;
    incBPhase = 0;
    incWRawMat = 0;
    incBRawMat = 0;
    pawnHashHi = 0;
    pawnHashLo = 0;
    pieceCnt.fill(0);
    for (let i = 0; i < 64; i += 1) {
      const p = b[i];
      board[i] = p;
      if (p) {
        const s = p > 0 ? 1 : -1;
        const t = p > 0 ? p : -p;
        const ps = s > 0 ? i : (i ^ 56);
        incMg += s * (MG_VAL[t] + MG_PST[t * 64 + ps]);
        incEg += s * (EG_VAL[t] + EG_PST[t * 64 + ps]);
        const ph = PHASE_INC[t];
        incPhase += ph;
        if (s > 0) {
          if (i < 32) wOccLo |= 1 << i; else wOccHi |= 1 << (i - 32);
          pieceCnt[t] += 1;
          if (t === 1) {
            if (i < 32) wPawnsLo |= 1 << i; else wPawnsHi |= 1 << (i - 32);
            incWRawMat += 100;
            const zIdx = 7 * 64 + i;
            pawnHashHi ^= Z_PIECE_HI[zIdx];
            pawnHashLo ^= Z_PIECE_LO[zIdx];
          } else if (t < 6) {
            if (i < 32) wNonPawnLo |= 1 << i; else wNonPawnHi |= 1 << (i - 32);
            incWPhase += ph;
            incWRawMat += MG_VAL[t];
          }
        } else {
          if (i < 32) bOccLo |= 1 << i; else bOccHi |= 1 << (i - 32);
          pieceCnt[7 + t] += 1;
          if (t === 1) {
            if (i < 32) bPawnsLo |= 1 << i; else bPawnsHi |= 1 << (i - 32);
            incBRawMat += 100;
            const zIdx = 5 * 64 + i;
            pawnHashHi ^= Z_PIECE_HI[zIdx];
            pawnHashLo ^= Z_PIECE_LO[zIdx];
          } else if (t < 6) {
            if (i < 32) bNonPawnLo |= 1 << i; else bNonPawnHi |= 1 << (i - 32);
            incBPhase += ph;
            incBRawMat += MG_VAL[t];
          }
        }
      }
    }
    side = game.side;
    castling = game.castling;
    ep = game.ep;
    halfmove = game.halfmove;
    wk = game.kingSq[1];
    bk = game.kingSq[-1];
    computeFullHash();

    // Decide cache policy once per loaded root position, not on every eval call.
    const rootPieceTotal = pieceCnt[1] + pieceCnt[2] + pieceCnt[3] + pieceCnt[4] + pieceCnt[5] + pieceCnt[6]
      + pieceCnt[8] + pieceCnt[9] + pieceCnt[10] + pieceCnt[11] + pieceCnt[12] + pieceCnt[13];
    evalCacheEnabled = rootPieceTotal >= 12 && rootPieceTotal <= 30;

    rootHistLen = 0;
    if (game.positionCounts && game.positionCounts.size > 0) {
      if (game.positionCounts.size >= 8) rootHistHashValid.fill(0);
      const indexRootHistory = game.positionCounts.size >= 8;
      const tmp = new Int8Array(64);
      for (const [key, cnt] of game.positionCounts.entries()) {
        if (!cnt || rootHistLen >= ROOT_HIST_MAX) continue;
        // fastPositionKey format: "w|<64 chars>|castling|ep"
        const sChar = key.charCodeAt(0);
        const s = sChar === 119 ? 1 : -1;
        for (let sq = 0; sq < 64; sq += 1) {
          tmp[sq] = key.charCodeAt(2 + sq) - 70;
        }
        const sep = key.indexOf('|', 67);
        const c = Number(key.slice(67, sep));
        const e = Number(key.slice(sep + 1));
        const [h, l] = computeHashForPositionArray(tmp, s, c, e);
        rootHistHi[rootHistLen] = h;
        rootHistLo[rootHistLen] = l;
        rootHistCount[rootHistLen] = cnt;
        if (indexRootHistory) addRootHistoryHash(h, l);
        rootHistLen += 1;
      }
    }
  }

  function isSquareAttacked(sq, bySide) {
    const file = sq & 7;
    const rank = sq >> 3;
    const baseIdx = bySide === 1 ? 0 : 7;

    // Pawns
    if (pieceCnt[baseIdx + 1] > 0) {
      const pRank = rank - bySide;
      if (pRank >= 0 && pRank < 8) {
        const base = pRank << 3;
        if (file > 0 && board[base + file - 1] === bySide) return true;
        if (file < 7 && board[base + file + 1] === bySide) return true;
      }
    }

    // Knights (bitboard check)
    if (pieceCnt[baseIdx + 2] > 0) {
      const kn = bySide * 2;
      let nLo = KNIGHT_ATTACK_LO[sq] & (bySide === 1 ? wNonPawnLo : bNonPawnLo);
      while (nLo !== 0) {
        const lsb = nLo & -nLo;
        nLo ^= lsb;
        if (board[31 - Math.clz32(lsb)] === kn) return true;
      }
      let nHi = KNIGHT_ATTACK_HI[sq] & (bySide === 1 ? wNonPawnHi : bNonPawnHi);
      while (nHi !== 0) {
        const lsb = nHi & -nHi;
        nHi ^= lsb;
        if (board[63 - Math.clz32(lsb)] === kn) return true;
      }
    }

    // King adjacency (O(1) via king position)
    const oppK = bySide === 1 ? wk : bk;
    const kdf = (oppK & 7) - file;
    const kdr = (oppK >> 3) - rank;
    if (kdf >= -1 && kdf <= 1 && kdr >= -1 && kdr <= 1 && (kdf !== 0 || kdr !== 0)) return true;

    const oppNpLo = bySide === 1 ? wNonPawnLo : bNonPawnLo;
    const oppNpHi = bySide === 1 ? wNonPawnHi : bNonPawnHi;

    // Diagonal sliders (B=3, Q=5) with early bitboard ray skip per direction
    if ((pieceCnt[baseIdx + 3] + pieceCnt[baseIdx + 5] > 0)
      && ((DIAG_MASK_LO[sq] & oppNpLo) !== 0 || (DIAG_MASK_HI[sq] & oppNpHi) !== 0)) {
      const bs = bySide * 3;
      const qs = bySide * 5;
      for (let d = 0; d < 4; d += 1) {
        const rIdx = d * 64 + sq;
        if ((RAY_LO[rIdx] & oppNpLo) === 0 && (RAY_HI[rIdx] & oppNpHi) === 0) continue;
        const df = ALL_DF[d];
        const dr = ALL_DR[d];
        let f = file + df;
        let r = rank + dr;
        while (f >= 0 && f < 8 && r >= 0 && r < 8) {
          const p = board[(r << 3) | f];
          if (p) {
            if (p === bs || p === qs) return true;
            break;
          }
          f += df;
          r += dr;
        }
      }
    }

    // Orthogonal sliders (R=4, Q=5) with early bitboard ray skip per direction
    if ((pieceCnt[baseIdx + 4] + pieceCnt[baseIdx + 5] > 0)
      && ((ORTH_MASK_LO[sq] & oppNpLo) !== 0 || (ORTH_MASK_HI[sq] & oppNpHi) !== 0)) {
      const rs = bySide * 4;
      const qs = bySide * 5;
      for (let d = 4; d < 8; d += 1) {
        const rIdx = d * 64 + sq;
        if ((RAY_LO[rIdx] & oppNpLo) === 0 && (RAY_HI[rIdx] & oppNpHi) === 0) continue;
        const df = ALL_DF[d];
        const dr = ALL_DR[d];
        let f = file + df;
        let r = rank + dr;
        while (f >= 0 && f < 8 && r >= 0 && r < 8) {
          const p = board[(r << 3) | f];
          if (p) {
            if (p === rs || p === qs) return true;
            break;
          }
          f += df;
          r += dr;
        }
      }
    }

    return false;
  }

  // Packed move format (25 bits in signed 32-bit int):
  // bits 0..5:   from (0..63)
  // bits 6..11:  to (0..63)
  // bits 12..14: piece (1..6)
  // bits 15..17: captured (0..6)
  // bits 18..20: promotion (0..5)
  // bits 21..24: flags (1=double pawn, 2=ep, 4=K-castle, 8=Q-castle)
  function packMove(from, to, piece, cap, promo, flags) {
    return from | (to << 6) | (piece << 12) | (cap << 15) | (promo << 18) | (flags << 21);
  }

  function generateCaptures(ply) {
    let idx = ply << 8;
    const startIdx = idx;
    const us = side;
    const oppOccLo = us === 1 ? bOccLo : wOccLo;
    const oppOccHi = us === 1 ? bOccHi : wOccHi;
    const allOccLo = wOccLo | bOccLo;
    const allOccHi = wOccHi | bOccHi;
    const NOT_A = -16843010;
    const NOT_H = 0x7F7F7F7F;
    if (us === 1) {
      const pLo = wPawnsLo;
      const pHi = wPawnsHi;
      let promoPush = ((pHi & 0x00FF0000) << 8) & ~allOccHi;
      while (promoPush !== 0) {
        const lsb = promoPush & -promoPush;
        promoPush ^= lsb;
        const to = 63 - Math.clz32(lsb);
        const from = to - 8;
        moveBuf[idx++] = packMove(from, to, 1, 0, 5, 0);
        moveBuf[idx++] = packMove(from, to, 1, 0, 4, 0);
        moveBuf[idx++] = packMove(from, to, 1, 0, 3, 0);
        moveBuf[idx++] = packMove(from, to, 1, 0, 2, 0);
      }
      const epLo = (ep >= 0 && ep < 32) ? (1 << ep) : 0;
      const epHi = ep >= 32 ? (1 << (ep - 32)) : 0;
      const tgtLo = bOccLo | epLo;
      const tgtHi = bOccHi | epHi;
      const pALo = pLo & NOT_A;
      let cLLo = (pALo << 7) & tgtLo;
      while (cLLo !== 0) {
        const lsb = cLLo & -cLLo;
        cLLo ^= lsb;
        const to = 31 - Math.clz32(lsb);
        const from = to - 7;
        if (to === ep) moveBuf[idx++] = packMove(from, to, 1, 1, 0, 2);
        else moveBuf[idx++] = packMove(from, to, 1, -board[to], 0, 0);
      }
      let cLHi = (((pHi & NOT_A) << 7) | (pALo >>> 25)) & tgtHi;
      while (cLHi !== 0) {
        const lsb = cLHi & -cLHi;
        cLHi ^= lsb;
        const to = 63 - Math.clz32(lsb);
        const from = to - 7;
        if (to === ep) moveBuf[idx++] = packMove(from, to, 1, 1, 0, 2);
        else {
          const cap = -board[to];
          if (to >= 56) {
            moveBuf[idx++] = packMove(from, to, 1, cap, 5, 0);
            moveBuf[idx++] = packMove(from, to, 1, cap, 4, 0);
            moveBuf[idx++] = packMove(from, to, 1, cap, 3, 0);
            moveBuf[idx++] = packMove(from, to, 1, cap, 2, 0);
          } else {
            moveBuf[idx++] = packMove(from, to, 1, cap, 0, 0);
          }
        }
      }
      const pHLo = pLo & NOT_H;
      let cRLo = (pHLo << 9) & tgtLo;
      while (cRLo !== 0) {
        const lsb = cRLo & -cRLo;
        cRLo ^= lsb;
        const to = 31 - Math.clz32(lsb);
        const from = to - 9;
        if (to === ep) moveBuf[idx++] = packMove(from, to, 1, 1, 0, 2);
        else moveBuf[idx++] = packMove(from, to, 1, -board[to], 0, 0);
      }
      let cRHi = (((pHi & NOT_H) << 9) | (pHLo >>> 23)) & tgtHi;
      while (cRHi !== 0) {
        const lsb = cRHi & -cRHi;
        cRHi ^= lsb;
        const to = 63 - Math.clz32(lsb);
        const from = to - 9;
        if (to === ep) moveBuf[idx++] = packMove(from, to, 1, 1, 0, 2);
        else {
          const cap = -board[to];
          if (to >= 56) {
            moveBuf[idx++] = packMove(from, to, 1, cap, 5, 0);
            moveBuf[idx++] = packMove(from, to, 1, cap, 4, 0);
            moveBuf[idx++] = packMove(from, to, 1, cap, 3, 0);
            moveBuf[idx++] = packMove(from, to, 1, cap, 2, 0);
          } else {
            moveBuf[idx++] = packMove(from, to, 1, cap, 0, 0);
          }
        }
      }
    } else {
      const pLo = bPawnsLo;
      const pHi = bPawnsHi;
      let promoPush = ((pLo & 0x0000FF00) >>> 8) & ~allOccLo;
      while (promoPush !== 0) {
        const lsb = promoPush & -promoPush;
        promoPush ^= lsb;
        const to = 31 - Math.clz32(lsb);
        const from = to + 8;
        moveBuf[idx++] = packMove(from, to, 1, 0, 5, 0);
        moveBuf[idx++] = packMove(from, to, 1, 0, 4, 0);
        moveBuf[idx++] = packMove(from, to, 1, 0, 3, 0);
        moveBuf[idx++] = packMove(from, to, 1, 0, 2, 0);
      }
      const epLo = (ep >= 0 && ep < 32) ? (1 << ep) : 0;
      const epHi = ep >= 32 ? (1 << (ep - 32)) : 0;
      const tgtLo = wOccLo | epLo;
      const tgtHi = wOccHi | epHi;
      const pAHi = pHi & NOT_A;
      let cLLo = (((pLo & NOT_A) >>> 9) | (pAHi << 23)) & tgtLo;
      while (cLLo !== 0) {
        const lsb = cLLo & -cLLo;
        cLLo ^= lsb;
        const to = 31 - Math.clz32(lsb);
        const from = to + 9;
        if (to === ep) moveBuf[idx++] = packMove(from, to, 1, 1, 0, 2);
        else {
          const cap = board[to];
          if (to <= 7) {
            moveBuf[idx++] = packMove(from, to, 1, cap, 5, 0);
            moveBuf[idx++] = packMove(from, to, 1, cap, 4, 0);
            moveBuf[idx++] = packMove(from, to, 1, cap, 3, 0);
            moveBuf[idx++] = packMove(from, to, 1, cap, 2, 0);
          } else {
            moveBuf[idx++] = packMove(from, to, 1, cap, 0, 0);
          }
        }
      }
      let cLHi = (pAHi >>> 9) & tgtHi;
      while (cLHi !== 0) {
        const lsb = cLHi & -cLHi;
        cLHi ^= lsb;
        const to = 63 - Math.clz32(lsb);
        const from = to + 9;
        if (to === ep) moveBuf[idx++] = packMove(from, to, 1, 1, 0, 2);
        else moveBuf[idx++] = packMove(from, to, 1, board[to], 0, 0);
      }
      const pHHi = pHi & NOT_H;
      let cRLo = (((pLo & NOT_H) >>> 7) | (pHHi << 25)) & tgtLo;
      while (cRLo !== 0) {
        const lsb = cRLo & -cRLo;
        cRLo ^= lsb;
        const to = 31 - Math.clz32(lsb);
        const from = to + 7;
        if (to === ep) moveBuf[idx++] = packMove(from, to, 1, 1, 0, 2);
        else {
          const cap = board[to];
          if (to <= 7) {
            moveBuf[idx++] = packMove(from, to, 1, cap, 5, 0);
            moveBuf[idx++] = packMove(from, to, 1, cap, 4, 0);
            moveBuf[idx++] = packMove(from, to, 1, cap, 3, 0);
            moveBuf[idx++] = packMove(from, to, 1, cap, 2, 0);
          } else {
            moveBuf[idx++] = packMove(from, to, 1, cap, 0, 0);
          }
        }
      }
      let cRHi = (pHHi >>> 7) & tgtHi;
      while (cRHi !== 0) {
        const lsb = cRHi & -cRHi;
        cRHi ^= lsb;
        const to = 63 - Math.clz32(lsb);
        const from = to + 7;
        if (to === ep) moveBuf[idx++] = packMove(from, to, 1, 1, 0, 2);
        else moveBuf[idx++] = packMove(from, to, 1, board[to], 0, 0);
      }
    }
    for (let pass = 0; pass < 2; pass += 1) {
      let bits = pass === 0 ? (us === 1 ? wNonPawnLo : bNonPawnLo) : (us === 1 ? wNonPawnHi : bNonPawnHi);
      const sqBase = pass === 0 ? 0 : 32;
      while (bits !== 0) {
        const lsb = bits & -bits;
        bits ^= lsb;
        const from = sqBase + 31 - Math.clz32(lsb);
        const p = board[from];
        const type = p > 0 ? p : -p;
        if (type === 2) {
          let mLo = KNIGHT_ATTACK_LO[from] & oppOccLo;
          while (mLo !== 0) {
            const mLsb = mLo & -mLo;
            mLo ^= mLsb;
            const to = 31 - Math.clz32(mLsb);
            moveBuf[idx++] = packMove(from, to, 2, us === 1 ? -board[to] : board[to], 0, 0);
          }
          let mHi = KNIGHT_ATTACK_HI[from] & oppOccHi;
          while (mHi !== 0) {
            const mLsb = mHi & -mHi;
            mHi ^= mLsb;
            const to = 63 - Math.clz32(mLsb);
            moveBuf[idx++] = packMove(from, to, 2, us === 1 ? -board[to] : board[to], 0, 0);
          }
          continue;
        }
        if (type === 3 && ((DIAG_MASK_LO[from] & oppOccLo) === 0 && (DIAG_MASK_HI[from] & oppOccHi) === 0)) continue;
        if (type === 4 && ((ORTH_MASK_LO[from] & oppOccLo) === 0 && (ORTH_MASK_HI[from] & oppOccHi) === 0)) continue;
        if (type === 5 && (((DIAG_MASK_LO[from] | ORTH_MASK_LO[from]) & oppOccLo) === 0
          && ((DIAG_MASK_HI[from] | ORTH_MASK_HI[from]) & oppOccHi) === 0)) continue;
        const dStart = type === 4 ? 4 : 0;
        const dEnd = type === 3 ? 4 : 8;
        for (let d = dStart; d < dEnd; d += 1) {
          const rIdx = (d << 6) | from;
          const rLo = RAY_LO[rIdx];
          const rHi = RAY_HI[rIdx];
          if ((rLo & oppOccLo) === 0 && (rHi & oppOccHi) === 0) continue;
          const bLo = allOccLo & rLo;
          const bHi = allOccHi & rHi;
          const to = (d & 1) === 0
            ? (bLo !== 0 ? (31 - Math.clz32(bLo & -bLo)) : (63 - Math.clz32(bHi & -bHi)))
            : (bHi !== 0 ? (63 - Math.clz32(bHi)) : (31 - Math.clz32(bLo)));
          const t = board[to];
          if ((t > 0 ? 1 : -1) === -us) {
            moveBuf[idx++] = packMove(from, to, type, t > 0 ? t : -t, 0, 0);
          }
        }
      }
      const kSq = us === 1 ? wk : bk;
      if ((kSq >> 5) === pass) {
        let mLo = KING_ATTACK_LO[kSq] & oppOccLo;
        while (mLo !== 0) {
          const mLsb = mLo & -mLo;
          mLo ^= mLsb;
          const to = 31 - Math.clz32(mLsb);
          moveBuf[idx++] = packMove(kSq, to, 6, us === 1 ? -board[to] : board[to], 0, 0);
        }
        let mHi = KING_ATTACK_HI[kSq] & oppOccHi;
        while (mHi !== 0) {
          const mLsb = mHi & -mHi;
          mHi ^= mLsb;
          const to = 63 - Math.clz32(mLsb);
          moveBuf[idx++] = packMove(kSq, to, 6, us === 1 ? -board[to] : board[to], 0, 0);
        }
      }
    }
    return idx - startIdx;
  }

  function generatePseudoMoves(ply, capturesOnly) {
    if (capturesOnly) return generateCaptures(ply);
    let idx = ply << 8;
    const startIdx = idx;
    const us = side;
    const promoRank = us === 1 ? 7 : 0;
    const pawnStartRank = us === 1 ? 1 : 6;
    const step = us === 1 ? 8 : -8;

    const usOccLo = us === 1 ? wOccLo : bOccLo;
    const usOccHi = us === 1 ? wOccHi : bOccHi;
    const targetMaskLo = ~usOccLo;
    const targetMaskHi = ~usOccHi;

    for (let pass = 0; pass < 2; pass += 1) {
      let bits = pass === 0 ? usOccLo : usOccHi;
      const sqBase = pass === 0 ? 0 : 32;
      while (bits !== 0) {
        const lsb = bits & -bits;
        bits ^= lsb;
        const from = sqBase + 31 - Math.clz32(lsb);
        const piece = board[from];
        const type = piece > 0 ? piece : -piece;
        const file = from & 7;
        const rank = from >> 3;

        if (type === 1) {
          const one = from + step;
          if (one >= 0 && one < 64 && !board[one]) {
            if ((one >> 3) === promoRank) {
              moveBuf[idx++] = packMove(from, one, 1, 0, 5, 0);
              moveBuf[idx++] = packMove(from, one, 1, 0, 4, 0);
              moveBuf[idx++] = packMove(from, one, 1, 0, 3, 0);
              moveBuf[idx++] = packMove(from, one, 1, 0, 2, 0);
            } else {
              moveBuf[idx++] = packMove(from, one, 1, 0, 0, 0);
              if (rank === pawnStartRank) {
                const two = one + step;
                if (!board[two]) moveBuf[idx++] = packMove(from, two, 1, 0, 0, 1);
              }
            }
          }
          if (file > 0) {
            const to = one - 1;
            const t = board[to];
            if (t && (t > 0 ? 1 : -1) === -us) {
              const cap = t > 0 ? t : -t;
              if ((to >> 3) === promoRank) {
                moveBuf[idx++] = packMove(from, to, 1, cap, 5, 0);
                moveBuf[idx++] = packMove(from, to, 1, cap, 4, 0);
                moveBuf[idx++] = packMove(from, to, 1, cap, 3, 0);
                moveBuf[idx++] = packMove(from, to, 1, cap, 2, 0);
              } else {
                moveBuf[idx++] = packMove(from, to, 1, cap, 0, 0);
              }
            } else if (to === ep) {
              moveBuf[idx++] = packMove(from, to, 1, 1, 0, 2);
            }
          }
          if (file < 7) {
            const to = one + 1;
            const t = board[to];
            if (t && (t > 0 ? 1 : -1) === -us) {
              const cap = t > 0 ? t : -t;
              if ((to >> 3) === promoRank) {
                moveBuf[idx++] = packMove(from, to, 1, cap, 5, 0);
                moveBuf[idx++] = packMove(from, to, 1, cap, 4, 0);
                moveBuf[idx++] = packMove(from, to, 1, cap, 3, 0);
                moveBuf[idx++] = packMove(from, to, 1, cap, 2, 0);
              } else {
                moveBuf[idx++] = packMove(from, to, 1, cap, 0, 0);
              }
            } else if (to === ep) {
              moveBuf[idx++] = packMove(from, to, 1, 1, 0, 2);
            }
          }
          continue;
        }

        if (type === 2) {
          let mLo = KNIGHT_ATTACK_LO[from] & targetMaskLo;
          while (mLo !== 0) {
            const mLsb = mLo & -mLo;
            mLo ^= mLsb;
            const to = 31 - Math.clz32(mLsb);
            const t = board[to];
            moveBuf[idx++] = packMove(from, to, 2, t ? (t > 0 ? t : -t) : 0, 0, 0);
          }
          let mHi = KNIGHT_ATTACK_HI[from] & targetMaskHi;
          while (mHi !== 0) {
            const mLsb = mHi & -mHi;
            mHi ^= mLsb;
            const to = 63 - Math.clz32(mLsb);
            const t = board[to];
            moveBuf[idx++] = packMove(from, to, 2, t ? (t > 0 ? t : -t) : 0, 0, 0);
          }
          continue;
        }

        if (type === 6) {
          let mLo = KING_ATTACK_LO[from] & targetMaskLo;
          while (mLo !== 0) {
            const mLsb = mLo & -mLo;
            mLo ^= mLsb;
            const to = 31 - Math.clz32(mLsb);
            const t = board[to];
            moveBuf[idx++] = packMove(from, to, 6, t ? (t > 0 ? t : -t) : 0, 0, 0);
          }
          let mHi = KING_ATTACK_HI[from] & targetMaskHi;
          while (mHi !== 0) {
            const mLsb = mHi & -mHi;
            mHi ^= mLsb;
            const to = 63 - Math.clz32(mLsb);
            const t = board[to];
            moveBuf[idx++] = packMove(from, to, 6, t ? (t > 0 ? t : -t) : 0, 0, 0);
          }
          if (us === 1 && from === 4) {
            if ((castling & 1) && board[7] === 4 && !board[5] && !board[6]
              && !isSquareAttacked(4, -1) && !isSquareAttacked(5, -1) && !isSquareAttacked(6, -1)) {
              moveBuf[idx++] = packMove(4, 6, 6, 0, 0, 4);
            }
            if ((castling & 2) && board[0] === 4 && !board[1] && !board[2] && !board[3]
              && !isSquareAttacked(4, -1) && !isSquareAttacked(3, -1) && !isSquareAttacked(2, -1)) {
              moveBuf[idx++] = packMove(4, 2, 6, 0, 0, 8);
            }
          } else if (us === -1 && from === 60) {
            if ((castling & 4) && board[63] === -4 && !board[61] && !board[62]
              && !isSquareAttacked(60, 1) && !isSquareAttacked(61, 1) && !isSquareAttacked(62, 1)) {
              moveBuf[idx++] = packMove(60, 62, 6, 0, 0, 4);
            }
            if ((castling & 8) && board[56] === -4 && !board[57] && !board[58] && !board[59]
              && !isSquareAttacked(60, 1) && !isSquareAttacked(59, 1) && !isSquareAttacked(58, 1)) {
              moveBuf[idx++] = packMove(60, 58, 6, 0, 0, 8);
            }
          }
          continue;
        }

        const dStart = type === 4 ? 4 : 0;
        const dEnd = type === 3 ? 4 : 8;
        for (let d = dStart; d < dEnd; d += 1) {
          const df = ALL_DF[d];
          const dr = ALL_DR[d];
          let f = file + df;
          let r = rank + dr;
          while (f >= 0 && f < 8 && r >= 0 && r < 8) {
            const to = (r << 3) | f;
            const t = board[to];
            if (!t) {
              moveBuf[idx++] = packMove(from, to, type, 0, 0, 0);
            } else {
              if ((t > 0 ? 1 : -1) === -us) {
                moveBuf[idx++] = packMove(from, to, type, t > 0 ? t : -t, 0, 0);
              }
              break;
            }
            f += df;
            r += dr;
          }
        }
      }
    }
    return idx - startIdx;
  }

  function generateQuietMoves(ply) {
    let idx = ply << 8;
    const startIdx = idx;
    const us = side;
    const promoRank = us === 1 ? 7 : 0;
    const pawnStartRank = us === 1 ? 1 : 6;
    const step = us === 1 ? 8 : -8;

    const emptyLo = ~(wOccLo | bOccLo);
    const emptyHi = ~(wOccHi | bOccHi);

    for (let pass = 0; pass < 2; pass += 1) {
      let bits = pass === 0 ? (us === 1 ? wOccLo : bOccLo) : (us === 1 ? wOccHi : bOccHi);
      const sqBase = pass === 0 ? 0 : 32;
      while (bits !== 0) {
        const lsb = bits & -bits;
        bits ^= lsb;
        const from = sqBase + 31 - Math.clz32(lsb);
        const piece = board[from];
        const type = piece > 0 ? piece : -piece;
        const file = from & 7;
        const rank = from >> 3;

        if (type === 1) {
          const one = from + step;
          if (one >= 0 && one < 64 && !board[one] && (one >> 3) !== promoRank) {
            moveBuf[idx++] = packMove(from, one, 1, 0, 0, 0);
            if (rank === pawnStartRank) {
              const two = one + step;
              if (!board[two]) moveBuf[idx++] = packMove(from, two, 1, 0, 0, 1);
            }
          }
          continue;
        }

        if (type === 2) {
          let mLo = KNIGHT_ATTACK_LO[from] & emptyLo;
          while (mLo !== 0) {
            const mLsb = mLo & -mLo;
            mLo ^= mLsb;
            moveBuf[idx++] = packMove(from, 31 - Math.clz32(mLsb), 2, 0, 0, 0);
          }
          let mHi = KNIGHT_ATTACK_HI[from] & emptyHi;
          while (mHi !== 0) {
            const mLsb = mHi & -mHi;
            mHi ^= mLsb;
            moveBuf[idx++] = packMove(from, 63 - Math.clz32(mLsb), 2, 0, 0, 0);
          }
          continue;
        }

        if (type === 6) {
          let mLo = KING_ATTACK_LO[from] & emptyLo;
          while (mLo !== 0) {
            const mLsb = mLo & -mLo;
            mLo ^= mLsb;
            moveBuf[idx++] = packMove(from, 31 - Math.clz32(mLsb), 6, 0, 0, 0);
          }
          let mHi = KING_ATTACK_HI[from] & emptyHi;
          while (mHi !== 0) {
            const mLsb = mHi & -mHi;
            mHi ^= mLsb;
            moveBuf[idx++] = packMove(from, 63 - Math.clz32(mLsb), 6, 0, 0, 0);
          }
          if (us === 1 && from === 4) {
            if ((castling & 1) && board[7] === 4 && !board[5] && !board[6]
              && !isSquareAttacked(4, -1) && !isSquareAttacked(5, -1) && !isSquareAttacked(6, -1)) {
              moveBuf[idx++] = packMove(4, 6, 6, 0, 0, 4);
            }
            if ((castling & 2) && board[0] === 4 && !board[1] && !board[2] && !board[3]
              && !isSquareAttacked(4, -1) && !isSquareAttacked(3, -1) && !isSquareAttacked(2, -1)) {
              moveBuf[idx++] = packMove(4, 2, 6, 0, 0, 8);
            }
          } else if (us === -1 && from === 60) {
            if ((castling & 4) && board[63] === -4 && !board[61] && !board[62]
              && !isSquareAttacked(60, 1) && !isSquareAttacked(61, 1) && !isSquareAttacked(62, 1)) {
              moveBuf[idx++] = packMove(60, 62, 6, 0, 0, 4);
            }
            if ((castling & 8) && board[56] === -4 && !board[57] && !board[58] && !board[59]
              && !isSquareAttacked(60, 1) && !isSquareAttacked(59, 1) && !isSquareAttacked(58, 1)) {
              moveBuf[idx++] = packMove(60, 58, 6, 0, 0, 8);
            }
          }
          continue;
        }

        const dStart = type === 4 ? 4 : 0;
        const dEnd = type === 3 ? 4 : 8;
        for (let d = dStart; d < dEnd; d += 1) {
          const df = ALL_DF[d];
          const dr = ALL_DR[d];
          let f = file + df;
          let r = rank + dr;
          while (f >= 0 && f < 8 && r >= 0 && r < 8) {
            const to = (r << 3) | f;
            if (board[to]) break;
            moveBuf[idx++] = packMove(from, to, type, 0, 0, 0);
            f += df;
            r += dr;
          }
        }
      }
    }
    return idx - startIdx;
  }

  function makeSpecialMove(m, ply, from, to, piece, promo, flags, us, hi, lo) {
    let capPiece = board[to];
    if (flags & 2) {
      const epCapSq = to + (us === 1 ? -8 : 8);
      capPiece = board[epCapSq];
      board[epCapSq] = 0;
      const epBit = epCapSq < 32 ? (1 << epCapSq) : (1 << (epCapSq - 32));
      if (us === 1) {
        if (epCapSq < 32) { bOccLo &= ~epBit; bPawnsLo &= ~epBit; }
        else { bOccHi &= ~epBit; bPawnsHi &= ~epBit; }
        pieceCnt[8] -= 1;
        const ps = epCapSq ^ 56;
        incMg += 100 + MG_PST[64 + ps];
        incEg += 110 + EG_PST[64 + ps];
        incBRawMat -= 100;
        const pz = 5 * 64 + epCapSq;
        pawnHashHi ^= Z_PIECE_HI[pz];
        pawnHashLo ^= Z_PIECE_LO[pz];
      } else {
        if (epCapSq < 32) { wOccLo &= ~epBit; wPawnsLo &= ~epBit; }
        else { wOccHi &= ~epBit; wPawnsHi &= ~epBit; }
        pieceCnt[1] -= 1;
        incMg -= 100 + MG_PST[64 + epCapSq];
        incEg -= 110 + EG_PST[64 + epCapSq];
        incWRawMat -= 100;
        const pz = 7 * 64 + epCapSq;
        pawnHashHi ^= Z_PIECE_HI[pz];
        pawnHashLo ^= Z_PIECE_LO[pz];
      }
      const capIdx = (capPiece + 6) * 64 + epCapSq;
      hi ^= Z_PIECE_HI[capIdx];
      lo ^= Z_PIECE_LO[capIdx];
    } else if (capPiece) {
      const capIdx = (capPiece + 6) * 64 + to;
      hi ^= Z_PIECE_HI[capIdx];
      lo ^= Z_PIECE_LO[capIdx];
      const toBit = to < 32 ? (1 << to) : (1 << (to - 32));
      if (us === 1) {
        const ct = -capPiece;
        if (to < 32) bOccLo &= ~toBit; else bOccHi &= ~toBit;
        pieceCnt[7 + ct] -= 1;
        const ps = to ^ 56;
        incMg += MG_VAL[ct] + MG_PST[ct * 64 + ps];
        incEg += EG_VAL[ct] + EG_PST[ct * 64 + ps];
        const ph = PHASE_INC[ct];
        incPhase -= ph;
        if (ct === 1) {
          if (to < 32) bPawnsLo &= ~toBit; else bPawnsHi &= ~toBit;
          incBRawMat -= 100;
          const pz = 5 * 64 + to;
          pawnHashHi ^= Z_PIECE_HI[pz];
          pawnHashLo ^= Z_PIECE_LO[pz];
        } else if (ct < 6) {
          if (to < 32) bNonPawnLo &= ~toBit; else bNonPawnHi &= ~toBit;
          incBPhase -= ph;
          incBRawMat -= MG_VAL[ct];
        }
      } else {
        const ct = capPiece;
        if (to < 32) wOccLo &= ~toBit; else wOccHi &= ~toBit;
        pieceCnt[ct] -= 1;
        incMg -= MG_VAL[ct] + MG_PST[ct * 64 + to];
        incEg -= EG_VAL[ct] + EG_PST[ct * 64 + to];
        const ph = PHASE_INC[ct];
        incPhase -= ph;
        if (ct === 1) {
          if (to < 32) wPawnsLo &= ~toBit; else wPawnsHi &= ~toBit;
          incWRawMat -= 100;
          const pz = 7 * 64 + to;
          pawnHashHi ^= Z_PIECE_HI[pz];
          pawnHashLo ^= Z_PIECE_LO[pz];
        } else if (ct < 6) {
          if (to < 32) wNonPawnLo &= ~toBit; else wNonPawnHi &= ~toBit;
          incWPhase -= ph;
          incWRawMat -= MG_VAL[ct];
        }
      }
    }
    undoCap[ply] = capPiece;

    const placedType = promo || piece;
    const placed = us * placedType;
    board[to] = placed;
    const placedIdx = (placed + 6) * 64 + to;
    hi ^= Z_PIECE_HI[placedIdx];
    lo ^= Z_PIECE_LO[placedIdx];
    const toBit = to < 32 ? (1 << to) : (1 << (to - 32));
    if (us === 1) {
      if (to < 32) wOccLo |= toBit; else wOccHi |= toBit;
      if (promo) {
        pieceCnt[1] -= 1;
        pieceCnt[promo] += 1;
        if (to < 32) wNonPawnLo |= toBit; else wNonPawnHi |= toBit;
        const ph = PHASE_INC[promo];
        incPhase += ph;
        incWPhase += ph;
        incWRawMat += MG_VAL[promo] - 100;
        incMg += MG_VAL[promo] - 100 + MG_PST[promo * 64 + to];
        incEg += EG_VAL[promo] - 110 + EG_PST[promo * 64 + to];
      } else {
        if (piece === 1) {
          if (to < 32) wPawnsLo |= toBit; else wPawnsHi |= toBit;
          const pz = 7 * 64 + to;
          pawnHashHi ^= Z_PIECE_HI[pz];
          pawnHashLo ^= Z_PIECE_LO[pz];
        } else if (piece < 6) {
          if (to < 32) wNonPawnLo |= toBit; else wNonPawnHi |= toBit;
        }
        incMg += MG_PST[piece * 64 + to];
        incEg += EG_PST[piece * 64 + to];
      }
    } else {
      if (to < 32) bOccLo |= toBit; else bOccHi |= toBit;
      const pTo = to ^ 56;
      if (promo) {
        pieceCnt[8] -= 1;
        pieceCnt[7 + promo] += 1;
        if (to < 32) bNonPawnLo |= toBit; else bNonPawnHi |= toBit;
        const ph = PHASE_INC[promo];
        incPhase += ph;
        incBPhase += ph;
        incBRawMat += MG_VAL[promo] - 100;
        incMg -= MG_VAL[promo] - 100 + MG_PST[promo * 64 + pTo];
        incEg -= EG_VAL[promo] - 110 + EG_PST[promo * 64 + pTo];
      } else {
        if (piece === 1) {
          if (to < 32) bPawnsLo |= toBit; else bPawnsHi |= toBit;
          const pz = 5 * 64 + to;
          pawnHashHi ^= Z_PIECE_HI[pz];
          pawnHashLo ^= Z_PIECE_LO[pz];
        } else if (piece < 6) {
          if (to < 32) bNonPawnLo |= toBit; else bNonPawnHi |= toBit;
        }
        incMg -= MG_PST[piece * 64 + pTo];
        incEg -= EG_PST[piece * 64 + pTo];
      }
    }

    if (piece === 6) {
      if (us === 1) { wk = to; castling &= ~3; }
      else { bk = to; castling &= ~12; }
      if (flags & 12) {
        const isK = (flags & 4) !== 0;
        const rf = us === 1 ? (isK ? 7 : 0) : (isK ? 63 : 56);
        const rt = us === 1 ? (isK ? 5 : 3) : (isK ? 61 : 59);
        const rook = board[rf];
        board[rf] = 0;
        board[rt] = rook;
        const rFromIdx = (rook + 6) * 64 + rf;
        const rToIdx = (rook + 6) * 64 + rt;
        hi ^= Z_PIECE_HI[rFromIdx] ^ Z_PIECE_HI[rToIdx];
        lo ^= Z_PIECE_LO[rFromIdx] ^ Z_PIECE_LO[rToIdx];
        const rfBit = rf < 32 ? (1 << rf) : (1 << (rf - 32));
        const rtBit = rt < 32 ? (1 << rt) : (1 << (rt - 32));
        if (us === 1) {
          wOccLo = (wOccLo & ~rfBit) | rtBit;
          wNonPawnLo = (wNonPawnLo & ~rfBit) | rtBit;
          incMg += MG_PST[4 * 64 + rt] - MG_PST[4 * 64 + rf];
          incEg += EG_PST[4 * 64 + rt] - EG_PST[4 * 64 + rf];
        } else {
          bOccHi = (bOccHi & ~rfBit) | rtBit;
          bNonPawnHi = (bNonPawnHi & ~rfBit) | rtBit;
          incMg -= MG_PST[4 * 64 + (rt ^ 56)] - MG_PST[4 * 64 + (rf ^ 56)];
          incEg -= EG_PST[4 * 64 + (rt ^ 56)] - EG_PST[4 * 64 + (rf ^ 56)];
        }
      }
    }

    if (from === 0 || to === 0) castling &= ~2;
    if (from === 7 || to === 7) castling &= ~1;
    if (from === 56 || to === 56) castling &= ~8;
    if (from === 63 || to === 63) castling &= ~4;
    ep = (flags & 1) ? ((from + to) >> 1) : -1;
    halfmove = (piece === 1 || capPiece !== 0) ? 0 : halfmove + 1;
    hashHi = hi ^ Z_CASTLE_HI[castling] ^ Z_EP_HI[ep + 1];
    hashLo = lo ^ Z_CASTLE_LO[castling] ^ Z_EP_LO[ep + 1];
    side = -us;
    const myKingSq = us === 1 ? wk : bk;
    if (isSquareAttacked(myKingSq, -us)) {
      unmakeMove(m, ply);
      return false;
    }
    return true;
  }

  function makeMove(m, ply, wasInCheck) {
    const from = m & 63;
    const to = (m >>> 6) & 63;
    const piece = (m >>> 12) & 7;
    const promo = (m >>> 18) & 7;
    const flags = (m >>> 21) & 15;
    const us = side;

    undoState[ply] = castling | ((ep + 1) << 4) | (wk << 11) | (bk << 17);
    undoHalf[ply] = halfmove;
    undoHashHi[ply] = hashHi;
    undoHashLo[ply] = hashLo;
    undoMg[ply] = incMg;
    undoEg[ply] = incEg;
    undoPhases[ply] = incPhase | (incWPhase << 8) | (incBPhase << 16);
    undoWRaw[ply] = incWRawMat;
    undoBRaw[ply] = incBRawMat;
    undoPawnHi[ply] = pawnHashHi;
    undoPawnLo[ply] = pawnHashLo;

    let hi = hashHi ^ Z_CASTLE_HI[castling] ^ Z_EP_HI[ep + 1] ^ Z_SIDE_HI;
    let lo = hashLo ^ Z_CASTLE_LO[castling] ^ Z_EP_LO[ep + 1] ^ Z_SIDE_LO;

    const moving = us * piece;
    const movingIdx = (moving + 6) * 64 + from;
    hi ^= Z_PIECE_HI[movingIdx];
    lo ^= Z_PIECE_LO[movingIdx];

    board[from] = 0;
    const fromBit = from < 32 ? (1 << from) : (1 << (from - 32));
    if (us === 1) {
      if (from < 32) wOccLo &= ~fromBit; else wOccHi &= ~fromBit;
      if (piece === 1) {
        if (from < 32) wPawnsLo &= ~fromBit; else wPawnsHi &= ~fromBit;
        const pz = 7 * 64 + from;
        pawnHashHi ^= Z_PIECE_HI[pz];
        pawnHashLo ^= Z_PIECE_LO[pz];
      } else if (piece < 6) {
        if (from < 32) wNonPawnLo &= ~fromBit; else wNonPawnHi &= ~fromBit;
      }
      incMg -= MG_PST[piece * 64 + from];
      incEg -= EG_PST[piece * 64 + from];
    } else {
      if (from < 32) bOccLo &= ~fromBit; else bOccHi &= ~fromBit;
      if (piece === 1) {
        if (from < 32) bPawnsLo &= ~fromBit; else bPawnsHi &= ~fromBit;
        const pz = 5 * 64 + from;
        pawnHashHi ^= Z_PIECE_HI[pz];
        pawnHashLo ^= Z_PIECE_LO[pz];
      } else if (piece < 6) {
        if (from < 32) bNonPawnLo &= ~fromBit; else bNonPawnHi &= ~fromBit;
      }
      const pFrom = from ^ 56;
      incMg += MG_PST[piece * 64 + pFrom];
      incEg += EG_PST[piece * 64 + pFrom];
    }

    if (promo !== 0 || (flags & 14) !== 0) {
      return makeSpecialMove(m, ply, from, to, piece, promo, flags, us, hi, lo);
    }

    const capPiece = board[to];
    undoCap[ply] = capPiece;
    const toBit = to < 32 ? (1 << to) : (1 << (to - 32));
    if (capPiece !== 0) {
      const capIdx = (capPiece + 6) * 64 + to;
      hi ^= Z_PIECE_HI[capIdx];
      lo ^= Z_PIECE_LO[capIdx];
      if (us === 1) {
        const ct = -capPiece;
        if (to < 32) bOccLo &= ~toBit; else bOccHi &= ~toBit;
        pieceCnt[7 + ct] -= 1;
        const ps = to ^ 56;
        incMg += MG_VAL[ct] + MG_PST[ct * 64 + ps];
        incEg += EG_VAL[ct] + EG_PST[ct * 64 + ps];
        const ph = PHASE_INC[ct];
        incPhase -= ph;
        if (ct === 1) {
          if (to < 32) bPawnsLo &= ~toBit; else bPawnsHi &= ~toBit;
          incBRawMat -= 100;
          const pz = 5 * 64 + to;
          pawnHashHi ^= Z_PIECE_HI[pz];
          pawnHashLo ^= Z_PIECE_LO[pz];
        } else if (ct < 6) {
          if (to < 32) bNonPawnLo &= ~toBit; else bNonPawnHi &= ~toBit;
          incBPhase -= ph;
          incBRawMat -= MG_VAL[ct];
        }
      } else {
        const ct = capPiece;
        if (to < 32) wOccLo &= ~toBit; else wOccHi &= ~toBit;
        pieceCnt[ct] -= 1;
        incMg -= MG_VAL[ct] + MG_PST[ct * 64 + to];
        incEg -= EG_VAL[ct] + EG_PST[ct * 64 + to];
        const ph = PHASE_INC[ct];
        incPhase -= ph;
        if (ct === 1) {
          if (to < 32) wPawnsLo &= ~toBit; else wPawnsHi &= ~toBit;
          incWRawMat -= 100;
          const pz = 7 * 64 + to;
          pawnHashHi ^= Z_PIECE_HI[pz];
          pawnHashLo ^= Z_PIECE_LO[pz];
        } else if (ct < 6) {
          if (to < 32) wNonPawnLo &= ~toBit; else wNonPawnHi &= ~toBit;
          incWPhase -= ph;
          incWRawMat -= MG_VAL[ct];
        }
      }
    }

    board[to] = moving;
    const placedIdx = (moving + 6) * 64 + to;
    hi ^= Z_PIECE_HI[placedIdx];
    lo ^= Z_PIECE_LO[placedIdx];
    if (us === 1) {
      if (to < 32) wOccLo |= toBit; else wOccHi |= toBit;
      if (piece === 1) {
        if (to < 32) wPawnsLo |= toBit; else wPawnsHi |= toBit;
        const pz = 7 * 64 + to;
        pawnHashHi ^= Z_PIECE_HI[pz];
        pawnHashLo ^= Z_PIECE_LO[pz];
      } else if (piece < 6) {
        if (to < 32) wNonPawnLo |= toBit; else wNonPawnHi |= toBit;
      } else {
        wk = to;
        castling &= ~3;
      }
      incMg += MG_PST[piece * 64 + to];
      incEg += EG_PST[piece * 64 + to];
    } else {
      if (to < 32) bOccLo |= toBit; else bOccHi |= toBit;
      if (piece === 1) {
        if (to < 32) bPawnsLo |= toBit; else bPawnsHi |= toBit;
        const pz = 5 * 64 + to;
        pawnHashHi ^= Z_PIECE_HI[pz];
        pawnHashLo ^= Z_PIECE_LO[pz];
      } else if (piece < 6) {
        if (to < 32) bNonPawnLo |= toBit; else bNonPawnHi |= toBit;
      } else {
        bk = to;
        castling &= ~12;
      }
      const pTo = to ^ 56;
      incMg -= MG_PST[piece * 64 + pTo];
      incEg -= EG_PST[piece * 64 + pTo];
    }

    if (from === 0 || to === 0) castling &= ~2;
    if (from === 7 || to === 7) castling &= ~1;
    if (from === 56 || to === 56) castling &= ~8;
    if (from === 63 || to === 63) castling &= ~4;

    ep = (flags & 1) ? ((from + to) >> 1) : -1;
    halfmove = (piece === 1 || capPiece !== 0) ? 0 : halfmove + 1;

    hashHi = hi ^ Z_CASTLE_HI[castling] ^ Z_EP_HI[ep + 1];
    hashLo = lo ^ Z_CASTLE_LO[castling] ^ Z_EP_LO[ep + 1];
    side = -us;

    const myKingSq = us === 1 ? wk : bk;
    if (wasInCheck || piece === 6) {
      if (isSquareAttacked(myKingSq, -us)) {
        unmakeMove(m, ply);
        return false;
      }
    } else {
      const kIdx = (from << 6) | myKingSq;
      const lt = LINE_TYPE[kIdx];
      if (lt !== 0) {
        const oppNpLo = us === 1 ? bNonPawnLo : wNonPawnLo;
        const oppNpHi = us === 1 ? bNonPawnHi : wNonPawnHi;
        const rayHasSlider = lt === 1
          ? ((DIAG_MASK_LO[myKingSq] & oppNpLo) !== 0 || (DIAG_MASK_HI[myKingSq] & oppNpHi) !== 0)
          : ((ORTH_MASK_LO[myKingSq] & oppNpLo) !== 0 || (ORTH_MASK_HI[myKingSq] & oppNpHi) !== 0);
        if (rayHasSlider) {
          const allOccLo = wOccLo | bOccLo;
          const allOccHi = wOccHi | bOccHi;
          if ((allOccLo & BETWEEN_LO[kIdx]) === 0 && (allOccHi & BETWEEN_HI[kIdx]) === 0) {
            if (isSquareAttacked(myKingSq, -us)) {
              unmakeMove(m, ply);
              return false;
            }
          }
        }
      }
    }
    return true;
  }

  function unmakeSpecialMove(from, to, piece, promo, flags, us, capPiece, fromBit, toBit) {
    if (us === 1) {
      if (promo) {
        pieceCnt[1] += 1;
        pieceCnt[promo] -= 1;
        if (from < 32) wPawnsLo |= fromBit; else wPawnsHi |= fromBit;
        if (to < 32) wNonPawnLo &= ~toBit; else wNonPawnHi &= ~toBit;
      } else if (piece === 1) {
        if (from < 32) wPawnsLo |= fromBit; else wPawnsHi |= fromBit;
        if (to < 32) wPawnsLo &= ~toBit; else wPawnsHi &= ~toBit;
      } else if (piece < 6) {
        if (from < 32) wNonPawnLo |= fromBit; else wNonPawnHi |= fromBit;
        if (to < 32) wNonPawnLo &= ~toBit; else wNonPawnHi &= ~toBit;
      }
    } else {
      if (promo) {
        pieceCnt[8] += 1;
        pieceCnt[7 + promo] -= 1;
        if (from < 32) bPawnsLo |= fromBit; else bPawnsHi |= fromBit;
        if (to < 32) bNonPawnLo &= ~toBit; else bNonPawnHi &= ~toBit;
      } else if (piece === 1) {
        if (from < 32) bPawnsLo |= fromBit; else bPawnsHi |= fromBit;
        if (to < 32) bPawnsLo &= ~toBit; else bPawnsHi &= ~toBit;
      } else if (piece < 6) {
        if (from < 32) bNonPawnLo |= fromBit; else bNonPawnHi |= fromBit;
        if (to < 32) bNonPawnLo &= ~toBit; else bNonPawnHi &= ~toBit;
      }
    }

    if (flags & 2) {
      board[to] = 0;
      const epCapSq = to + (us === 1 ? -8 : 8);
      board[epCapSq] = capPiece;
      const epBit = epCapSq < 32 ? (1 << epCapSq) : (1 << (epCapSq - 32));
      if (us === 1) {
        pieceCnt[8] += 1;
        if (epCapSq < 32) { bOccLo |= epBit; bPawnsLo |= epBit; }
        else { bOccHi |= epBit; bPawnsHi |= epBit; }
      } else {
        pieceCnt[1] += 1;
        if (epCapSq < 32) { wOccLo |= epBit; wPawnsLo |= epBit; }
        else { wOccHi |= epBit; wPawnsHi |= epBit; }
      }
    } else {
      board[to] = capPiece;
      if (capPiece) {
        if (us === 1) {
          const ct = -capPiece;
          pieceCnt[7 + ct] += 1;
          if (to < 32) bOccLo |= toBit; else bOccHi |= toBit;
          if (ct === 1) { if (to < 32) bPawnsLo |= toBit; else bPawnsHi |= toBit; }
          else if (ct < 6) { if (to < 32) bNonPawnLo |= toBit; else bNonPawnHi |= toBit; }
        } else {
          const ct = capPiece;
          pieceCnt[ct] += 1;
          if (to < 32) wOccLo |= toBit; else wOccHi |= toBit;
          if (ct === 1) { if (to < 32) wPawnsLo |= toBit; else wPawnsHi |= toBit; }
          else if (ct < 6) { if (to < 32) wNonPawnLo |= toBit; else wNonPawnHi |= toBit; }
        }
      }
    }

    if (flags & 12) {
      const isK = (flags & 4) !== 0;
      const rf = us === 1 ? (isK ? 7 : 0) : (isK ? 63 : 56);
      const rt = us === 1 ? (isK ? 5 : 3) : (isK ? 61 : 59);
      board[rf] = board[rt];
      board[rt] = 0;
      const rfBit = rf < 32 ? (1 << rf) : (1 << (rf - 32));
      const rtBit = rt < 32 ? (1 << rt) : (1 << (rt - 32));
      if (us === 1) {
        wOccLo = (wOccLo & ~rtBit) | rfBit;
        wNonPawnLo = (wNonPawnLo & ~rtBit) | rfBit;
      } else {
        bOccHi = (bOccHi & ~rtBit) | rfBit;
        bNonPawnHi = (bNonPawnHi & ~rtBit) | rfBit;
      }
    }
  }

  function unmakeMove(m, ply) {
    const from = m & 63;
    const to = (m >>> 6) & 63;
    const piece = (m >>> 12) & 7;
    const promo = (m >>> 18) & 7;
    const flags = (m >>> 21) & 15;
    const us = -side;

    side = us;
    const packedState = undoState[ply];
    castling = packedState & 15;
    ep = ((packedState >>> 4) & 127) - 1;
    wk = (packedState >>> 11) & 63;
    bk = (packedState >>> 17) & 63;
    halfmove = undoHalf[ply];
    hashHi = undoHashHi[ply];
    hashLo = undoHashLo[ply];
    incMg = undoMg[ply];
    incEg = undoEg[ply];
    const packedPh = undoPhases[ply];
    incPhase = packedPh & 255;
    incWPhase = (packedPh >>> 8) & 255;
    incBPhase = (packedPh >>> 16) & 255;
    incWRawMat = undoWRaw[ply];
    incBRawMat = undoBRaw[ply];
    pawnHashHi = undoPawnHi[ply];
    pawnHashLo = undoPawnLo[ply];

    const capPiece = undoCap[ply];
    board[from] = us * piece;

    const fromBit = from < 32 ? (1 << from) : (1 << (from - 32));
    const toBit = to < 32 ? (1 << to) : (1 << (to - 32));

    if (us === 1) {
      if (from < 32) wOccLo |= fromBit; else wOccHi |= fromBit;
      if (to < 32) wOccLo &= ~toBit; else wOccHi &= ~toBit;
    } else {
      if (from < 32) bOccLo |= fromBit; else bOccHi |= fromBit;
      if (to < 32) bOccLo &= ~toBit; else bOccHi &= ~toBit;
    }

    if (promo !== 0 || (flags & 14) !== 0) {
      unmakeSpecialMove(from, to, piece, promo, flags, us, capPiece, fromBit, toBit);
      return;
    }

    board[to] = capPiece;
    if (us === 1) {
      if (piece === 1) {
        if (from < 32) wPawnsLo |= fromBit; else wPawnsHi |= fromBit;
        if (to < 32) wPawnsLo &= ~toBit; else wPawnsHi &= ~toBit;
      } else if (piece < 6) {
        if (from < 32) wNonPawnLo |= fromBit; else wNonPawnHi |= fromBit;
        if (to < 32) wNonPawnLo &= ~toBit; else wNonPawnHi &= ~toBit;
      }
      if (capPiece !== 0) {
        const ct = -capPiece;
        pieceCnt[7 + ct] += 1;
        if (to < 32) bOccLo |= toBit; else bOccHi |= toBit;
        if (ct === 1) { if (to < 32) bPawnsLo |= toBit; else bPawnsHi |= toBit; }
        else if (ct < 6) { if (to < 32) bNonPawnLo |= toBit; else bNonPawnHi |= toBit; }
      }
    } else {
      if (piece === 1) {
        if (from < 32) bPawnsLo |= fromBit; else bPawnsHi |= fromBit;
        if (to < 32) bPawnsLo &= ~toBit; else bPawnsHi &= ~toBit;
      } else if (piece < 6) {
        if (from < 32) bNonPawnLo |= fromBit; else bNonPawnHi |= fromBit;
        if (to < 32) bNonPawnLo &= ~toBit; else bNonPawnHi &= ~toBit;
      }
      if (capPiece !== 0) {
        const ct = capPiece;
        pieceCnt[ct] += 1;
        if (to < 32) wOccLo |= toBit; else wOccHi |= toBit;
        if (ct === 1) { if (to < 32) wPawnsLo |= toBit; else wPawnsHi |= toBit; }
        else if (ct < 6) { if (to < 32) wNonPawnLo |= toBit; else wNonPawnHi |= toBit; }
      }
    }
  }

  function makeNullMove(ply) {
    undoState[ply] = ep;
    undoHalf[ply] = halfmove;
    undoHashHi[ply] = hashHi;
    undoHashLo[ply] = hashLo;
    const hi = hashHi ^ Z_EP_HI[ep + 1] ^ Z_SIDE_HI;
    const lo = hashLo ^ Z_EP_LO[ep + 1] ^ Z_SIDE_LO;
    ep = -1;
    halfmove += 1;
    hashHi = hi ^ Z_EP_HI[0];
    hashLo = lo ^ Z_EP_LO[0];
    side = -side;
  }

  function unmakeNullMove(ply) {
    side = -side;
    ep = undoState[ply];
    halfmove = undoHalf[ply];
    hashHi = undoHashHi[ply];
    hashLo = undoHashLo[ply];
  }

  // Static Exchange Evaluation (SEE) for capture ordering & losing-capture pruning in QSearch.
  const seeGain = new Int32Array(32);
  const seeRemovedSq = new Int8Array(32);
  const seeRemovedPiece = new Int8Array(32);
  function seeCapture(m) {
    const from = m & 63;
    const to = (m >>> 6) & 63;
    const piece = (m >>> 12) & 7;
    const cap = (m >>> 15) & 7;
    const promo = (m >>> 18) & 7;

    let value = cap ? SEE_VAL[cap] : 0;
    if (promo) value += SEE_VAL[promo] - SEE_VAL[1];
    if (!cap && !promo) return 0;

    // Fast path: if victim >= attacker, capture is winning/equal unless promotion sacrifice
    const attackerVal = promo ? SEE_VAL[promo] : SEE_VAL[piece];
    if (value >= attackerVal) return value;

    let remCount = 0;

    seeGain[0] = value;
    let d = 0;
    let curSide = -side;
    let curVal = attackerVal;
    seeRemovedSq[remCount] = from;
    seeRemovedPiece[remCount] = board[from];
    board[from] = 0;
    remCount += 1;

    const tf = to & 7;
    const tr = to >> 3;

    while (d < 30) {
      // Find least valuable attacker of `to` by `curSide`
      let bestSq = -1;
      let bestType = 7;

      // 1. Pawn
      const pRank = tr - curSide;
      if (pRank >= 0 && pRank < 8) {
        const base = pRank << 3;
        if (tf > 0 && board[base + tf - 1] === curSide) {
          bestSq = base + tf - 1;
          bestType = 1;
        } else if (tf < 7 && board[base + tf + 1] === curSide) {
          bestSq = base + tf + 1;
          bestType = 1;
        }
      }

      // 2. Knight (bitboard check)
      if (bestType > 2) {
        const kn = curSide * 2;
        const npLo = curSide === 1 ? wNonPawnLo : bNonPawnLo;
        const npHi = curSide === 1 ? wNonPawnHi : bNonPawnHi;
        let kLo = KNIGHT_ATTACK_LO[to] & npLo;
        while (kLo !== 0) {
          const lsb = kLo & -kLo;
          kLo ^= lsb;
          const sq = 31 - Math.clz32(lsb);
          if (board[sq] === kn) { bestSq = sq; bestType = 2; break; }
        }
        if (bestType > 2) {
          let kHi = KNIGHT_ATTACK_HI[to] & npHi;
          while (kHi !== 0) {
            const lsb = kHi & -kHi;
            kHi ^= lsb;
            const sq = 63 - Math.clz32(lsb);
            if (board[sq] === kn) { bestSq = sq; bestType = 2; break; }
          }
        }
      }

      // 3-5. Diagonal & Orthogonal Sliders + King (bitboard-filtered rays)
      if (bestType > 3) {
        const bs = curSide * 3;
        const rs = curSide * 4;
        const qs = curSide * 5;
        const npLo = curSide === 1 ? wNonPawnLo : bNonPawnLo;
        const npHi = curSide === 1 ? wNonPawnHi : bNonPawnHi;
        const diagHit = ((DIAG_MASK_LO[to] & npLo) !== 0 || (DIAG_MASK_HI[to] & npHi) !== 0);
        const orthHit = ((ORTH_MASK_LO[to] & npLo) !== 0 || (ORTH_MASK_HI[to] & npHi) !== 0);
        if (diagHit) {
          for (let dir = 0; dir < 4; dir += 1) {
            const rIdx = dir * 64 + to;
            if ((RAY_LO[rIdx] & npLo) === 0 && (RAY_HI[rIdx] & npHi) === 0) continue;
            const df = ALL_DF[dir];
            const dr = ALL_DR[dir];
            let f = tf + df;
            let r = tr + dr;
            while (f >= 0 && f < 8 && r >= 0 && r < 8) {
              const sq = (r << 3) | f;
              const p = board[sq];
              if (p) {
                if (p === bs && 3 < bestType) { bestSq = sq; bestType = 3; }
                else if (p === qs && 5 < bestType) { bestSq = sq; bestType = 5; }
                break;
              }
              f += df;
              r += dr;
            }
          }
        }
        if (bestType > 4 && orthHit) {
          for (let dir = 4; dir < 8; dir += 1) {
            const rIdx = dir * 64 + to;
            if ((RAY_LO[rIdx] & npLo) === 0 && (RAY_HI[rIdx] & npHi) === 0) continue;
            const df = ALL_DF[dir];
            const dr = ALL_DR[dir];
            let f = tf + df;
            let r = tr + dr;
            while (f >= 0 && f < 8 && r >= 0 && r < 8) {
              const sq = (r << 3) | f;
              const p = board[sq];
              if (p) {
                if (p === rs && 4 < bestType) { bestSq = sq; bestType = 4; }
                else if (p === qs && 5 < bestType) { bestSq = sq; bestType = 5; }
                break;
              }
              f += df;
              r += dr;
            }
          }
        }
        if (bestType === 7) {
          const oppK = curSide === 1 ? wk : bk;
          const kdf = (oppK & 7) - tf;
          const kdr = (oppK >> 3) - tr;
          if (kdf >= -1 && kdf <= 1 && kdr >= -1 && kdr <= 1 && board[oppK] === curSide * 6) {
            bestSq = oppK;
            bestType = 6;
          }
        }
      }

      if (bestSq < 0) break;

      d += 1;
      seeGain[d] = curVal - seeGain[d - 1];
      if (Math.max(-seeGain[d - 1], seeGain[d]) < 0) break;
      curVal = SEE_VAL[bestType];
      seeRemovedSq[remCount] = bestSq;
      seeRemovedPiece[remCount] = board[bestSq];
      board[bestSq] = 0;
      remCount += 1;
      curSide = -curSide;
    }

    while (remCount > 0) {
      remCount -= 1;
      board[seeRemovedSq[remCount]] = seeRemovedPiece[remCount];
    }

    while (d > 0) {
      seeGain[d - 1] = -Math.max(-seeGain[d - 1], seeGain[d]);
      d -= 1;
    }
    return seeGain[0];
  }

  // Scratch arrays for evaluate() (module-level, zero allocation)
  const evalWPawnSqs = new Int8Array(8);
  const evalBPawnSqs = new Int8Array(8);
  const evalWPieceSqs = new Int8Array(16);
  const evalWPieceTypes = new Int8Array(16);
  const evalBPieceSqs = new Int8Array(16);
  const evalBPieceTypes = new Int8Array(16);

  function evaluateMopup(wmc, bmc, bpc, bPhase, wRawMat, bRawMat) {
    const winner = (bPhase === 0 && bpc === 0) ? 1 : -1;
    const winKing = winner > 0 ? wk : bk;
    const loseKing = winner > 0 ? bk : wk;
    const wf = winKing & 7;
    const wr = winKing >> 3;
    const lf = loseKing & 7;
    const lr = loseKing >> 3;

    const edge = Math.max(Math.abs(2 * lf - 7), Math.abs(2 * lr - 7));
    const corner = Math.abs(2 * lf - 7) + Math.abs(2 * lr - 7);
    const kingMan = Math.abs(wf - lf) + Math.abs(wr - lr);
    const kingCheb = Math.max(Math.abs(wf - lf), Math.abs(wr - lr));

    let mop = edge * 42 + corner * 26 + (14 - kingMan) * 26 + (7 - kingCheb) * 22;

    const winList = winner > 0 ? evalWPieceSqs : evalBPieceSqs;
    const winTypes = winner > 0 ? evalWPieceTypes : evalBPieceTypes;
    const winCount = winner > 0 ? wmc : bmc;
    let hasHeavy = false;
    let bishopSq = -1;
    let hasKnight = false;

    for (let i = 0; i < winCount; i += 1) {
      const pt = winTypes[i];
      const psq = winList[i];
      if (pt === 4 || pt === 5) {
        hasHeavy = true;
        const pf = psq & 7;
        const pr = psq >> 3;
        const bw = pf > lf ? pf : (pf < lf ? 7 - pf : 8);
        const bh = pr > lr ? pr : (pr < lr ? 7 - pr : 8);
        mop += (64 - bw * bh) * (pt === 4 ? 7 : 5);
        const pKingDist = Math.max(Math.abs(pf - lf), Math.abs(pr - lr));
        if (pKingDist === 1 && kingCheb > 2) mop -= 35;
      } else if (pt === 3) {
        bishopSq = psq;
      } else if (pt === 2) {
        hasKnight = true;
      }
    }

    if (kingCheb === 2 && (wf === lf || wr === lr)) mop += 38;

    if (!hasHeavy && bishopSq >= 0 && hasKnight && winCount === 2) {
      const bColor = ((bishopSq & 7) + (bishopSq >> 3)) & 1;
      const matchingCornerDist = bColor === 0
        ? Math.min(lf + lr, (7 - lf) + (7 - lr))
        : Math.min(lf + (7 - lr), (7 - lf) + lr);
      mop += (14 - matchingCornerDist) * 45;
    }

    let pBitsLo = winner > 0 ? wPawnsLo : bPawnsLo;
    let pBitsHi = winner > 0 ? wPawnsHi : bPawnsHi;
    while (pBitsLo !== 0) {
      const lsb = pBitsLo & -pBitsLo;
      pBitsLo ^= lsb;
      const sq = 31 - Math.clz32(lsb);
      const r = winner > 0 ? (sq >> 3) : 7 - (sq >> 3);
      mop += r * r * 12;
    }
    while (pBitsHi !== 0) {
      const lsb = pBitsHi & -pBitsHi;
      pBitsHi ^= lsb;
      const sq = 63 - Math.clz32(lsb);
      const r = winner > 0 ? (sq >> 3) : 7 - (sq >> 3);
      mop += r * r * 12;
    }

    const totalScore = winner * (Math.abs(wRawMat - bRawMat) + 500 + mop);
    return totalScore * side + 8;
  }

  function evaluatePawnStruct(pIdx, wPawnAttacksLo, wPawnAttacksHi, bPawnAttacksLo, bPawnAttacksHi) {
    let pMg = 0;
    let pEg = 0;
    let wi = 0;
    let bi = 0;
    let wFilesPacked = 0;
    let bFilesPacked = 0;
    let wPassHiRankLo = 0;
    let wPassHiRankHi = 0;
    let bPassHiRankLo = 0;
    let bPassHiRankHi = 0;

    let tmpLo = wPawnsLo;
    let tmpHi = wPawnsHi;
    while (tmpLo !== 0) {
      const lsb = tmpLo & -tmpLo;
      tmpLo ^= lsb;
      const sq = 31 - Math.clz32(lsb);
      evalWPawnSqs[wi++] = sq;
      wFilesPacked += 1 << ((sq & 7) << 2);
    }
    while (tmpHi !== 0) {
      const lsb = tmpHi & -tmpHi;
      tmpHi ^= lsb;
      const sq = 63 - Math.clz32(lsb);
      evalWPawnSqs[wi++] = sq;
      wFilesPacked += 1 << ((sq & 7) << 2);
    }
    tmpLo = bPawnsLo;
    tmpHi = bPawnsHi;
    while (tmpLo !== 0) {
      const lsb = tmpLo & -tmpLo;
      tmpLo ^= lsb;
      const sq = 31 - Math.clz32(lsb);
      evalBPawnSqs[bi++] = sq;
      bFilesPacked += 1 << ((sq & 7) << 2);
    }
    while (tmpHi !== 0) {
      const lsb = tmpHi & -tmpHi;
      tmpHi ^= lsb;
      const sq = 63 - Math.clz32(lsb);
      evalBPawnSqs[bi++] = sq;
      bFilesPacked += 1 << ((sq & 7) << 2);
    }

    for (let i = 0; i < wi; i += 1) {
      const sq = evalWPawnSqs[i];
      const f = sq & 7;
      const r = sq >> 3;
      if (((wFilesPacked >>> (f << 2)) & 15) > 1) { pMg -= 12; pEg -= 16; }
      const adjMaskLo = ADJ_FILE_LO[f];
      const adjMaskHi = ADJ_FILE_HI[f];
      if ((wPawnsLo & adjMaskLo) === 0 && (wPawnsHi & adjMaskHi) === 0) {
        pMg -= 11;
        pEg -= 15;
      } else {
        const defended = sq < 32 ? (wPawnAttacksLo & (1 << sq)) !== 0 : (wPawnAttacksHi & (1 << (sq - 32))) !== 0;
        if (defended) { pMg += 6; pEg += 8; }
        else {
          const phalanx = (f > 0 && board[sq - 1] === 1) || (f < 7 && board[sq + 1] === 1);
          if (phalanx) { pMg += 5; pEg += 6; }
          else if (((bFilesPacked >>> (f << 2)) & 15) === 0 || (sq + 8 < 64 && board[sq + 8] !== -1)) {
            const stopSq = sq + 8;
            const stopAttacked = stopSq < 32 ? (bPawnAttacksLo & (1 << stopSq)) !== 0 : (bPawnAttacksHi & (1 << (stopSq - 32))) !== 0;
            if (stopAttacked) {
              let behindSupport = false;
              for (let rr = 1; rr <= r; rr += 1) {
                if ((f > 0 && board[(rr << 3) | (f - 1)] === 1) || (f < 7 && board[(rr << 3) | (f + 1)] === 1)) {
                  behindSupport = true;
                  break;
                }
              }
              if (!behindSupport) { pMg -= 7; pEg -= 9; }
            }
          }
        }
      }

      if ((bPawnsLo & PASSED_W_LO[sq]) === 0 && (bPawnsHi & PASSED_W_HI[sq]) === 0) {
        pMg += PASSED_MG[r];
        pEg += PASSED_EG[r];
        if (r >= 4) {
          if (sq < 32) wPassHiRankLo |= 1 << sq; else wPassHiRankHi |= 1 << (sq - 32);
        }
        const protectedPasser = sq < 32 ? (wPawnAttacksLo & (1 << sq)) !== 0 : (wPawnAttacksHi & (1 << (sq - 32))) !== 0;
        if (protectedPasser) { pMg += 10; pEg += 18; }
      }
    }

    for (let i = 0; i < bi; i += 1) {
      const sq = evalBPawnSqs[i];
      const f = sq & 7;
      const r = 7 - (sq >> 3);
      if (((bFilesPacked >>> (f << 2)) & 15) > 1) { pMg += 12; pEg += 16; }
      const adjMaskLo = ADJ_FILE_LO[f];
      const adjMaskHi = ADJ_FILE_HI[f];
      if ((bPawnsLo & adjMaskLo) === 0 && (bPawnsHi & adjMaskHi) === 0) {
        pMg += 11;
        pEg += 15;
      } else {
        const defended = sq < 32 ? (bPawnAttacksLo & (1 << sq)) !== 0 : (bPawnAttacksHi & (1 << (sq - 32))) !== 0;
        if (defended) { pMg -= 6; pEg -= 8; }
        else {
          const phalanx = (f > 0 && board[sq - 1] === -1) || (f < 7 && board[sq + 1] === -1);
          if (phalanx) { pMg -= 5; pEg -= 6; }
          else if (((wFilesPacked >>> (f << 2)) & 15) === 0 || (sq - 8 >= 0 && board[sq - 8] !== 1)) {
            const stopSq = sq - 8;
            const stopAttacked = stopSq < 32 ? (wPawnAttacksLo & (1 << stopSq)) !== 0 : (wPawnAttacksHi & (1 << (stopSq - 32))) !== 0;
            if (stopAttacked) {
              const absR = sq >> 3;
              let behindSupport = false;
              for (let rr = 6; rr >= absR; rr -= 1) {
                if ((f > 0 && board[(rr << 3) | (f - 1)] === -1) || (f < 7 && board[(rr << 3) | (f + 1)] === -1)) {
                  behindSupport = true;
                  break;
                }
              }
              if (!behindSupport) { pMg += 7; pEg += 9; }
            }
          }
        }
      }

      if ((wPawnsLo & PASSED_B_LO[sq]) === 0 && (wPawnsHi & PASSED_B_HI[sq]) === 0) {
        pMg -= PASSED_MG[r];
        pEg -= PASSED_EG[r];
        if (r >= 4) {
          if (sq < 32) bPassHiRankLo |= 1 << sq; else bPassHiRankHi |= 1 << (sq - 32);
        }
        const protectedPasser = sq < 32 ? (bPawnAttacksLo & (1 << sq)) !== 0 : (bPawnAttacksHi & (1 << (sq - 32))) !== 0;
        if (protectedPasser) { pMg -= 10; pEg -= 18; }
      }
    }

    pawnTTKeyHi[pIdx] = pawnHashHi;
    pawnTTKeyLo[pIdx] = pawnHashLo;
    pawnTTMg[pIdx] = pMg;
    pawnTTEg[pIdx] = pEg;
    pawnTTWFiles[pIdx] = wFilesPacked;
    pawnTTBFiles[pIdx] = bFilesPacked;
    pawnTTWPassHiRankLo[pIdx] = wPassHiRankLo;
    pawnTTWPassHiRankHi[pIdx] = wPassHiRankHi;
    pawnTTBPassHiRankLo[pIdx] = bPassHiRankLo;
    pawnTTBPassHiRankHi[pIdx] = bPassHiRankHi;
    pawnTTValid[pIdx] = 1;
  }

  let evalResMg = 0;
  let evalResEg = 0;

  function evaluatePins(wmc, bmc, wQueenSq, bQueenSq, wPawnAttacksLo, wPawnAttacksHi, bPawnAttacksLo, bPawnAttacksHi) {
    let mg = 0;
    let eg = 0;
    let pinnedLo = 0;
    let pinnedHi = 0;
    const wkf0 = wk;
    const bkf0 = bk;
    const allOccLo = wOccLo | bOccLo;
    const allOccHi = wOccHi | bOccHi;

    const wKingRayHit = ((DIAG_MASK_LO[wkf0] | ORTH_MASK_LO[wkf0]) & bNonPawnLo) !== 0
      || ((DIAG_MASK_HI[wkf0] | ORTH_MASK_HI[wkf0]) & bNonPawnHi) !== 0;
    const wQueenRayHit = wQueenSq >= 0 && (((DIAG_MASK_LO[wQueenSq] | ORTH_MASK_LO[wQueenSq]) & bNonPawnLo) !== 0
      || ((DIAG_MASK_HI[wQueenSq] | ORTH_MASK_HI[wQueenSq]) & bNonPawnHi) !== 0);

    if (bmc > 0 && (wKingRayHit || wQueenRayHit)) {
      for (let i = 0; i < bmc; i += 1) {
        const pt = evalBPieceTypes[i];
        if (pt < 3) continue;
        const psq = evalBPieceSqs[i];

        if (wKingRayHit) {
          const kIdx = (psq << 6) | wkf0;
          const kLt = LINE_TYPE[kIdx];
          if ((pt === 5 && kLt !== 0) || (pt === 3 && kLt === 1) || (pt === 4 && kLt === 2)) {
            const bLo = allOccLo & BETWEEN_LO[kIdx];
            const bHi = allOccHi & BETWEEN_HI[kIdx];
            let blockerSq = -1;
            if (bLo !== 0 && bHi === 0 && (bLo & (bLo - 1)) === 0) blockerSq = 31 - Math.clz32(bLo);
            else if (bLo === 0 && bHi !== 0 && (bHi & (bHi - 1)) === 0) blockerSq = 63 - Math.clz32(bHi);
            if (blockerSq >= 0 && board[blockerSq] > 0) {
              if (blockerSq < 32) pinnedLo |= 1 << blockerSq; else pinnedHi |= 1 << (blockerSq - 32);
              const bpt = board[blockerSq];
              const absPen = bpt === 1 ? 14 : bpt === 2 ? 32 : bpt === 3 ? 30 : bpt === 4 ? 48 : 24;
              mg -= absPen;
              eg -= absPen;
              const pawnHit = blockerSq < 32
                ? (bPawnAttacksLo & (1 << blockerSq)) !== 0
                : (bPawnAttacksHi & (1 << (blockerSq - 32))) !== 0;
              if (pawnHit && bpt > 1) { mg -= 42; eg -= 38; }
            }
          }
        }

        if (wQueenRayHit) {
          const qIdx = (psq << 6) | wQueenSq;
          const qLt = LINE_TYPE[qIdx];
          if ((pt === 5 && qLt !== 0) || (pt === 3 && qLt === 1) || (pt === 4 && qLt === 2)) {
            const bLo = allOccLo & BETWEEN_LO[qIdx];
            const bHi = allOccHi & BETWEEN_HI[qIdx];
            let blockerSq = -1;
            if (bLo !== 0 && bHi === 0 && (bLo & (bLo - 1)) === 0) blockerSq = 31 - Math.clz32(bLo);
            else if (bLo === 0 && bHi !== 0 && (bHi & (bHi - 1)) === 0) blockerSq = 63 - Math.clz32(bHi);
            if (blockerSq >= 0 && board[blockerSq] > 0) {
              const already = blockerSq < 32 ? (pinnedLo & (1 << blockerSq)) !== 0 : (pinnedHi & (1 << (blockerSq - 32))) !== 0;
              if (!already) {
                if (blockerSq < 32) pinnedLo |= 1 << blockerSq; else pinnedHi |= 1 << (blockerSq - 32);
                mg -= 22;
                eg -= 18;
              }
            }
          }
        }
      }
    }

    const bKingRayHit = ((DIAG_MASK_LO[bkf0] | ORTH_MASK_LO[bkf0]) & wNonPawnLo) !== 0
      || ((DIAG_MASK_HI[bkf0] | ORTH_MASK_HI[bkf0]) & wNonPawnHi) !== 0;
    const bQueenRayHit = bQueenSq >= 0 && (((DIAG_MASK_LO[bQueenSq] | ORTH_MASK_LO[bQueenSq]) & wNonPawnLo) !== 0
      || ((DIAG_MASK_HI[bQueenSq] | ORTH_MASK_HI[bQueenSq]) & wNonPawnHi) !== 0);

    if (wmc > 0 && (bKingRayHit || bQueenRayHit)) {
      for (let i = 0; i < wmc; i += 1) {
        const pt = evalWPieceTypes[i];
        if (pt < 3) continue;
        const psq = evalWPieceSqs[i];

        if (bKingRayHit) {
          const kIdx = (psq << 6) | bkf0;
          const kLt = LINE_TYPE[kIdx];
          if ((pt === 5 && kLt !== 0) || (pt === 3 && kLt === 1) || (pt === 4 && kLt === 2)) {
            const bLo = allOccLo & BETWEEN_LO[kIdx];
            const bHi = allOccHi & BETWEEN_HI[kIdx];
            let blockerSq = -1;
            if (bLo !== 0 && bHi === 0 && (bLo & (bLo - 1)) === 0) blockerSq = 31 - Math.clz32(bLo);
            else if (bLo === 0 && bHi !== 0 && (bHi & (bHi - 1)) === 0) blockerSq = 63 - Math.clz32(bHi);
            if (blockerSq >= 0 && board[blockerSq] < 0) {
              if (blockerSq < 32) pinnedLo |= 1 << blockerSq; else pinnedHi |= 1 << (blockerSq - 32);
              const bpt = -board[blockerSq];
              const absPen = bpt === 1 ? 14 : bpt === 2 ? 32 : bpt === 3 ? 30 : bpt === 4 ? 48 : 24;
              mg += absPen;
              eg += absPen;
              const pawnHit = blockerSq < 32
                ? (wPawnAttacksLo & (1 << blockerSq)) !== 0
                : (wPawnAttacksHi & (1 << (blockerSq - 32))) !== 0;
              if (pawnHit && bpt > 1) { mg += 42; eg += 38; }
            }
          }
        }

        if (bQueenRayHit) {
          const qIdx = (psq << 6) | bQueenSq;
          const qLt = LINE_TYPE[qIdx];
          if ((pt === 5 && qLt !== 0) || (pt === 3 && qLt === 1) || (pt === 4 && qLt === 2)) {
            const bLo = allOccLo & BETWEEN_LO[qIdx];
            const bHi = allOccHi & BETWEEN_HI[qIdx];
            let blockerSq = -1;
            if (bLo !== 0 && bHi === 0 && (bLo & (bLo - 1)) === 0) blockerSq = 31 - Math.clz32(bLo);
            else if (bLo === 0 && bHi !== 0 && (bHi & (bHi - 1)) === 0) blockerSq = 63 - Math.clz32(bHi);
            if (blockerSq >= 0 && board[blockerSq] < 0) {
              const already = blockerSq < 32 ? (pinnedLo & (1 << blockerSq)) !== 0 : (pinnedHi & (1 << (blockerSq - 32))) !== 0;
              if (!already) {
                if (blockerSq < 32) pinnedLo |= 1 << blockerSq; else pinnedHi |= 1 << (blockerSq - 32);
                mg += 22;
                eg += 18;
              }
            }
          }
        }
      }
    }
    evalResMg = mg;
    evalResEg = eg;
  }

  let mobAttLo = 0;
  let mobAttHi = 0;

  function computeSliderMobAttacks(sq, dStart, dEnd, allOccLo, allOccHi) {
    let aLo = 0;
    let aHi = 0;
    for (let d = dStart; d < dEnd; d += 1) {
      const rOff = (d << 6) + sq;
      const rLo = RAY_LO[rOff];
      const rHi = RAY_HI[rOff];
      const bLo = allOccLo & rLo;
      const bHi = allOccHi & rHi;
      if ((d & 1) === 0) {
        if (bLo !== 0) {
          const bs = (d << 6) + (31 - Math.clz32(bLo & -bLo));
          aLo |= rLo ^ RAY_LO[bs];
          aHi |= rHi ^ RAY_HI[bs];
        } else if (bHi !== 0) {
          const bs = (d << 6) + (63 - Math.clz32(bHi & -bHi));
          aLo |= rLo ^ RAY_LO[bs];
          aHi |= rHi ^ RAY_HI[bs];
        } else {
          aLo |= rLo;
          aHi |= rHi;
        }
      } else {
        if (bHi !== 0) {
          const bs = (d << 6) + (63 - Math.clz32(bHi));
          aLo |= rLo ^ RAY_LO[bs];
          aHi |= rHi ^ RAY_HI[bs];
        } else if (bLo !== 0) {
          const bs = (d << 6) + (31 - Math.clz32(bLo));
          aLo |= rLo ^ RAY_LO[bs];
          aHi |= rHi ^ RAY_HI[bs];
        } else {
          aLo |= rLo;
          aHi |= rHi;
        }
      }
    }
    mobAttLo = aLo;
    mobAttHi = aHi;
  }

  function evaluateMobility(wmc, bmc, wFilesPacked, bFilesPacked, wPawnAttacksLo, wPawnAttacksHi, bPawnAttacksLo, bPawnAttacksHi) {
    let mg = 0;
    let eg = 0;
    const allOccLo = wOccLo | bOccLo;
    const allOccHi = wOccHi | bOccHi;

    for (let i = 0; i < wmc; i += 1) {
      const sq = evalWPieceSqs[i];
      const t = evalWPieceTypes[i];
      if (t === 5) continue;
      const f = sq & 7;
      const r = sq >> 3;

      if (t === 2) {
        if (r >= 3 && r <= 5 && f >= 1 && f <= 6) {
          const sup = sq < 32 ? (wPawnAttacksLo & (1 << sq)) !== 0 : (wPawnAttacksHi & (1 << (sq - 32))) !== 0;
          if (sup) {
            let bPawnThreat = false;
            for (let rr = r + 1; rr <= 6; rr += 1) {
              if ((f > 0 && board[(rr << 3) | (f - 1)] === -1) || (f < 7 && board[(rr << 3) | (f + 1)] === -1)) {
                bPawnThreat = true;
                break;
              }
            }
            if (!bPawnThreat) { mg += 18; eg += 12; }
          }
        }
        const mob = popcount32(KNIGHT_ATTACK_LO[sq] & ~bPawnAttacksLo) + popcount32(KNIGHT_ATTACK_HI[sq] & ~bPawnAttacksHi);
        const bonus = (mob - 3) * 4;
        mg += bonus;
        eg += bonus;
      } else if (t === 3) {
        computeSliderMobAttacks(sq, 0, 4, allOccLo, allOccHi);
        const attLo = mobAttLo & ~wOccLo;
        const attHi = mobAttHi & ~wOccHi;
        if ((attLo === 0 && (attHi & (attHi - 1)) === 0) || (attHi === 0 && (attLo & (attLo - 1)) === 0)) {
          mg -= 22; eg -= 16;
        }
        const mob = popcount32(attLo & ~bPawnAttacksLo) + popcount32(attHi & ~bPawnAttacksHi);
        const bonus = (mob - 5) * 4;
        mg += bonus;
        eg += bonus;
      } else if (t === 4) {
        if (((wFilesPacked >>> (f << 2)) & 15) === 0) {
          if (((bFilesPacked >>> (f << 2)) & 15) === 0) { mg += 28; eg += 16; }
          else { mg += 15; eg += 10; }
        }
        if (r === 6) { mg += 22; eg += 20; }
        computeSliderMobAttacks(sq, 4, 8, allOccLo, allOccHi);
        const mob = popcount32(mobAttLo & ~wOccLo) + popcount32(mobAttHi & ~wOccHi);
        mg += (mob - 5) * 2;
        eg += (mob - 5) * 3;
      }
    }

    for (let i = 0; i < bmc; i += 1) {
      const sq = evalBPieceSqs[i];
      const t = evalBPieceTypes[i];
      if (t === 5) continue;
      const f = sq & 7;
      const r = sq >> 3;

      if (t === 2) {
        if (r >= 2 && r <= 4 && f >= 1 && f <= 6) {
          const sup = sq < 32 ? (bPawnAttacksLo & (1 << sq)) !== 0 : (bPawnAttacksHi & (1 << (sq - 32))) !== 0;
          if (sup) {
            let wPawnThreat = false;
            for (let rr = r - 1; rr >= 1; rr -= 1) {
              if ((f > 0 && board[(rr << 3) | (f - 1)] === 1) || (f < 7 && board[(rr << 3) | (f + 1)] === 1)) {
                wPawnThreat = true;
                break;
              }
            }
            if (!wPawnThreat) { mg -= 18; eg -= 12; }
          }
        }
        const mob = popcount32(KNIGHT_ATTACK_LO[sq] & ~wPawnAttacksLo) + popcount32(KNIGHT_ATTACK_HI[sq] & ~wPawnAttacksHi);
        const bonus = (mob - 3) * 4;
        mg -= bonus;
        eg -= bonus;
      } else if (t === 3) {
        computeSliderMobAttacks(sq, 0, 4, allOccLo, allOccHi);
        const attLo = mobAttLo & ~bOccLo;
        const attHi = mobAttHi & ~bOccHi;
        if ((attLo === 0 && (attHi & (attHi - 1)) === 0) || (attHi === 0 && (attLo & (attLo - 1)) === 0)) {
          mg += 22; eg += 16;
        }
        const mob = popcount32(attLo & ~wPawnAttacksLo) + popcount32(attHi & ~wPawnAttacksHi);
        const bonus = (mob - 5) * 4;
        mg -= bonus;
        eg -= bonus;
      } else if (t === 4) {
        if (((bFilesPacked >>> (f << 2)) & 15) === 0) {
          if (((wFilesPacked >>> (f << 2)) & 15) === 0) { mg -= 28; eg -= 16; }
          else { mg -= 15; eg -= 10; }
        }
        if (r === 1) { mg -= 22; eg -= 20; }
        computeSliderMobAttacks(sq, 4, 8, allOccLo, allOccHi);
        const mob = popcount32(mobAttLo & ~bOccLo) + popcount32(mobAttHi & ~bOccHi);
        mg -= (mob - 5) * 2;
        eg -= (mob - 5) * 3;
      }
    }
    evalResMg = mg;
    evalResEg = eg;
  }

  function evaluateOpeningAndShield(phase, wMinorsHome, bMinorsHome, wQueenSq, bQueenSq, wFilesPacked, bFilesPacked, wPawnAttacksLo, wPawnAttacksHi, bPawnAttacksLo, bPawnAttacksHi) {
    let mg = 0;
    if (phase >= 12) {
      mg -= wMinorsHome * 26 + (wMinorsHome >= 3 ? 24 : 0);
      mg += bMinorsHome * 26 + (bMinorsHome >= 3 ? 24 : 0);

      if (board[18] === 2) mg += 16;
      if (board[21] === 2) mg += 16;
      if (board[26] === 3) mg += 18;
      if (board[29] === 3) mg += 18;
      if (board[42] === -2) mg -= 16;
      if (board[45] === -2) mg -= 16;
      if (board[34] === -3) mg -= 18;
      if (board[37] === -3) mg -= 18;

      if (wQueenSq >= 0 && wQueenSq !== 3 && wMinorsHome >= 2) mg -= 28;
      if (bQueenSq >= 0 && bQueenSq !== 59 && bMinorsHome >= 2) mg += 28;

      if (board[11] === 1 && board[19] > 0) mg -= 40;
      if (board[12] === 1 && board[20] > 0) mg -= 40;
      if (board[11] === 1 && board[2] === 3 && board[9] !== 1) mg -= 16;
      if (board[12] === 1 && board[5] === 3 && board[14] !== 1) mg -= 16;
      if (board[11] > 1 && board[2] === 3) mg -= 18;
      if (board[12] > 1 && board[5] === 3) mg -= 18;
      if (board[10] === 1 && board[18] === 2 && board[28] !== 1) mg -= 14;
      if (board[51] === -1 && board[43] < 0) mg += 40;
      if (board[52] === -1 && board[44] < 0) mg += 40;
      if (board[51] === -1 && board[58] === -3 && board[49] !== -1) mg += 16;
      if (board[52] === -1 && board[61] === -3 && board[54] !== -1) mg += 16;
      if (board[51] < -1 && board[58] === -3) mg += 18;
      if (board[52] < -1 && board[61] === -3) mg += 18;
      if (board[50] === -1 && board[42] === -2 && board[36] !== -1) mg += 14;

      if (board[27] === 1) mg += 18;
      if (board[28] === 1) mg += 18;
      if (board[35] === -1) mg -= 18;
      if (board[36] === -1) mg -= 18;
      if (wPawnAttacksLo & (1 << 27)) mg += 5;
      if (wPawnAttacksLo & (1 << 28)) mg += 5;
      if (wPawnAttacksHi & (1 << (35 - 32))) mg += 7;
      if (wPawnAttacksHi & (1 << (36 - 32))) mg += 7;
      if (bPawnAttacksLo & (1 << 27)) mg -= 7;
      if (bPawnAttacksLo & (1 << 28)) mg -= 7;
      if (bPawnAttacksHi & (1 << (35 - 32))) mg -= 5;
      if (bPawnAttacksHi & (1 << (36 - 32))) mg -= 5;

      if ((castling & 3) === 0 && wQueenSq >= 0 && bQueenSq >= 0) {
        const wkf = wk & 7;
        const wkr = wk >> 3;
        if (wkr <= 1 && wkf >= 3 && wkf <= 5) mg -= 34;
      }
      if ((castling & 12) === 0 && wQueenSq >= 0 && bQueenSq >= 0) {
        const bkf = bk & 7;
        const bkr = bk >> 3;
        if (bkr >= 6 && bkf >= 3 && bkf <= 5) mg += 34;
      }
    }

    const wkf = wk & 7;
    const wkr = wk >> 3;
    if (wkr < 7) {
      for (let df = -1; df <= 1; df += 1) {
        const ff = wkf + df;
        if (ff < 0 || ff > 7) continue;
        const sq1 = ((wkr + 1) << 3) | ff;
        if (board[sq1] === 1) mg += 14;
        else if (wkr < 6 && board[((wkr + 2) << 3) | ff] === 1) mg += 6;
        else if (((wFilesPacked >>> (ff << 2)) & 15) === 0 && bQueenSq >= 0) mg -= 10;
      }
    }

    const bkf = bk & 7;
    const bkr = bk >> 3;
    if (bkr > 0) {
      for (let df = -1; df <= 1; df += 1) {
        const ff = bkf + df;
        if (ff < 0 || ff > 7) continue;
        const sq1 = ((bkr - 1) << 3) | ff;
        if (board[sq1] === -1) mg -= 14;
        else if (bkr > 1 && board[((bkr - 2) << 3) | ff] === -1) mg -= 6;
        else if (((bFilesPacked >>> (ff << 2)) & 15) === 0 && wQueenSq >= 0) mg += 10;
      }
    }
    return mg;
  }

  function evaluatePassedKingRace(wPassHiRankLo, wPassHiRankHi, bPassHiRankLo, bPassHiRankHi) {
    let eg = 0;
    if (wPassHiRankLo | wPassHiRankHi) {
      let bHi = wPassHiRankHi;
      while (bHi !== 0) {
        const lsb = bHi & -bHi;
        bHi ^= lsb;
        const sq = 63 - Math.clz32(lsb);
        const f = sq & 7;
        const r = sq >> 3;
        const ed = Math.max(Math.abs((bk & 7) - f), Math.abs((bk >> 3) - 7));
        const od = Math.max(Math.abs((wk & 7) - f), Math.abs((wk >> 3) - 7));
        eg += (ed - od) * r * 3;
        if (!board[sq + 8]) eg += r * 4;
      }
      let bLo = wPassHiRankLo;
      while (bLo !== 0) {
        const lsb = bLo & -bLo;
        bLo ^= lsb;
        const sq = 31 - Math.clz32(lsb);
        const f = sq & 7;
        const r = sq >> 3;
        const ed = Math.max(Math.abs((bk & 7) - f), Math.abs((bk >> 3) - 7));
        const od = Math.max(Math.abs((wk & 7) - f), Math.abs((wk >> 3) - 7));
        eg += (ed - od) * r * 3;
        if (!board[sq + 8]) eg += r * 4;
      }
    }
    if (bPassHiRankLo | bPassHiRankHi) {
      let bLo = bPassHiRankLo;
      while (bLo !== 0) {
        const lsb = bLo & -bLo;
        bLo ^= lsb;
        const sq = 31 - Math.clz32(lsb);
        const f = sq & 7;
        const r = 7 - (sq >> 3);
        const ed = Math.max(Math.abs((wk & 7) - f), Math.abs((wk >> 3) - 0));
        const od = Math.max(Math.abs((bk & 7) - f), Math.abs((bk >> 3) - 0));
        eg -= (ed - od) * r * 3;
        if (!board[sq - 8]) eg -= r * 4;
      }
      let bHi = bPassHiRankHi;
      while (bHi !== 0) {
        const lsb = bHi & -bHi;
        bHi ^= lsb;
        const sq = 63 - Math.clz32(lsb);
        const f = sq & 7;
        const r = 7 - (sq >> 3);
        const ed = Math.max(Math.abs((wk & 7) - f), Math.abs((wk >> 3) - 0));
        const od = Math.max(Math.abs((bk & 7) - f), Math.abs((bk >> 3) - 0));
        eg -= (ed - od) * r * 3;
        if (!board[sq - 8]) eg -= r * 4;
      }
    }
    return eg;
  }

  function evaluateEndgameDrive(eg) {
    const winner = eg > 0 ? 1 : -1;
    const winKing = winner > 0 ? wk : bk;
    const loseKing = winner > 0 ? bk : wk;
    const edge = Math.max(Math.abs(2 * (loseKing & 7) - 7), Math.abs(2 * (loseKing >> 3) - 7));
    const prox = 14 - Math.abs((winKing & 7) - (loseKing & 7)) - Math.abs((winKing >> 3) - (loseKing >> 3));
    return winner * (edge * 14 + prox * 8);
  }

  function evaluate() {
    const cacheIndex = (Math.imul(hashHi, 0x9E3779B1) ^ hashLo) & EVAL_CACHE_MASK;
    if (evalCacheEnabled) {
      if (evalCacheEpoch[cacheIndex] === evalCacheEpochCount
        && evalCacheKeyHi[cacheIndex] === hashHi
        && evalCacheKeyLo[cacheIndex] === hashLo) {
        evalCacheHits += 1;
        return evalCacheScore[cacheIndex];
      }
      evalCacheMisses += 1;
    }

    let mg = incMg;
    let eg = incEg;
    const phase = incPhase;
    const wPhase = incWPhase;
    const bPhase = incBPhase;
    const wRawMat = incWRawMat;
    const bRawMat = incBRawMat;
    const wpc = pieceCnt[1];
    const bpc = pieceCnt[8];

    const NOT_A = -16843010;
    const NOT_H = 0x7F7F7F7F;
    const wA_lo = wPawnsLo & NOT_A;
    const wH_lo = wPawnsLo & NOT_H;
    const wPawnAttacksLo = (wA_lo << 7) | (wH_lo << 9);
    const wPawnAttacksHi = ((wPawnsHi & NOT_A) << 7) | ((wPawnsHi & NOT_H) << 9) | (wA_lo >>> 25) | (wH_lo >>> 23);
    const bA_hi = bPawnsHi & NOT_A;
    const bH_hi = bPawnsHi & NOT_H;
    const bPawnAttacksLo = ((bPawnsLo & NOT_A) >>> 9) | ((bPawnsLo & NOT_H) >>> 7) | (bA_hi << 23) | (bH_hi << 25);
    const bPawnAttacksHi = (bA_hi >>> 9) | (bH_hi >>> 7);

    let wMinorsHome = 0;
    let bMinorsHome = 0;
    let wQueenSq = -1;
    let bQueenSq = -1;
    let wmc = 0;
    let bmc = 0;

    for (let pass = 0; pass < 2; pass += 1) {
      let bits = pass === 0 ? wNonPawnLo : wNonPawnHi;
      const sqBase = pass === 0 ? 0 : 32;
      while (bits !== 0) {
        const lsb = bits & -bits;
        bits ^= lsb;
        const sq = sqBase + 31 - Math.clz32(lsb);
        const t = board[sq];
        evalWPieceSqs[wmc] = sq;
        evalWPieceTypes[wmc] = t;
        wmc += 1;
        if (t === 2 && (sq === 1 || sq === 6)) wMinorsHome += 1;
        else if (t === 3 && (sq === 2 || sq === 5)) wMinorsHome += 1;
        else if (t === 5) wQueenSq = sq;
      }
    }
    for (let pass = 0; pass < 2; pass += 1) {
      let bits = pass === 0 ? bNonPawnLo : bNonPawnHi;
      const sqBase = pass === 0 ? 0 : 32;
      while (bits !== 0) {
        const lsb = bits & -bits;
        bits ^= lsb;
        const sq = sqBase + 31 - Math.clz32(lsb);
        const t = -board[sq];
        evalBPieceSqs[bmc] = sq;
        evalBPieceTypes[bmc] = t;
        bmc += 1;
        if (t === 2 && (sq === 57 || sq === 62)) bMinorsHome += 1;
        else if (t === 3 && (sq === 58 || sq === 61)) bMinorsHome += 1;
        else if (t === 5) bQueenSq = sq;
      }
    }

    if ((bPhase === 0 && bpc === 0 && (wPhase >= 2 || wpc > 0))
      || (wPhase === 0 && wpc === 0 && (bPhase >= 2 || bpc > 0))) {
      const value = evaluateMopup(wmc, bmc, bpc, bPhase, wRawMat, bRawMat);
      if (evalCacheEnabled) {
        evalCacheKeyHi[cacheIndex] = hashHi;
        evalCacheKeyLo[cacheIndex] = hashLo;
        evalCacheScore[cacheIndex] = value;
        evalCacheEpoch[cacheIndex] = evalCacheEpochCount;
      }
      return value;
    }

    const pIdx = (Math.imul(pawnHashHi, 0x9E3779B1) ^ pawnHashLo) & PAWN_TT_MASK;
    if (!pawnTTValid[pIdx] || pawnTTKeyHi[pIdx] !== pawnHashHi || pawnTTKeyLo[pIdx] !== pawnHashLo) {
      evaluatePawnStruct(pIdx, wPawnAttacksLo, wPawnAttacksHi, bPawnAttacksLo, bPawnAttacksHi);
    }
    mg += pawnTTMg[pIdx];
    eg += pawnTTEg[pIdx];
    const wFilesPacked = pawnTTWFiles[pIdx];
    const bFilesPacked = pawnTTBFiles[pIdx];
    const wPassHiRankLo = pawnTTWPassHiRankLo[pIdx];
    const wPassHiRankHi = pawnTTWPassHiRankHi[pIdx];
    const bPassHiRankLo = pawnTTBPassHiRankLo[pIdx];
    const bPassHiRankHi = pawnTTBPassHiRankHi[pIdx];

    if (wPassHiRankLo | wPassHiRankHi | bPassHiRankLo | bPassHiRankHi) {
      eg += evaluatePassedKingRace(wPassHiRankLo, wPassHiRankHi, bPassHiRankLo, bPassHiRankHi);
    }

    if (pieceCnt[3] >= 2) { mg += 32; eg += 48; }
    if (pieceCnt[10] >= 2) { mg -= 32; eg -= 48; }

    mg += evaluateOpeningAndShield(phase, wMinorsHome, bMinorsHome, wQueenSq, bQueenSq, wFilesPacked, bFilesPacked, wPawnAttacksLo, wPawnAttacksHi, bPawnAttacksLo, bPawnAttacksHi);

    if (wmc > 0 || bmc > 0) {
      evaluatePins(wmc, bmc, wQueenSq, bQueenSq, wPawnAttacksLo, wPawnAttacksHi, bPawnAttacksLo, bPawnAttacksHi);
      mg += evalResMg;
      eg += evalResEg;

      evaluateMobility(wmc, bmc, wFilesPacked, bFilesPacked, wPawnAttacksLo, wPawnAttacksHi, bPawnAttacksLo, bPawnAttacksHi);
      mg += evalResMg;
      eg += evalResEg;
    }

    const rawDiff = wRawMat - bRawMat;
    if (rawDiff >= 120) {
      const scale = Math.min(2.2, (rawDiff - 60) / 180);
      const tradedPhase = 24 - Math.min(24, wPhase + bPhase);
      const bonus = Math.round(tradedPhase * scale * 2.5);
      mg += bonus;
      eg += bonus;
    } else if (rawDiff <= -120) {
      const scale = Math.min(2.2, (-rawDiff - 60) / 180);
      const tradedPhase = 24 - Math.min(24, wPhase + bPhase);
      const penalty = Math.round(tradedPhase * scale * 2.7);
      mg -= penalty;
      eg -= penalty;
    }

    const clampedPhase = phase > 24 ? 24 : phase;
    let score = (mg * clampedPhase + eg * (24 - clampedPhase)) / 24;

    if (clampedPhase <= 6 && (eg > 450 || eg < -450)) {
      score += evaluateEndgameDrive(eg);
    }

    const value = Math.round(score * side) + 8;
    if (evalCacheEnabled) {
      evalCacheKeyHi[cacheIndex] = hashHi;
      evalCacheKeyLo[cacheIndex] = hashLo;
      evalCacheScore[cacheIndex] = value;
      evalCacheEpoch[cacheIndex] = evalCacheEpochCount;
    }
    return value;
  }

  function isRepetitionOrFiftyMove(ply) {
    if (halfmove >= 100) return true;
    if (halfmove < 4) return false;
    const minSearchIdx = ply > halfmove ? (ply - halfmove) : 0;
    for (let i = ply - 2; i >= minSearchIdx; i -= 2) {
      if (repPathHi[i] === hashHi && repPathLo[i] === hashLo) {
        return true;
      }
    }
    if (rootHistLen === 0) return false;
    if (rootHistLen < 8) {
      for (let i = 0; i < rootHistLen; i += 1) {
        if (rootHistHi[i] === hashHi && rootHistLo[i] === hashLo) return true;
      }
      return false;
    }
    return hasRootHistoryHash(hashHi, hashLo);
  }

  function hasNonPawnMaterial(s) {
    if (s === 1) return (pieceCnt[2] + pieceCnt[3] + pieceCnt[4] + pieceCnt[5]) > 0;
    return (pieceCnt[9] + pieceCnt[10] + pieceCnt[11] + pieceCnt[12]) > 0;
  }

  function hasSameColorBishopsOnly() {
    let color = -1;
    for (let pass = 0; pass < 2; pass += 1) {
      let bits = pass === 0 ? (wOccLo | bOccLo) : (wOccHi | bOccHi);
      const sqBase = pass === 0 ? 0 : 32;
      while (bits !== 0) {
        const lsb = bits & -bits;
        bits ^= lsb;
        const sq = sqBase + 31 - Math.clz32(lsb);
        const p = board[sq];
        if (p === 3 || p === -3) {
          const c = ((sq & 7) + (sq >> 3)) & 1;
          if (color === -1) color = c;
          else if (color !== c) return false;
        }
      }
    }
    return true;
  }

  function isInsufficientMaterial() {
    if (pieceCnt[1] | pieceCnt[8] | pieceCnt[4] | pieceCnt[11] | pieceCnt[5] | pieceCnt[12]) return false;
    const wm = pieceCnt[2] + pieceCnt[3];
    const bm = pieceCnt[9] + pieceCnt[10];
    if (wm === 0 && bm === 0) return true;
    if (wm + bm === 1) return true;
    if (pieceCnt[2] || pieceCnt[9]) return false;
    return hasSameColorBishopsOnly();
  }

  function scoreMoves(ply, count, ttBestMove, prevMove, inQ) {
    const base = ply << 8;
    const sideIdx = side === 1 ? 0 : 4096;
    const k1 = killer1[ply];
    const k2 = killer2[ply];
    const cm = prevMove ? counterMoves[((prevMove & 63) << 6) | ((prevMove >>> 6) & 63)] : 0;
    const contBase = prevMove
      ? ((side === 1 ? 0 : 24576) + ((((((prevMove >>> 12) & 7) - 1) << 6) | ((prevMove >>> 6) & 63)) << 6))
      : -1;

    for (let i = 0; i < count; i += 1) {
      const m = moveBuf[base + i];
      if (m === ttBestMove) {
        scoreBuf[base + i] = 100000000;
        continue;
      }
      const promo = (m >>> 18) & 7;
      const cap = (m >>> 15) & 7;
      const piece = (m >>> 12) & 7;
      if (cap || promo) {
        if (cap >= piece || (cap > 0 && promo > 0)) {
          scoreBuf[base + i] = 50000000 + (promo ? MG_VAL[promo] * 4 : 0) + cap * 1600 - piece * 16;
        } else {
          const to = (m >>> 6) & 63;
          const pRank = (to >> 3) + side;
          let pawnDefended = false;
          if (!promo && pRank >= 0 && pRank < 8) {
            const tf = to & 7;
            const pBase = pRank << 3;
            const oppP = -side;
            pawnDefended = (tf > 0 && board[pBase + tf - 1] === oppP) || (tf < 7 && board[pBase + tf + 1] === oppP);
          }
          if (pawnDefended) {
            const seeEst = SEE_VAL[cap] - SEE_VAL[piece];
            scoreBuf[base + i] = (inQ ? -1000000 : -50000) + seeEst;
          } else {
            const see = seeCapture(m);
            if (see >= 0) {
              scoreBuf[base + i] = 48000000 + see * 16 + (promo ? MG_VAL[promo] * 4 : 0) + cap * 128 - piece;
            } else if (inQ) {
              scoreBuf[base + i] = -1000000 + see;
            } else {
              scoreBuf[base + i] = -50000 + see;
            }
          }
        }
        continue;
      }
      if (m === k1) scoreBuf[base + i] = 40000000;
      else if (m === k2) scoreBuf[base + i] = 35000000;
      else if (m === cm) scoreBuf[base + i] = 30000000;
      else {
        const from = m & 63;
        const to = (m >>> 6) & 63;
        let h = historyTable[sideIdx + (from << 6) + to];
        if (contBase >= 0) h += contHist[contBase + to];
        const flags = (m >>> 21) & 15;
        if (flags & 12) h += 6000; // Prefer castling early in move ordering
        scoreBuf[base + i] = h;
      }
    }
  }

  function scoreQuietMoves(ply, count, contBase) {
    const base = ply << 8;
    const sideIdx = side === 1 ? 0 : 4096;
    for (let i = 0; i < count; i += 1) {
      const m = moveBuf[base + i];
      const from = m & 63;
      const to = (m >>> 6) & 63;
      let h = historyTable[sideIdx + (from << 6) + to];
      if (contBase >= 0) h += contHist[contBase + to];
      if ((m >>> 21) & 12) h += 6000;
      scoreBuf[base + i] = h;
    }
  }

  function pickNextMove(ply, start, count) {
    const base = ply << 8;
    let bestIdx = start;
    let bestSc = scoreBuf[base + start];
    for (let i = start + 1; i < count; i += 1) {
      const sc = scoreBuf[base + i];
      if (sc > bestSc) {
        bestSc = sc;
        bestIdx = i;
      }
    }
    if (bestIdx !== start) {
      const tm = moveBuf[base + start];
      moveBuf[base + start] = moveBuf[base + bestIdx];
      moveBuf[base + bestIdx] = tm;
      const ts = scoreBuf[base + start];
      scoreBuf[base + start] = scoreBuf[base + bestIdx];
      scoreBuf[base + bestIdx] = ts;
    }
    return moveBuf[base + start];
  }

  function checkTimeBudget() {
    if ((nodeCount & 2047) === 0) {
      if (nodeCount >= hardNodeLimit || (searchDeadline > 0 && performance.now() >= searchDeadline)) {
        abortSearch = true;
      }
    }
  }

  function isPseudoLegal(m) {
    const from = m & 63;
    const to = (m >>> 6) & 63;
    const piece = (m >>> 12) & 7;
    const cap = (m >>> 15) & 7;
    const flags = (m >>> 21) & 15;
    if (board[from] !== side * piece) return false;
    if (flags & 14) {
      if (flags & 2) return to === ep && piece === 1 && board[to] === 0 && board[to + (side === 1 ? -8 : 8)] === -side;
      if (flags & 4) {
        if (piece !== 6) return false;
        if (side === 1) return (castling & 1) !== 0 && from === 4 && to === 6 && board[7] === 4 && !board[5] && !board[6] && !isSquareAttacked(4, -1) && !isSquareAttacked(5, -1) && !isSquareAttacked(6, -1);
        return (castling & 4) !== 0 && from === 60 && to === 62 && board[63] === -4 && !board[61] && !board[62] && !isSquareAttacked(60, 1) && !isSquareAttacked(61, 1) && !isSquareAttacked(62, 1);
      }
      if (flags & 8) {
        if (piece !== 6) return false;
        if (side === 1) return (castling & 2) !== 0 && from === 4 && to === 2 && board[0] === 4 && !board[1] && !board[2] && !board[3] && !isSquareAttacked(4, -1) && !isSquareAttacked(3, -1) && !isSquareAttacked(2, -1);
        return (castling & 8) !== 0 && from === 60 && to === 58 && board[56] === -4 && !board[57] && !board[58] && !board[59] && !isSquareAttacked(60, 1) && !isSquareAttacked(59, 1) && !isSquareAttacked(58, 1);
      }
    }
    const target = board[to];
    if (cap) {
      if (target * side >= 0 || Math.abs(target) !== cap) return false;
    } else if (target !== 0) {
      return false;
    }
    if (piece === 1) {
      const df = (to & 7) - (from & 7);
      const dr = (to >> 3) - (from >> 3);
      if (dr !== side && !(flags & 1)) return false;
      const promo = (m >>> 18) & 7;
      if (promo && (to >> 3) !== (side === 1 ? 7 : 0)) return false;
      if (!promo && (to >> 3) === (side === 1 ? 7 : 0)) return false;
      if (cap) return df === 1 || df === -1;
      if (df !== 0) return false;
      if (flags & 1) {
        if (dr !== side * 2) return false;
        const mid = (from + to) >> 1;
        return board[mid] === 0 && board[to] === 0;
      }
      return true;
    }
    if (piece >= 3 && piece <= 5) {
      const idx = (from << 6) | to;
      if (!LINE_TYPE[idx]) return false;
      if (((wOccLo | bOccLo) & BETWEEN_LO[idx]) !== 0 || ((wOccHi | bOccHi) & BETWEEN_HI[idx]) !== 0) return false;
    }
    return true;
  }

  function isStalemateNoMoves(myKing) {
    const kf = myKing & 7;
    const kr = myKing >> 3;
    for (let d = 0; d < 8; d += 1) {
      const nf = kf + ALL_DF[d];
      const nr = kr + ALL_DR[d];
      if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
      const nsq = (nr << 3) | nf;
      const occ = board[nsq];
      if (occ !== 0 && (occ > 0 ? 1 : -1) === side) continue;
      if (!isSquareAttacked(nsq, 0 - side)) return false;
    }
    return true;
  }

  function storeTT(ttIdx, depth, score, move, ply, flag, staticEvalVal) {
    if (ttAge[ttIdx] !== searchAge || ttDepth[ttIdx] <= depth) {
      let storeVal = score;
      if (storeVal > MATE_BOUND) storeVal += ply;
      else if (storeVal < -MATE_BOUND) storeVal -= ply;
      ttKeyHi[ttIdx] = hashHi;
      ttKeyLo[ttIdx] = hashLo;
      ttMove[ttIdx] = move;
      ttScore[ttIdx] = storeVal;
      ttEval[ttIdx] = staticEvalVal;
      ttDepth[ttIdx] = depth;
      ttAge[ttIdx] = searchAge;
      ttFlag[ttIdx] = flag;
    }
  }

  function updateQuietCutoffStats(m, ply, depth, prevMove, sIdxCur, contBase, quietBase, quietCount) {
    const k1 = killer1[ply];
    if (k1 !== m) { killer2[ply] = k1; killer1[ply] = m; }
    const toSq = (m >>> 6) & 63;
    const sqIdx = ((m & 63) << 6) | toSq;
    const bonus = Math.min(400, depth * depth * 4);
    const hOld = historyTable[sIdxCur + sqIdx];
    historyTable[sIdxCur + sqIdx] = hOld + bonus - (((hOld * bonus) / 16384) | 0);
    if (contBase >= 0) {
      const cOld = contHist[contBase + toSq];
      contHist[contBase + toSq] = cOld + bonus - (((cOld * bonus) / 16384) | 0);
    }
    for (let qi = 0; qi < quietCount; qi += 1) {
      const qm = quietTriedBuf[quietBase + qi];
      const qTo = (qm >>> 6) & 63;
      const qSqIdx = ((qm & 63) << 6) | qTo;
      const qOld = historyTable[sIdxCur + qSqIdx];
      historyTable[sIdxCur + qSqIdx] = qOld - bonus - (((qOld * bonus) / 16384) | 0);
      if (contBase >= 0) {
        const qcOld = contHist[contBase + qTo];
        contHist[contBase + qTo] = qcOld - bonus - (((qcOld * bonus) / 16384) | 0);
      }
    }
    if (prevMove !== 0) {
      counterMoves[((prevMove & 63) << 6) | ((prevMove >>> 6) & 63)] = m;
    }
  }

  function computeLazyEndgameDrive(lazyEg) {
    const winner = lazyEg > 0 ? 1 : -1;
    const winKing = winner > 0 ? wk : bk;
    const loseKing = winner > 0 ? bk : wk;
    const ldf = 2 * (loseKing & 7) - 7;
    const ldr = 2 * (loseKing >> 3) - 7;
    const adf = ldf >= 0 ? ldf : (0 - ldf);
    const adr = ldr >= 0 ? ldr : (0 - ldr);
    const edge = adf >= adr ? adf : adr;
    const kf = (winKing & 7) - (loseKing & 7);
    const kr = (winKing >> 3) - (loseKing >> 3);
    const prox = 14 - (kf >= 0 ? kf : (0 - kf)) - (kr >= 0 ? kr : (0 - kr));
    return winner * (edge * 14 + prox * 8);
  }

  function computeLazyEval() {
    const cp = incPhase > 24 ? 24 : incPhase;
    let lazyMg = incMg;
    let lazyEg = incEg;
    let noHiPassers = false;
    const pIdx = (Math.imul(pawnHashHi, 0x9E3779B1) ^ pawnHashLo) & PAWN_TT_MASK;
    if (pawnTTValid[pIdx] && pawnTTKeyHi[pIdx] === pawnHashHi && pawnTTKeyLo[pIdx] === pawnHashLo) {
      lazyMg += pawnTTMg[pIdx];
      lazyEg += pawnTTEg[pIdx];
      noHiPassers = (pawnTTWPassHiRankLo[pIdx] | pawnTTWPassHiRankHi[pIdx]
        | pawnTTBPassHiRankLo[pIdx] | pawnTTBPassHiRankHi[pIdx]) === 0;
    }
    const rawDiff = incWRawMat - incBRawMat;
    if (rawDiff >= 120) {
      let sc = rawDiff - 60;
      if (sc > 396) sc = 396;
      const totP = incWPhase + incBPhase;
      const tp = 24 - (totP > 24 ? 24 : totP);
      const bonus = ((tp * sc * 25) / 1800) | 0;
      lazyMg += bonus;
      lazyEg += bonus;
    } else if (rawDiff <= -120) {
      let sc = (0 - rawDiff) - 60;
      if (sc > 396) sc = 396;
      const totP = incWPhase + incBPhase;
      const tp = 24 - (totP > 24 ? 24 : totP);
      const penalty = ((tp * sc * 27) / 1800) | 0;
      lazyMg -= penalty;
      lazyEg -= penalty;
    }
    const absEg = lazyEg >= 0 ? lazyEg : (0 - lazyEg);
    if (incPhase <= 6 && (!noHiPassers || (absEg > 320 && absEg < 540))) return 32767;
    let lazyRaw = ((lazyMg * cp + lazyEg * (24 - cp)) / 24) | 0;
    if (cp <= 6 && absEg >= 540) {
      lazyRaw += computeLazyEndgameDrive(lazyEg);
    }
    return ((side === 1 ? lazyRaw : (0 - lazyRaw)) + 8) | 0;
  }

  function qsearch(alpha, beta, ply, qDepth) {
    nodeCount += 1;
    checkTimeBudget();
    if (abortSearch) return alpha;

    if (ply >= MAX_PLY - 1) return evaluate();
    if ((halfmove >= 4 && isRepetitionOrFiftyMove(ply)) || isInsufficientMaterial()) return 0;

    const myKing = side === 1 ? wk : bk;
    const inCheck = isSquareAttacked(myKing, 0 - side);
    const isPV = (beta - alpha) > 1;
    const origAlpha = alpha;
    const qTTDepth = qDepth - 9;

    const ttIdx = (Math.imul(hashHi, 0x9E3779B1) ^ hashLo) & TT_MASK;
    let ttStaticEval = 32767;
    let ttBestQ = 0;
    if (ttFlag[ttIdx] !== 0 && ttKeyHi[ttIdx] === hashHi && ttKeyLo[ttIdx] === hashLo) {
      ttStaticEval = ttEval[ttIdx];
      ttBestQ = ttMove[ttIdx];
      if (!isPV && ttDepth[ttIdx] >= qTTDepth) {
        let ttVal = ttScore[ttIdx];
        if (ttVal > MATE_BOUND) ttVal -= ply;
        else if (ttVal < -MATE_BOUND) ttVal += ply;
        const flag = ttFlag[ttIdx];
        if (flag === 1) return ttVal;
        if (flag === 2 && ttVal >= beta) return ttVal;
        if (flag === 3 && ttVal <= alpha) return ttVal;
      }
    }

    let standPat = -INF;
    let lazyStandPatOnly = false;
    let usedLazy = false;
    if (!inCheck) {
      const nonKings = side === 1
        ? (pieceCnt[1] + pieceCnt[2] + pieceCnt[3] + pieceCnt[4] + pieceCnt[5])
        : (pieceCnt[8] + pieceCnt[9] + pieceCnt[10] + pieceCnt[11] + pieceCnt[12]);
      if (nonKings === 0 && isStalemateNoMoves(myKing)) return 0;
      if (ttStaticEval !== 32767) {
        standPat = ttStaticEval;
      } else if (evalCacheEnabled && evalCacheEpoch[ttIdx] === evalCacheEpochCount
        && evalCacheKeyHi[ttIdx] === hashHi && evalCacheKeyLo[ttIdx] === hashLo) {
        evalCacheHits += 1;
        standPat = evalCacheScore[ttIdx];
      } else {
        const isNotMopup = (incWPhase > 0 && incBPhase > 0) || (pieceCnt[1] > 0 && pieceCnt[8] > 0);
        if (isNotMopup && Math.abs(beta) < MATE_BOUND) {
          const lazy = computeLazyEval();
          if (lazy !== 32767) {
            const lazyMargin = incPhase <= 6 ? 180 : 250;
            if (lazy - lazyMargin >= beta) return lazy - lazyMargin;
            if (lazy + lazyMargin <= alpha && Math.abs(alpha) < MATE_BOUND) {
              if (qDepth <= 0) return lazy + lazyMargin;
              standPat = lazy + lazyMargin;
              usedLazy = true;
              lazyStandPatOnly = true;
            }
          }
        }
        if (!usedLazy) standPat = evaluate();
      }
      if (standPat >= beta) {
        if (!usedLazy && !isPV && Math.abs(standPat) < MATE_BOUND && (ttFlag[ttIdx] === 0 || ttAge[ttIdx] !== searchAge)) {
          storeTT(ttIdx, qTTDepth, standPat, 0, ply, 2, standPat);
        }
        return standPat;
      }
      if (standPat > alpha) alpha = standPat;
      if (qDepth <= 0) return standPat;
    } else if (qDepth <= -4) {
      return evaluate();
    }

    const count = generatePseudoMoves(ply, !inCheck);
    const base = ply << 8;
    let filteredCount = count;
    if (!inCheck && count > 0) {
      let writeIdx = base;
      const deltaBase = standPat + (incPhase > 4 ? (qDepth <= 4 ? 95 : 115) : 150);
      for (let i = 0; i < count; i += 1) {
        const m = moveBuf[base + i];
        const promo = (m >>> 18) & 7;
        if (promo === 0) {
          const cap = (m >>> 15) & 7;
          if (deltaBase + MG_VAL[cap] < alpha) continue;
        }
        moveBuf[writeIdx++] = m;
      }
      filteredCount = writeIdx - base;
      if (filteredCount === 0) return alpha;
    }
    if (lazyStandPatOnly && filteredCount === 0) return alpha;
    scoreMoves(ply, filteredCount, ttBestQ, 0, true);
    let legalCount = 0;
    let bestQScore = !inCheck ? standPat : -INF;
    let bestQMove = 0;

    repPathHi[ply] = hashHi;
    repPathLo[ply] = hashLo;

    for (let i = 0; i < filteredCount; i += 1) {
      const m = pickNextMove(ply, i, filteredCount);
      const sc = scoreBuf[base + i];
      if (!inCheck && sc < 0) continue;

      if (!makeMove(m, ply, inCheck)) continue;
      legalCount += 1;
      const score = 0 - qsearch(0 - beta, 0 - alpha, ply + 1, qDepth - 1);
      unmakeMove(m, ply);
      if (abortSearch) return alpha;

      if (score >= beta) {
        if (!usedLazy && !isPV && Math.abs(score) < MATE_BOUND) {
          storeTT(ttIdx, qTTDepth, score, m, ply, 2, !inCheck ? standPat : 32767);
        }
        return beta;
      }
      if (score > bestQScore) {
        bestQScore = score;
        bestQMove = m;
        if (score > alpha) alpha = score;
      }
    }

    if (inCheck && legalCount === 0) return -MATE_SCORE + ply;
    if (!usedLazy && !isPV && bestQScore <= origAlpha && Math.abs(bestQScore) < MATE_BOUND
      && (ttFlag[ttIdx] === 0 || ttAge[ttIdx] !== searchAge || ttDepth[ttIdx] <= qTTDepth)) {
      storeTT(ttIdx, qTTDepth, bestQScore, bestQMove, ply, 3, !inCheck ? standPat : 32767);
    }
    return alpha;
  }

  // Fast geometric pre-check before calling isSquareAttacked on enemy king after a move
  function moveProbablyChecks(m) {
    const oppKing = side === 1 ? wk : bk; // Note: called AFTER makeMove, so `side` is now opponent!
    const okf = oppKing & 7;
    const okr = oppKing >> 3;
    const from = m & 63;
    const to = (m >>> 6) & 63;
    const flags = (m >>> 21) & 15;
    if ((flags & 14) !== 0) return isSquareAttacked(oppKing, 0 - side);
    const promo = (m >>> 18) & 7;
    const pt = promo !== 0 ? promo : ((m >>> 12) & 7);
    const tf = to & 7;
    const tr = to >> 3;
    const dtf = tf - okf;
    const dtr = tr - okr;
    let directPossible = false;
    if (pt === 1) {
      directPossible = (dtr === side) && (dtf === 1 || dtf === -1);
    } else if (pt === 2) {
      directPossible = (oppKing < 32 ? (KNIGHT_ATTACK_LO[oppKing] & (to < 32 ? 1 << to : 0)) !== 0
        : (KNIGHT_ATTACK_HI[oppKing] & (to >= 32 ? 1 << (to - 32) : 0)) !== 0)
        || (to < 32 ? (KNIGHT_ATTACK_LO[to] & (oppKing < 32 ? 1 << oppKing : 0)) !== 0
        : (KNIGHT_ATTACK_HI[to] & (oppKing >= 32 ? 1 << (oppKing - 32) : 0)) !== 0);
    } else if (pt === 3) {
      directPossible = dtf === dtr || dtf === (0 - dtr);
    } else if (pt === 4) {
      directPossible = dtf === 0 || dtr === 0;
    } else if (pt === 5) {
      directPossible = dtf === 0 || dtr === 0 || dtf === dtr || dtf === (0 - dtr);
    }
    if (directPossible) return isSquareAttacked(oppKing, 0 - side);
    const dff = (from & 7) - okf;
    const dfr = (from >> 3) - okr;
    if (dff === 0 || dfr === 0 || dff === dfr || dff === (0 - dfr)) {
      return isSquareAttacked(oppKing, 0 - side);
    }
    return false;
  }

  // Fast pre-makeMove check detector for quiet non-special moves
  function quietGivesCheckBeforeMake(m) {
    const oppKing = side === 1 ? bk : wk;
    const from = m & 63;
    const to = (m >>> 6) & 63;
    const piece = (m >>> 12) & 7;
    if (piece === 1) {
      const df = (to & 7) - (oppKing & 7);
      if ((to >> 3) - (oppKing >> 3) === (0 - side) && (df === 1 || df === -1)) return true;
    } else if (piece === 2) {
      if (oppKing < 32 ? (KNIGHT_ATTACK_LO[oppKing] & (to < 32 ? 1 << to : 0)) !== 0
        : (KNIGHT_ATTACK_HI[oppKing] & (to >= 32 ? 1 << (to - 32) : 0)) !== 0) return true;
    } else if (piece < 6) {
      const tIdx = (to << 6) | oppKing;
      const lt = LINE_TYPE[tIdx];
      if ((piece === 5 && lt !== 0) || (piece === 3 && lt === 1) || (piece === 4 && lt === 2)) {
        const allOccLo = wOccLo | bOccLo;
        const allOccHi = wOccHi | bOccHi;
        if ((allOccLo & BETWEEN_LO[tIdx]) === 0 && (allOccHi & BETWEEN_HI[tIdx]) === 0) return true;
      }
    }
    const fIdx = (from << 6) | oppKing;
    const fLt = LINE_TYPE[fIdx];
    if (fLt !== 0) {
      const allOccLo = wOccLo | bOccLo;
      const allOccHi = wOccHi | bOccHi;
      if ((allOccLo & BETWEEN_LO[fIdx]) === 0 && (allOccHi & BETWEEN_HI[fIdx]) === 0) {
        const myNpLo = side === 1 ? wNonPawnLo : bNonPawnLo;
        const myNpHi = side === 1 ? wNonPawnHi : bNonPawnHi;
        if (fLt === 1 ? ((DIAG_MASK_LO[oppKing] & myNpLo) !== 0 || (DIAG_MASK_HI[oppKing] & myNpHi) !== 0)
          : ((ORTH_MASK_LO[oppKing] & myNpLo) !== 0 || (ORTH_MASK_HI[oppKing] & myNpHi) !== 0)) {
          if (LINE_TYPE[(to << 6) | oppKing] !== fLt) return true;
        }
      }
    }
    return false;
  }

  function runProbCut(depth, beta, ply, ttBest, prevMove) {
    const probBeta = beta + 150;
    const pcCount = generatePseudoMoves(ply, true);
    scoreMoves(ply, pcCount, ttBest, prevMove, true);
    const pcBase = ply << 8;
    repPathHi[ply] = hashHi;
    repPathLo[ply] = hashLo;
    for (let pi = 0; pi < pcCount; pi += 1) {
      const pm = pickNextMove(ply, pi, pcCount);
      if (scoreBuf[pcBase + pi] < 48000000) break;
      if (!makeMove(pm, ply, false)) continue;
      let pScore = 0 - qsearch(0 - probBeta, 1 - probBeta, ply + 1, 5);
      if (pScore >= probBeta && !abortSearch) {
        pScore = 0 - alphaBeta(depth - 4, 0 - probBeta, 1 - probBeta, ply + 1, false, pm);
      }
      unmakeMove(pm, ply);
      if (abortSearch) return -INF;
      if (pScore >= probBeta) return probBeta;
    }
    return -INF;
  }

  function alphaBeta(depth, alpha, beta, ply, allowNull, prevMove) {
    if (depth <= 0) return qsearch(alpha, beta, ply, 7);

    nodeCount += 1;
    checkTimeBudget();
    if (abortSearch) return alpha;

    if (ply >= MAX_PLY - 1) return evaluate();
    if (ply > 0 && ((halfmove >= 4 && isRepetitionOrFiftyMove(ply)) || isInsufficientMaterial())) {
      if (armx11Contempt !== 0) {
        return side === rootSide ? (0 - armx11Contempt) : armx11Contempt;
      }
      return 0;
    }

    const isPV = (beta - alpha) > 1;
    const origAlpha = alpha;

    // Transposition table probe
    const ttIdx = (Math.imul(hashHi, 0x9E3779B1) ^ hashLo) & TT_MASK;
    let ttBest = 0;
    let ttStaticEval = 32767;
    if (ttFlag[ttIdx] !== 0 && ttKeyHi[ttIdx] === hashHi && ttKeyLo[ttIdx] === hashLo) {
      ttBest = ttMove[ttIdx];
      ttStaticEval = ttEval[ttIdx];
      if (!isPV && ttDepth[ttIdx] >= depth) {
        let ttVal = ttScore[ttIdx];
        if (ttVal > MATE_BOUND) ttVal -= ply;
        else if (ttVal < -MATE_BOUND) ttVal += ply;
        const flag = ttFlag[ttIdx];
        if (flag === 1) return ttVal;
        if (flag === 2 && ttVal >= beta) return ttVal;
        if (flag === 3 && ttVal <= alpha) return ttVal;
      }
    }

    const myKing = side === 1 ? wk : bk;
    const inCheck = isSquareAttacked(myKing, 0 - side);

    if (inCheck && ply < 16) depth += 1;
    if (!inCheck && depth >= 3 && ttBest === 0 && (!isPV || depth >= 4)) depth -= 1;

    let staticEval = 0;
    let improving = false;
    let lazyFutility = false;
    staticEvalStack[ply] = -INF;
    if (!inCheck && !isPV) {
      if (ttStaticEval !== 32767) {
        staticEval = ttStaticEval;
      } else if (evalCacheEnabled && evalCacheEpoch[ttIdx] === evalCacheEpochCount
        && evalCacheKeyHi[ttIdx] === hashHi && evalCacheKeyLo[ttIdx] === hashLo) {
        evalCacheHits += 1;
        staticEval = evalCacheScore[ttIdx];
      } else {
        const isNotMopup = (incWPhase > 0 && incBPhase > 0) || (pieceCnt[1] > 0 && pieceCnt[8] > 0);
        if (isNotMopup && Math.abs(beta) < MATE_BOUND) {
          const lazy = computeLazyEval();
          if (lazy !== 32767) {
            const lazyMargin = incPhase <= 6 ? 180 : 250;
            if (depth <= 6 && lazy - 76 * depth - lazyMargin >= beta) return lazy - 76 * depth - lazyMargin;
            if (depth === 1 && lazy + lazyMargin + 150 <= alpha && Math.abs(alpha) < MATE_BOUND) {
              return qsearch(alpha, alpha + 1, ply, 6);
            }
            if (depth === 2 && lazy + lazyMargin + 305 <= alpha && Math.abs(alpha) < MATE_BOUND) {
              const r = qsearch(alpha, alpha + 1, ply, 6);
              if (r <= alpha) return r;
            }
            if (allowNull && depth >= 3 && incPhase > 6 && incWPhase > 0 && incBPhase > 0 && lazy - 260 >= beta && hasNonPawnMaterial(side)) {
              const R = (depth >= 6 ? 3 : 2) + (lazy - 260 - beta >= 210 ? 1 : 0);
              repPathHi[ply] = hashHi;
              repPathLo[ply] = hashLo;
              makeNullMove(ply);
              const nullScore = 0 - alphaBeta(depth - 1 - R, 0 - beta, 1 - beta, ply + 1, false, 0);
              unmakeNullMove(ply);
              if (abortSearch) return alpha;
              if (nullScore >= beta) return beta;
            }
            if (depth <= 4 && Math.abs(alpha) < MATE_BOUND && lazy + lazyMargin + 105 + 85 * depth <= alpha) {
              staticEval = lazy + lazyMargin;
              lazyFutility = true;
            }
          }
        }
        if (!lazyFutility) staticEval = evaluate();
      }
      if (!lazyFutility) {
        staticEvalStack[ply] = staticEval;
        improving = ply >= 2 && staticEvalStack[ply - 2] > -INF && staticEval > staticEvalStack[ply - 2];
      }

      // Reverse Futility Pruning (up to depth 6)
      if (!lazyFutility && depth <= 6 && Math.abs(beta) < MATE_BOUND) {
        const rfpBase = (incPhase <= 6 && !improving && depth === 1) ? 52 : (!improving ? 60 : 76);
        const margin = rfpBase * depth - (improving ? 12 : 0);
        if (staticEval - margin >= beta) return staticEval - margin;
      }

      // Razoring at depth <= 2
      if (!lazyFutility) {
        if (depth === 1 && staticEval + 150 <= alpha && Math.abs(alpha) < MATE_BOUND) {
          return qsearch(alpha, alpha + 1, ply, 6);
        }
        if (depth === 2 && staticEval + 305 <= alpha && Math.abs(alpha) < MATE_BOUND) {
          const rScore = qsearch(alpha, alpha + 1, ply, 6);
          if (rScore <= alpha) return rScore;
        }
      }

      // Null Move Pruning (depth >= 2)
      if (allowNull && depth >= 2 && staticEval >= beta && Math.abs(beta) < MATE_BOUND
        && (depth >= 3 || (incPhase <= 10 && staticEval - beta >= 20) || staticEval - beta >= 100)
        && hasNonPawnMaterial(side)) {
        const R = (depth >= 6 ? 3 : 2) + (staticEval - beta >= 210 ? 1 : 0);
        repPathHi[ply] = hashHi;
        repPathLo[ply] = hashLo;
        makeNullMove(ply);
        const nullScore = 0 - alphaBeta(depth - 1 - R, 0 - beta, 1 - beta, ply + 1, false, 0);
        unmakeNullMove(ply);
        if (abortSearch) return alpha;
        if (nullScore >= beta) return beta;
      }

      // ProbCut at depth >= 5
      if (depth >= 5 && Math.abs(beta) < MATE_BOUND && staticEval + 900 >= beta + 150) {
        const pcScore = runProbCut(depth, beta, ply, ttBest, prevMove);
        if (abortSearch) return alpha;
        if (pcScore > -INF) return pcScore;
      }
    }

    let legalMoves = 0;
    let bestScore = -INF;
    let bestMove = 0;
    let quietCount = 0;
    const quietBase = ply << 7;
    let triedTT = 0;
    const sIdxCur = side === 1 ? 0 : 4096;
    const contBase = prevMove !== 0
      ? ((side === 1 ? 0 : 24576) + ((((((prevMove >>> 12) & 7) - 1) << 6) | ((prevMove >>> 6) & 63)) << 6))
      : -1;
    const staticEvalToStore = !inCheck && !isPV && !lazyFutility && Math.abs(staticEval) < 32000 ? staticEval : 32767;

    repPathHi[ply] = hashHi;
    repPathLo[ply] = hashLo;

    // Stage 1: TT best move
    if (ttBest !== 0 && isPseudoLegal(ttBest) && makeMove(ttBest, ply, inCheck)) {
      triedTT = ttBest;
      legalMoves = 1;
      const isPromoTT = ((ttBest >>> 18) & 7) !== 0;
      let extTT = 0;
      if (ply < 16 && ((ttBest >>> 12) & 7) === 1 && !isPromoTT) {
        const destRank = ((ttBest >>> 6) & 63) >> 3;
        if ((side === -1 && destRank >= 5) || (side === 1 && destRank <= 2)) extTT = 1;
      }
      const ttMoveScore = 0 - alphaBeta(depth - 1 + extTT, 0 - beta, 0 - alpha, ply + 1, true, ttBest);
      unmakeMove(ttBest, ply);
      if (abortSearch) return alpha;
      bestScore = ttMoveScore;
      bestMove = ttBest;
      if (ttMoveScore > alpha) {
        alpha = ttMoveScore;
        if (alpha >= beta) {
          if (((ttBest >>> 15) & 7) === 0 && !isPromoTT) {
            updateQuietCutoffStats(ttBest, ply, depth, prevMove, sIdxCur, contBase, quietBase, 0);
          }
          storeTT(ttIdx, depth, bestScore, bestMove, ply, 2, staticEvalToStore);
          return bestScore;
        }
      }
    }

    const base = ply << 8;
    const futMargin = 105 + (improving ? 85 : 65) * depth;
    const canFutility = !inCheck && !isPV && depth <= 4 && Math.abs(alpha) < MATE_BOUND
      && (lazyFutility || (staticEval + futMargin <= alpha));
    const lmpLimit = !inCheck && !isPV && depth <= 4
      ? ((improving ? 1 : 0) + ((depth * depth + depth) >> (improving ? 1 : 2)))
      : 999;
    const histPruneThresh = !inCheck && !isPV && depth <= 3 ? -2200 * depth : -999999;
    let cutoff = false;

    // Stage 2: Captures & Promotions
    const capCount = generatePseudoMoves(ply, true);
    let badCapCount = 0;
    if (capCount > 0) {
      scoreMoves(ply, capCount, triedTT, prevMove, false);
      for (let i = 0; i < capCount; i += 1) {
        const m = pickNextMove(ply, i, capCount);
        if (m === triedTT) continue;
        const sc = scoreBuf[base + i];
        const isPromo = ((m >>> 18) & 7) !== 0;
        if (sc < 0) {
          if (!inCheck && !isPV && depth <= 4 && !isPromo && legalMoves >= 1
            && sc < -50000 - (depth <= 2 ? 40 * depth : 95 * depth)) {
            continue;
          }
          moveBuf[base + 220 + badCapCount] = m;
          scoreBuf[base + 220 + badCapCount] = sc;
          badCapCount += 1;
          continue;
        }
        if (!makeMove(m, ply, inCheck)) continue;
        legalMoves += 1;
        let score;
        if (legalMoves === 1) {
          score = 0 - alphaBeta(depth - 1, 0 - beta, 0 - alpha, ply + 1, true, m);
        } else {
          score = 0 - alphaBeta(depth - 1, 0 - alpha - 1, 0 - alpha, ply + 1, true, m);
          if (score > alpha && score < beta && !abortSearch) {
            score = 0 - alphaBeta(depth - 1, 0 - beta, 0 - alpha, ply + 1, true, m);
          }
        }
        unmakeMove(m, ply);
        if (abortSearch) return alpha;
        if (score > bestScore) {
          bestScore = score;
          bestMove = m;
          if (score > alpha) {
            alpha = score;
            if (alpha >= beta) { cutoff = true; break; }
          }
        }
      }
    }

    // Stages 3 & 4: Unified quiet search loop
    const k1 = killer1[ply];
    const k2 = killer2[ply];
    const cm = prevMove !== 0 ? counterMoves[((prevMove & 63) << 6) | ((prevMove >>> 6) & 63)] : 0;
    let triedK1 = 0;
    let triedK2 = 0;
    let triedCM = 0;

    if (!cutoff) {
      let qLen = 0;
      if (k1 !== 0 && k1 !== triedTT && (k1 & 0x1F8000) === 0 && isPseudoLegal(k1)) {
        triedK1 = k1; moveBuf[base + qLen] = k1; scoreBuf[base + qLen] = 40000000; qLen += 1;
      }
      if (k2 !== 0 && k2 !== triedTT && k2 !== triedK1 && (k2 & 0x1F8000) === 0 && isPseudoLegal(k2)) {
        triedK2 = k2; moveBuf[base + qLen] = k2; scoreBuf[base + qLen] = 35000000; qLen += 1;
      }
      if (cm !== 0 && cm !== triedTT && cm !== triedK1 && cm !== triedK2 && (cm & 0x1F8000) === 0 && isPseudoLegal(cm)) {
        triedCM = cm; moveBuf[base + qLen] = cm; scoreBuf[base + qLen] = 30000000; qLen += 1;
      }

      let qPhase = 0;
      let qIdx = 0;
      let fastCheckOnly = false;
      if (qLen === 0) {
        qPhase = 1;
        qLen = generateQuietMoves(ply);
        fastCheckOnly = !inCheck && !isPV && legalMoves >= 1 && (canFutility || legalMoves >= lmpLimit);
        if (!fastCheckOnly && qLen > 0) scoreQuietMoves(ply, qLen, contBase);
      }

      while (true) {
        if (qIdx >= qLen) {
          if (qPhase === 1) break;
          qPhase = 1;
          qLen = generateQuietMoves(ply);
          if (qLen === 0) break;
          fastCheckOnly = !inCheck && !isPV && legalMoves >= 1 && (canFutility || legalMoves >= lmpLimit);
          if (!fastCheckOnly) scoreQuietMoves(ply, qLen, contBase);
          qIdx = 0;
        }

        if (!fastCheckOnly && qPhase === 1 && !inCheck && !isPV && legalMoves >= 1 && (canFutility || legalMoves >= lmpLimit)) {
          fastCheckOnly = true;
        }
        const m = (qPhase === 0 || fastCheckOnly) ? moveBuf[base + qIdx] : pickNextMove(ply, qIdx, qLen);
        qIdx += 1;
        if (qPhase === 1 && (m === triedTT || m === triedK1 || m === triedK2 || m === triedCM)) continue;

        const flags = (m >>> 21) & 15;
        if (fastCheckOnly && (flags & 14) === 0 && !quietGivesCheckBeforeMake(m)) continue;

        const toSq = (m >>> 6) & 63;
        const hCur = (qPhase === 0 || fastCheckOnly)
          ? (historyTable[sIdxCur + (((m & 63) << 6) | toSq)] + (contBase >= 0 ? contHist[contBase + toSq] : 0))
          : scoreBuf[base + qIdx - 1] - ((flags & 12) !== 0 ? 6000 : 0);

        if (qPhase === 1 && legalMoves >= 1 && histPruneThresh > -900000 && hCur < histPruneThresh) continue;

        let preCheckedGivesCheck = fastCheckOnly && (flags & 14) === 0 ? 1 : -1;
        let preReduction = 0;
        if (legalMoves >= 1 && !inCheck && (flags & 14) === 0) {
          if (preCheckedGivesCheck !== 1 && (canFutility || legalMoves >= lmpLimit)) {
            const gc = quietGivesCheckBeforeMake(m);
            preCheckedGivesCheck = gc ? 1 : 0;
            if (!gc) continue;
          }
          if (depth >= 2 && legalMoves >= 2 && preCheckedGivesCheck !== 1) {
            const doLmr2 = depth > 2 || legalMoves >= 3 || (!isPV && (!improving || hCur < 2048));
            if (doLmr2) {
              preReduction = depth === 2 ? 1 : LMR_TABLE[((depth < 31 ? depth : 31) << 6) | ((legalMoves + 1) < 63 ? (legalMoves + 1) : 63)];
              if (!isPV && legalMoves >= 3) preReduction += 1;
              if (!improving && legalMoves >= 4) preReduction += 1;
              if (m === k1 || m === k2) preReduction = Math.max(0, preReduction - 1);
              if (hCur > 4096) preReduction = Math.max(0, preReduction - 1);
              else if (hCur < -4096) preReduction += 1;
              if (preReduction >= depth) preReduction = depth - 1;
              if (preReduction < 0) preReduction = 0;
              const lmrDepthPre = depth - 1 - preReduction;
              if (!isPV && lmrDepthPre <= 2 && Math.abs(alpha) < MATE_BOUND && staticEval + 135 + 100 * lmrDepthPre <= alpha) {
                if (preCheckedGivesCheck === -1) {
                  const gc = quietGivesCheckBeforeMake(m);
                  preCheckedGivesCheck = gc ? 1 : 0;
                }
                if (preCheckedGivesCheck === 0) continue;
              }
            }
          }
        }

        if (!makeMove(m, ply, inCheck)) continue;
        legalMoves += 1;

        const givesCheck = preCheckedGivesCheck >= 0
          ? (preCheckedGivesCheck === 1)
          : ((canFutility || legalMoves >= 2 || legalMoves > lmpLimit) ? moveProbablyChecks(m) : false);

        if ((canFutility || legalMoves > lmpLimit) && legalMoves > 1 && !givesCheck) {
          unmakeMove(m, ply);
          continue;
        }

        let ext = 0;
        if (ply < 16 && ((m >>> 12) & 7) === 1) {
          const destRank = toSq >> 3;
          if ((side === -1 && destRank >= 5) || (side === 1 && destRank <= 2)) ext = 1;
        }

        let score;
        if (legalMoves === 1) {
          score = 0 - alphaBeta(depth - 1 + ext, 0 - beta, 0 - alpha, ply + 1, true, m);
        } else {
          let reduction = 0;
          if (depth >= 2 && legalMoves >= 2 && !inCheck && !givesCheck && ext === 0
            && (depth > 2 || legalMoves >= 3 || (!isPV && (!improving || hCur < 2048)))) {
            if (preReduction > 0 || (flags & 14) === 0) {
              reduction = preReduction;
            } else {
              reduction = depth === 2 ? 1 : LMR_TABLE[((depth < 31 ? depth : 31) << 6) | (legalMoves < 63 ? legalMoves : 63)];
              if (!isPV && legalMoves >= 4) reduction += 1;
              if (!improving && legalMoves >= 5) reduction += 1;
              if (m === k1 || m === k2) reduction = Math.max(0, reduction - 1);
              if (hCur > 4096) reduction = Math.max(0, reduction - 1);
              else if (hCur < -4096) reduction += 1;
              if (reduction >= depth) reduction = depth - 1;
              if (reduction < 0) reduction = 0;
            }
          }

          score = 0 - alphaBeta(depth - 1 - reduction, 0 - alpha - 1, 0 - alpha, ply + 1, true, m);
          if (reduction > 0 && score > alpha && !abortSearch) {
            score = 0 - alphaBeta(depth - 1, 0 - alpha - 1, 0 - alpha, ply + 1, true, m);
          }
          if (score > alpha && score < beta && !abortSearch) {
            score = 0 - alphaBeta(depth - 1, 0 - beta, 0 - alpha, ply + 1, true, m);
          }
        }

        unmakeMove(m, ply);
        if (abortSearch) return alpha;

        if (score > bestScore) {
          bestScore = score;
          bestMove = m;
          if (score > alpha) {
            alpha = score;
            if (alpha >= beta) {
              updateQuietCutoffStats(m, ply, depth, prevMove, sIdxCur, contBase, quietBase, quietCount);
              cutoff = true;
              break;
            }
          }
        }
        if (quietCount < 128) {
          quietTriedBuf[quietBase + quietCount] = m;
          quietCount += 1;
        }
      }
    }

    // Stage 5: Deferred losing captures
    if (!cutoff && badCapCount > 0) {
      for (let bi = 0; bi < badCapCount; bi += 1) {
        const m = moveBuf[base + 220 + bi];
        const sc = scoreBuf[base + 220 + bi];
        const isPromo = ((m >>> 18) & 7) !== 0;
        if (!inCheck && !isPV && depth <= 4 && !isPromo && legalMoves >= 1
          && sc < -50000 - (depth <= 2 ? 40 * depth : 95 * depth)) {
          continue;
        }
        if (!makeMove(m, ply, inCheck)) continue;
        legalMoves += 1;
        let score;
        if (legalMoves === 1) {
          score = 0 - alphaBeta(depth - 1, 0 - beta, 0 - alpha, ply + 1, true, m);
        } else {
          score = 0 - alphaBeta(depth - 1, 0 - alpha - 1, 0 - alpha, ply + 1, true, m);
          if (score > alpha && score < beta && !abortSearch) {
            score = 0 - alphaBeta(depth - 1, 0 - beta, 0 - alpha, ply + 1, true, m);
          }
        }
        unmakeMove(m, ply);
        if (abortSearch) return alpha;
        if (score > bestScore) {
          bestScore = score;
          bestMove = m;
          if (score > alpha) {
            alpha = score;
            if (alpha >= beta) break;
          }
        }
      }
    }

    if (legalMoves === 0) {
      return inCheck ? -MATE_SCORE + ply : 0;
    }

    storeTT(ttIdx, depth, bestScore, bestMove, ply, bestScore <= origAlpha ? 3 : bestScore >= beta ? 2 : 1, staticEvalToStore);
    return bestScore;
  }

  function estimateRemainingPhase() {
    const ph = (pieceCnt[2] + pieceCnt[3] + pieceCnt[9] + pieceCnt[10])
      + 2 * (pieceCnt[4] + pieceCnt[11])
      + 4 * (pieceCnt[5] + pieceCnt[12]);
    let nonKingPieces = 0;
    for (let t = 1; t <= 5; t += 1) nonKingPieces += pieceCnt[t] + pieceCnt[7 + t];
    return { phase: ph > 24 ? 24 : ph, pieces: nonKingPieces };
  }

  function matchRawMove(legalList, m) {
    const from = m & 63;
    const to = (m >>> 6) & 63;
    const promo = (m >>> 18) & 7;
    for (let i = 0; i < legalList.length; i += 1) {
      const r = legalList[i];
      if (r.from === from && r.to === to && (r.promotion || 0) === promo) return r;
    }
    return null;
  }

  function decodeMoveToPublic(game, m) {
    const raw = matchRawMove(game.fastMoves(), m);
    if (raw) {
      return typeof game._publicMove === 'function'
        ? game._publicMove(raw, false)
        : {
          from: game._alg(raw.from),
          to: game._alg(raw.to),
          promotion: raw.promotion ? game._typeChar(raw.promotion) : undefined,
          _raw: raw
        };
    }
    const from = m & 63;
    const to = (m >>> 6) & 63;
    const promo = (m >>> 18) & 7;
    return {
      from: game._alg(from),
      to: game._alg(to),
      promotion: promo ? game._typeChar(promo) : undefined
    };
  }

  function getStonefishV61Move(game, options = null) {
    if (!game) return null;
    const evalHitsBefore = evalCacheHits;
    const evalMissesBefore = evalCacheMisses;
    loadFromGame(game);
    evalCacheEnabled = true;
    rootSide = side;

    const rootCount = generatePseudoMoves(0, false);
    if (!rootCount) return null;

    const rootInCheck = isSquareAttacked(side === 1 ? wk : bk, 0 - side);

    // Filter strictly legal root moves once into pre-allocated typed buffer
    let rootLen = 0;
    for (let i = 0; i < rootCount; i += 1) {
      const m = moveBuf[i];
      if (makeMove(m, 0, rootInCheck)) {
        unmakeMove(m, 0);
        rootMoveBuf[rootLen++] = m;
      }
    }
    if (!rootLen) return null;
    if (rootLen === 1) return decodeMoveToPublic(game, rootMoveBuf[0]);

    // Prepare search iteration state
    searchAge = (searchAge + 1) & 0xFFFF;
    if (searchAge === 0) {
      ttFlag.fill(0);
      searchAge = 1;
    }
    killer1.fill(0);
    killer2.fill(0);
    for (let i = 0; i < historyTable.length; i += 1) historyTable[i] = (historyTable[i] / 4) | 0;
    for (let i = 0; i < contHist.length; i += 1) contHist[i] >>= 2;

    const phaseInfo = estimateRemainingPhase();
    const { phase, pieces } = phaseInfo;

    let targetDepth = (phase <= 4 || pieces <= 5 ? 11 : phase <= 10 ? 9 : 8);
    let maxTimeMs = (phase <= 4 ? 56 : 48);
    softNodeLimit = 54000;
    hardNodeLimit = 160000;
    armx11Contempt = 0;

    let armx11Plan = null;
    if (typeof armx11PlanSearch === 'function') {
      armx11Plan = armx11PlanSearch(game, phaseInfo);
      targetDepth = armx11Plan.targetDepth;
      maxTimeMs = armx11Plan.maxTimeMs;
      softNodeLimit = armx11Plan.softNodes;
      hardNodeLimit = armx11Plan.hardNodes;
      armx11Contempt = armx11Plan.contempt || 0;
    }

    if (!options) {
      targetDepth = Math.min(18, targetDepth + 2);
      softNodeLimit *= 4;
      hardNodeLimit *= 4;
    }

    if (options && options.maxDepth) targetDepth = options.maxDepth;
    if (options && options.maxTimeMs) maxTimeMs = options.maxTimeMs;
    if (options && options.softNodes) softNodeLimit = options.softNodes;
    if (options && options.hardNodes) hardNodeLimit = options.hardNodes;

    const startTime = performance.now();
    searchDeadline = startTime + maxTimeMs;
    nodeCount = 0;
    abortSearch = false;

    // Lightweight zero-alloc root pre-order (avoids 20-35x makeMove/evaluate/unmakeMove overhead)
    const rootCp = phase > 24 ? 24 : phase;
    const rootSideIdx = side === 1 ? 0 : 4096;
    const rootTTIdx = (Math.imul(hashHi, 0x9E3779B1) ^ hashLo) & TT_MASK;
    const rootTTMove = (ttFlag[rootTTIdx] !== 0 && ttKeyHi[rootTTIdx] === hashHi && ttKeyLo[rootTTIdx] === hashLo)
      ? ttMove[rootTTIdx] : 0;
    for (let i = 0; i < rootLen; i += 1) {
      const m = rootMoveBuf[i];
      if (m === rootTTMove) {
        rootScoreBuf[i] = 100000000;
        continue;
      }
      const from = m & 63;
      const to = (m >>> 6) & 63;
      const piece = (m >>> 12) & 7;
      const cap = (m >>> 15) & 7;
      const promo = (m >>> 18) & 7;
      const flags = (m >>> 21) & 15;
      let s = 0;
      if (cap || promo) s += seeCapture(m) * 4 + 200000;
      if (flags & 12) s += 3000;
      const pf = side === 1 ? from : (from ^ 56);
      const pt = side === 1 ? to : (to ^ 56);
      const placed = promo || piece;
      const dMg = MG_PST[placed * 64 + pt] - MG_PST[piece * 64 + pf];
      const dEg = EG_PST[placed * 64 + pt] - EG_PST[piece * 64 + pf];
      s += ((dMg * rootCp + dEg * (24 - rootCp)) / 24) | 0;
      s += (historyTable[rootSideIdx + (from << 6) + to] >> 4);
      rootScoreBuf[i] = s;
    }
    for (let i = 1; i < rootLen; i += 1) {
      const m = rootMoveBuf[i];
      const sc = rootScoreBuf[i];
      let j = i - 1;
      while (j >= 0 && rootScoreBuf[j] < sc) {
        rootMoveBuf[j + 1] = rootMoveBuf[j];
        rootScoreBuf[j + 1] = rootScoreBuf[j];
        j -= 1;
      }
      rootMoveBuf[j + 1] = m;
      rootScoreBuf[j + 1] = sc;
    }

    let bestMove = rootMoveBuf[0];
    let prevScore = 0;
    let prevPrevScore = 0;
    let prevBestMove = 0;
    let completedDepth = 0;
    let secondBestGap = 0;

    repPathHi[0] = hashHi;
    repPathLo[0] = hashLo;

    for (let depth = 1; depth <= targetDepth; depth += 1) {
      const breakFrac = depth <= 7 ? 0.88 : 0.82;
      if (depth >= 5 && (nodeCount >= softNodeLimit || performance.now() >= startTime + maxTimeMs * breakFrac)) {
        break;
      }

      // ARMX 1.1 Easy-Move early stop when move 0 dominates cleanly and score is stable
      if (depth >= 7 && completedDepth >= 6 && bestMove === prevBestMove
        && secondBestGap >= 135 && Math.abs(prevScore - prevPrevScore) < 20
        && Math.abs(prevScore) < MATE_BOUND) {
        break;
      }

      let alpha = -INF;
      let beta = INF;
      let delta = 30;
      if (depth >= 4 && Math.abs(prevScore) < MATE_BOUND) {
        alpha = prevScore - delta;
        beta = prevScore + delta;
      }

      let iterBestMove = bestMove;
      let iterBestScore = -INF;
      let iterSecondScore = -INF;

      while (true) {
        abortSearch = false;
        let curAlpha = alpha;
        iterBestScore = -INF;
        iterSecondScore = -INF;
        iterBestMove = rootMoveBuf[0];

        for (let i = 0; i < rootLen; i += 1) {
          const m = rootMoveBuf[i];
          makeMove(m, 0, rootInCheck);
          let sc;
          if (i === 0) {
            sc = 0 - alphaBeta(depth - 1, 0 - beta, 0 - curAlpha, 1, true, m);
          } else {
            sc = 0 - alphaBeta(depth - 1, 0 - curAlpha - 1, 0 - curAlpha, 1, true, m);
            if (sc > curAlpha && sc < beta && !abortSearch) {
              sc = 0 - alphaBeta(depth - 1, 0 - beta, 0 - curAlpha, 1, true, m);
            }
          }
          unmakeMove(m, 0);
          if (abortSearch) break;

          if (sc > iterBestScore) {
            iterSecondScore = iterBestScore;
            iterBestScore = sc;
            iterBestMove = m;
            if (sc > curAlpha) {
              curAlpha = sc;
              if (curAlpha >= beta) break;
            }
          } else if (sc > iterSecondScore) {
            iterSecondScore = sc;
          }
        }

        if (abortSearch) break;

        if (iterBestScore <= alpha && alpha > -INF) {
          alpha = Math.max(-INF, alpha - delta);
          delta *= 2;
        } else if (iterBestScore >= beta && beta < INF) {
          beta = Math.min(INF, beta + delta);
          delta *= 2;
        } else {
          break;
        }
      }

      if (abortSearch) break;

      prevPrevScore = prevScore;
      prevBestMove = bestMove;
      bestMove = iterBestMove;
      prevScore = iterBestScore;
      completedDepth = depth;
      secondBestGap = iterSecondScore > -INF ? (iterBestScore - iterSecondScore) : 200;

      // Put bestMove at index 0 for next iteration
      let bIdx = -1;
      for (let ri = 0; ri < rootLen; ri += 1) {
        if (rootMoveBuf[ri] === bestMove) { bIdx = ri; break; }
      }
      if (bIdx > 0) {
        for (let ri = bIdx; ri > 0; ri -= 1) {
          rootMoveBuf[ri] = rootMoveBuf[ri - 1];
        }
        rootMoveBuf[0] = bestMove;
      }

      if (Math.abs(prevScore) > MATE_BOUND) break;
    }

    let chosenMove = bestMove;

    // ARMX 1.1 deep finalist integration
    if (!options && rootLen > 1 && Math.abs(prevScore) < MATE_BOUND) {
      if (typeof armx11SelectFinalist === 'function' && completedDepth >= 5) {
        const legalList = game.fastMoves();
        const candCount = Math.min(3, rootLen);
        const reviewDepth = Math.max(1, completedDepth - 1);
        const windowPad = 36;
        const candidates = [];
        const bestRaw = matchRawMove(legalList, bestMove);
        if (bestRaw) {
          candidates.push({ raw: bestRaw, score: prevScore, deep: prevScore, packed: bestMove });
        }

        // Fast bounded verification of runner-up root candidates (give small slack beyond deadline)
        searchDeadline = performance.now() + 8;
        abortSearch = false;
        for (let i = 1; i < candCount; i += 1) {
          const cm = rootMoveBuf[i];
          const raw = matchRawMove(legalList, cm);
          if (!raw) continue;
          makeMove(cm, 0, rootInCheck);
          const sc = 0 - alphaBeta(reviewDepth, 0 - (prevScore + 15), 0 - (prevScore - windowPad), 1, true, cm);
          unmakeMove(cm, 0);
          if (!abortSearch && sc >= prevScore - windowPad) {
            candidates.push({ raw, score: sc, deep: sc, packed: cm });
          }
          abortSearch = false;
        }

        if (candidates.length > 1) {
          candidates.sort((a, b) => b.score - a.score);
          const picked = armx11SelectFinalist(game, candidates, armx11Plan);
          if (picked && picked.packed) chosenMove = picked.packed;
        }
      }
    }

    lastEvalTemp = completedDepth;
    globalScope.SF61_LAST_SEARCH = {
      depth: completedDepth,
      nodes: nodeCount,
      score: prevScore,
      ms: performance.now() - startTime,
      evalCacheHits: evalCacheHits - evalHitsBefore,
      evalCacheMisses: evalCacheMisses - evalMissesBefore,
      evalCacheHitRate: (evalCacheHits - evalHitsBefore) / Math.max(1, (evalCacheHits - evalHitsBefore) + (evalCacheMisses - evalMissesBefore))
    };

    return decodeMoveToPublic(game, chosenMove);
  }

  globalScope.getStonefishV61Move = getStonefishV61Move;
  globalScope.stonefishV61EvaluateRaw = function(game) {
    loadFromGame(game);
    return evaluate();
  };
  globalScope.stonefishV61LastDepth = function() {
    return lastEvalTemp;
  };
  globalScope.stonefishV61EvalCacheStats = function() {
    return { hits: evalCacheHits, misses: evalCacheMisses, size: EVAL_CACHE_SIZE };
  };
  globalScope.stonefishV61ClearEvalCache = function() {
    evalCacheEpochCount = (evalCacheEpochCount + 1) & 0xFFFF;
    if (evalCacheEpochCount === 0) {
      evalCacheEpoch.fill(0);
      evalCacheEpochCount = 1;
    }
    evalCacheHits = 0;
    evalCacheMisses = 0;
  };

  // Pre-warm V8 TurboFan type feedback across opening, tactical, and endgame branches
  if (typeof globalScope.Chess === 'function') {
    const warmPos = [
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
      '8/2P2pk1/6p1/3R4/8/4K3/5PP1/8 w - - 0 1',
      '8/8/8/4k3/8/8/3Q4/4K3 w - - 0 1'
    ];
    for (let wi = 0; wi < warmPos.length; wi += 1) {
      const wg = new globalScope.Chess(warmPos[wi]);
      getStonefishV61Move(wg, { maxDepth: 4, maxTimeMs: 500, softNodes: 4000, hardNodes: 6000 });
    }
    ttFlag.fill(0);
    ttAge.fill(0);
    pawnTTValid.fill(0);
    historyTable.fill(0);
    contHist.fill(0);
    counterMoves.fill(0);
    killer1.fill(0);
    killer2.fill(0);
    evalCacheEpoch.fill(0);
    evalCacheEpochCount = 1;
    evalCacheHits = 0;
    evalCacheMisses = 0;
    evalCacheEnabled = false;
    searchAge = 0;
    lastEvalTemp = 0;
    delete globalScope.SF61_LAST_SEARCH;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
