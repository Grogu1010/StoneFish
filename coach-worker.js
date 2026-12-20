// Raw-file fallback for static-only hosting. The Express server serves the
// same dependencies in one response, avoiding worker import network failures.
if (!globalThis.__stonefishBundledWorker) {
  const suffix = self.location && self.location.search ? self.location.search : '';
  const assets = [
    'StonefishChess.js',
    'ARMX/ARMX-preview.js',
    'ARMX/ARMX.js',
    'ARMX/ARMX_1_1.js',
    'ARMX/ARMX_1_5.js',
    'ARMX/ARMX_1_5_Ultra.js',
    'models/v6_6.js'
  ];
  for (const asset of assets) importScripts('./' + asset + suffix);
}
// END WORKER IMPORTS

let coachQueue = Promise.resolve();
let latestRequestId = 0;

self.onmessage = event => {
  const data = event.data || {};
  if (Number.isFinite(data.requestId)) {
    latestRequestId = Math.max(latestRequestId, data.requestId);
  }
  coachQueue = coachQueue.then(() => {
    if (data.mode === 'game_review') return reviewFullGame(data);
    return analyzePosition(data);
  });
  return coachQueue;
};

function moveToUci(move) {
  if (!move) return null;
  return `${move.from}${move.to}${move.promotion || ''}`;
}

function hasLegalMove(game) {
  return typeof game.fastHasLegalMove === 'function'
    ? game.fastHasLegalMove()
    : game.fastMoves().length > 0;
}

function publicSanForRaw(game, raw) {
  if (!raw) return null;
  const pub = game._publicMove(raw, false);
  const isCastleK = Boolean(raw.flags & 4);
  const isCastleQ = Boolean(raw.flags & 8);
  const isEnPassant = Boolean(raw.flags & 2);
  game._applyRaw(raw, false);
  const check = game.in_check();
  const mate = check && !hasLegalMove(game);
  let san = game._notation(raw, check, mate);
  if (isCastleK) san = `O-O${mate ? '#' : check ? '+' : ''}`;
  else if (isCastleQ) san = `O-O-O${mate ? '#' : check ? '+' : ''}`;
  game._undoRaw();
  return {
    from: pub.from,
    to: pub.to,
    promotion: pub.promotion || null,
    captured: pub.captured || null,
    piece: pub.piece,
    isCastle: isCastleK || isCastleQ,
    isEnPassant,
    san,
    uci: `${pub.from}${pub.to}${pub.promotion || ''}`,
    givesCheck: check,
    givesMate: mate
  };
}

function makeNullMoveFen(fen) {
  const parts = String(fen || '').split(' ');
  if (parts.length < 4) return null;
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  return parts.join(' ');
}

function hydrateGame(data) {
  const game = new Chess(data.fen);
  game.initialFen = data.initialFen || null;
  game.positionCounts = new Map(Array.isArray(data.positionCounts) ? data.positionCounts : []);
  game.historyStack = Array.isArray(data.historyStack) ? data.historyStack : [];
  game.armxObservationStartPly = Number(data.armxObservationStartPly) || 0;
  return game;
}

function evalMoveWithV66(game, raw, nodeBudget) {
  game._applyRaw(raw, false);
  const isMate = game.in_check() && !hasLegalMove(game);
  let scoreWhite = 0;
  let depth = 0;
  let nodes = 0;
  if (isMate) {
    // Side that just moved delivered checkmate
    scoreWhite = game.side === 1 ? -32000 : 32000;
    depth = 1;
  } else if (game.halfmove >= 100 || game._insufficientMaterial() || !hasLegalMove(game)) {
    scoreWhite = 0;
    depth = 1;
  } else {
    globalThis.SF66_LAST_SEARCH = null;
    getStonefishV66Move(game, { nodes: nodeBudget });
    const search = globalThis.SF66_LAST_SEARCH;
    const replySide = game.side;
    const replyScore = search && Number.isFinite(search.score)
      ? search.score
      : stonefishV66EvaluateRaw(game);
    // Reply score is from replySide's perspective, convert to White's perspective
    scoreWhite = Math.round(replyScore * replySide);
    depth = search && Number.isFinite(search.depth) ? search.depth : 0;
    nodes = search && Number.isFinite(search.nodes) ? search.nodes : 0;
  }
  game._undoRaw();
  return { scoreWhite, depth, nodes };
}

function pickQuickCandidates(game, primaryUci, maxExtras = 2) {
  const rawMoves = game.fastMoves();
  if (rawMoves.length <= 1) return [];
  const scored = [];
  const pieceValues = { 1: 100, 2: 320, 3: 330, 4: 500, 5: 900, 6: 0 };

  for (const raw of rawMoves) {
    const pub = game._publicMove(raw, false);
    const uci = `${pub.from}${pub.to}${pub.promotion || ''}`;
    if (uci === primaryUci) continue;
    game._applyRaw(raw, false);
    const inCheck = game.in_check();
    const isMate = inCheck && !hasLegalMove(game);
    // Static score from the moving side's perspective (negate reply side)
    const staticReply = stonefishV66EvaluateRaw(game);
    const moveScore = isMate ? 32000 : -staticReply;
    game._undoRaw();

    let orderBonus = 0;
    if (pub.captured) orderBonus += 25 + (pieceValues[Math.abs(raw.captured || 0)] || 0) * 0.04;
    if (inCheck) orderBonus += 18;
    if (pub.promotion) orderBonus += 40;
    if (raw.flags & 12) orderBonus += 20;

    scored.push({ raw, uci, sortKey: moveScore + orderBonus });
  }

  scored.sort((a, b) => b.sortKey - a.sortKey);
  return scored.slice(0, maxExtras);
}

function buildPrincipalLine(fen, firstUci, maxPlies = 4) {
  const line = [];
  try {
    const temp = new Chess(fen);
    for (let ply = 0; ply < maxPlies; ply += 1) {
      if (temp.game_over()) break;
      let move = null;
      if (ply === 0 && firstUci) {
        const from = firstUci.slice(0, 2);
        const to = firstUci.slice(2, 4);
        const promotion = firstUci[4] || undefined;
        const candidates = temp.fastMoves();
        const fromSq = temp._sq(from);
        const toSq = temp._sq(to);
        const match = candidates.find(m =>
          m.from === fromSq && m.to === toSq && (!promotion || temp._typeChar(m.promotion) === promotion)
        );
        if (match) {
          const info = publicSanForRaw(temp, match);
          move = { raw: match, info };
        }
      }
      if (!move) {
        globalThis.SF66_LAST_SEARCH = null;
        const picked = getStonefishV66Move(temp, { nodes: 4500 });
        if (!picked) break;
        const raw = picked._raw || temp.fastMoves().find(m => {
          const p = temp._publicMove(m, false);
          return p.from === picked.from && p.to === picked.to && (p.promotion || '') === (picked.promotion || '');
        });
        if (!raw) break;
        move = { raw, info: publicSanForRaw(temp, raw) };
      }
      line.push({
        san: move.info.san,
        uci: move.info.uci,
        from: move.info.from,
        to: move.info.to,
        piece: move.info.piece,
        captured: move.info.captured || null,
        givesCheck: Boolean(move.info.givesCheck),
        givesMate: Boolean(move.info.givesMate),
        color: temp.turn()
      });
      temp._applyRaw(move.raw, false);
    }
  } catch (_err) {
    // Keep partial PV if anything stops early
  }
  return line;
}

const TACTIC_VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const ORTHO_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const KNIGHT_JUMPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];

function matePliesToMoves(absScore) {
  if (absScore >= 30000) return 1;
  if (absScore < 29000) return null;
  return Math.max(1, Math.ceil((30000 - absScore) / 2));
}

function pieceAtRC(game, r, c) {
  if (r < 0 || r > 7 || c < 0 || c > 7) return null;
  const v = game.boardState[(r << 3) + c];
  if (!v) return null;
  return {
    sq: (r << 3) + c,
    side: v > 0 ? 1 : -1,
    abs: Math.abs(v),
    type: game._typeChar(Math.abs(v))
  };
}

function dirsForType(type) {
  if (type === 'b') return DIAG_DIRS;
  if (type === 'r') return ORTHO_DIRS;
  if (type === 'q') return ORTHO_DIRS.concat(DIAG_DIRS);
  return [];
}

function squaresAttackedFrom(game, sq, type, side) {
  const r = sq >> 3;
  const c = sq & 7;
  const attacked = [];
  if (type === 'n') {
    for (const [dr, dc] of KNIGHT_JUMPS) {
      const p = pieceAtRC(game, r + dr, c + dc);
      if (p && p.side === -side) attacked.push(p);
    }
    return attacked;
  }
  if (type === 'p') {
    const dr = side === 1 ? 1 : -1;
    for (const dc of [-1, 1]) {
      const p = pieceAtRC(game, r + dr, c + dc);
      if (p && p.side === -side) attacked.push(p);
    }
    return attacked;
  }
  if (type === 'k') {
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        if (!dr && !dc) continue;
        const p = pieceAtRC(game, r + dr, c + dc);
        if (p && p.side === -side) attacked.push(p);
      }
    }
    return attacked;
  }
  for (const [dr, dc] of dirsForType(type)) {
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr <= 7 && nc >= 0 && nc <= 7) {
      const p = pieceAtRC(game, nr, nc);
      if (p) {
        if (p.side === -side) attacked.push(p);
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  return attacked;
}

function analyzeRayMotifs(game, sq, type, side) {
  const dirs = dirsForType(type);
  const pins = [];
  const skewers = [];
  if (!dirs.length) return { pins, skewers };
  const r = sq >> 3;
  const c = sq & 7;
  for (const [dr, dc] of dirs) {
    let nr = r + dr;
    let nc = c + dc;
    let first = null;
    let second = null;
    while (nr >= 0 && nr <= 7 && nc >= 0 && nc <= 7) {
      const p = pieceAtRC(game, nr, nc);
      if (p) {
        if (!first) {
          if (p.side === -side) first = p;
          else break;
        } else {
          if (p.side === -side) second = p;
          break;
        }
      }
      nr += dr;
      nc += dc;
    }
    if (!first || !second) continue;
    const v1 = TACTIC_VAL[first.type] || 0;
    const v2 = TACTIC_VAL[second.type] || 0;
    if (second.type === 'k' || (v2 > v1 && v2 >= 5)) {
      pins.push({
        attacker: type,
        pinned: first.type,
        pinnedSq: game._alg(first.sq),
        behind: second.type,
        behindSq: game._alg(second.sq),
        absolute: second.type === 'k'
      });
    } else if (v1 > v2 && (first.type === 'k' || (v1 >= 5 && v2 >= 3))) {
      skewers.push({
        attacker: type,
        front: first.type,
        frontSq: game._alg(first.sq),
        behind: second.type,
        behindSq: game._alg(second.sq),
        withCheck: first.type === 'k'
      });
    }
  }
  return { pins, skewers };
}

function detectDiscoveredMotifs(beforeGame, fromAlg, toAlg, moverSide) {
  const found = [];
  const fromSq = beforeGame._sq(fromAlg);
  const toSq = beforeGame._sq(toAlg);
  const fr = fromSq >> 3;
  const fc = fromSq & 7;
  const allDirs = ORTHO_DIRS.concat(DIAG_DIRS);

  for (const [dr, dc] of allDirs) {
    let br = fr - dr;
    let bc = fc - dc;
    let slider = null;
    while (br >= 0 && br <= 7 && bc >= 0 && bc <= 7) {
      const p = pieceAtRC(beforeGame, br, bc);
      if (p) {
        if (p.side === moverSide) {
          const isOrtho = dr === 0 || dc === 0;
          if (p.type === 'q' || (isOrtho && p.type === 'r') || (!isOrtho && p.type === 'b')) {
            slider = p;
          }
        }
        break;
      }
      br -= dr;
      bc -= dc;
    }
    if (!slider) continue;

    let tr = fr + dr;
    let tc = fc + dc;
    while (tr >= 0 && tr <= 7 && tc >= 0 && tc <= 7) {
      const sq = (tr << 3) + tc;
      if (sq === toSq) break;
      const p = pieceAtRC(beforeGame, tr, tc);
      if (p) {
        if (p.side === -moverSide) {
          const targetDefended = beforeGame._isAttacked(sq, -moverSide);
          const targetVal = TACTIC_VAL[p.type] || 0;
          const sliderVal = TACTIC_VAL[slider.type] || 0;
          if (p.type === 'k' || targetVal >= 5 || (targetVal >= 3 && (!targetDefended || targetVal > sliderVal))) {
            found.push({
              unleashed: slider.type,
              unleashedSq: beforeGame._alg(slider.sq),
              target: p.type,
              targetSq: beforeGame._alg(sq),
              isCheck: p.type === 'k'
            });
          }
        }
        break;
      }
      tr += dr;
      tc += dc;
    }
  }
  found.sort((a, b) => (TACTIC_VAL[b.target] || 0) - (TACTIC_VAL[a.target] || 0));
  return found;
}

function materialBalance(game, side) {
  let bal = 0;
  for (let sq = 0; sq < 64; sq += 1) {
    const v = game.boardState[sq];
    if (!v) continue;
    const s = v > 0 ? 1 : -1;
    const type = game._typeChar(Math.abs(v));
    const val = type === 'k' ? 0 : (TACTIC_VAL[type] || 0);
    bal += s * side * val;
  }
  return bal;
}

function requiredScoreCpForPiece(piece, exchangeOnly) {
  if (exchangeOnly) return 165;
  if (piece === 'q') return 750;
  if (piece === 'r') return 420;
  if (piece === 'n' || piece === 'b') return 250;
  return 9999;
}

function isForcedAgainstEscapes(afterGame, targetPieceType, moverSide, startMat, requiredCp) {
  // Check top opponent moves INCLUDING specifically moving the claimed piece type
  // out of danger. If ANY legal defense keeps moverScore below startMat + requiredCp,
  // the material win is NOT forced.
  const rawMoves = afterGame.fastMoves();
  if (!rawMoves.length) return true;

  const targetVal = TACTIC_VAL[targetPieceType] || 0;
  const candidateMap = new Map();
  const addCand = m => {
    const k = `${m.from}-${m.to}-${m.promotion || 0}`;
    if (!candidateMap.has(k)) candidateMap.set(k, m);
  };

  // 1. Safe-looking moves of the targeted piece type (escape attempts!)
  const escapes = [];
  for (const m of rawMoves) {
    const movedType = afterGame._typeChar(Math.abs(afterGame.boardState[m.from]));
    if (movedType !== targetPieceType) continue;
    afterGame._applyRaw(m, false);
    const attacked = afterGame._isAttacked(m.to, moverSide);
    const defended = afterGame._isAttacked(m.to, -moverSide);
    const evalReply = stonefishV66EvaluateRaw(afterGame);
    afterGame._undoRaw();
    const safety = attacked ? (defended ? 0 : -500) : 200;
    escapes.push({ m, sortKey: evalReply + safety });
  }
  escapes.sort((a, b) => b.sortKey - a.sortKey);
  for (const e of escapes.slice(0, 3)) addCand(e.m);

  // 2. Also check strongest general opponent defenses (checks, captures, counterattacks)
  const general = [];
  for (const m of rawMoves) {
    if (m.captured || m.promotion) {
      afterGame._applyRaw(m, false);
      const ev = stonefishV66EvaluateRaw(afterGame);
      afterGame._undoRaw();
      general.push({ m, sortKey: ev });
    }
  }
  general.sort((a, b) => b.sortKey - a.sortKey);
  for (const g of general.slice(0, 2)) addCand(g.m);

  // If the targeted piece has no safe move and no forcing capture, rely on best reply search
  if (!candidateMap.size) {
    globalThis.SF66_LAST_SEARCH = null;
    getStonefishV66Move(afterGame, { nodes: 6500 });
    const s = globalThis.SF66_LAST_SEARCH;
    const oppScore = s && Number.isFinite(s.score) ? s.score : stonefishV66EvaluateRaw(afterGame);
    const moverScore = -oppScore;
    return moverScore >= startMat * 100 + requiredCp - 20;
  }

  // Test every selected escape/counterplay reply — ALL must still leave the mover clearly winning that material
  for (const m of candidateMap.values()) {
    afterGame._applyRaw(m, false);
    const isMate = afterGame.in_check() && !hasLegalMove(afterGame);
    let moverScore;
    if (isMate) {
      moverScore = -32000;
    } else if (!hasLegalMove(afterGame) || afterGame.halfmove >= 100 || afterGame._insufficientMaterial()) {
      moverScore = 0;
    } else {
      globalThis.SF66_LAST_SEARCH = null;
      getStonefishV66Move(afterGame, { nodes: 6500 });
      const s = globalThis.SF66_LAST_SEARCH;
      // Search is from mover's perspective now (afterGame.side === moverSide)
      moverScore = s && Number.isFinite(s.score) ? s.score : stonefishV66EvaluateRaw(afterGame);
    }
    afterGame._undoRaw();

    // If the opponent found ANY defense avoiding the material loss, it's NOT forced!
    const threshold = startMat * 100 + Math.max(requiredCp - 35, targetVal >= 3 ? 210 : 140);
    if (moverScore < threshold) return false;
  }

  return true;
}

function detectForcedMaterialWin(fen, moveInfo, pv, moverColor, scoreForMover) {
  if (!moveInfo || !Array.isArray(pv) || !pv.length) return null;
  try {
    const beforeGame = new Chess(fen);
    const moverSide = moverColor === 'b' ? -1 : 1;
    const startMat = materialBalance(beforeGame, moverSide);

    // Must actually improve the deep search score over current material balance!
    // Prevents claiming "win a knight" on equal trades, positional moves, or dubious sacrifices.
    const temp = new Chess(fen);
    let biggestCaptured = null;
    let biggestCapturedVal = 0;
    let firstMovePiece = null;
    let immediate = false;
    let pvFirstRaw = null;

    for (let i = 0; i < Math.min(pv.length, 6); i += 1) {
      const step = pv[i];
      if (!step || !step.uci) break;
      const from = step.uci.slice(0, 2);
      const to = step.uci.slice(2, 4);
      const promo = step.uci[4] || undefined;
      const candidates = temp.fastMoves();
      const fromSq = temp._sq(from);
      const toSq = temp._sq(to);
      const match = candidates.find(m =>
        m.from === fromSq && m.to === toSq && (!promo || temp._typeChar(m.promotion) === promo)
      );
      if (!match) break;
      const pub = temp._publicMove(match, false);
      if (i === 0) {
        firstMovePiece = pub.piece;
        pvFirstRaw = match;
      }
      const capVal = pub.captured ? (TACTIC_VAL[pub.captured] || 0) : 0;
      if (temp.side === moverSide && capVal > biggestCapturedVal) {
        biggestCapturedVal = capVal;
        biggestCaptured = pub.captured;
        immediate = i === 0;
      }
      temp._applyRaw(match, false);
    }

    // Only claim minor piece, rook, exchange, or queen wins — never noisy speculative pawn wins
    if (!biggestCaptured || biggestCapturedVal < 3) return null;

    const endMat = materialBalance(temp, moverSide);
    const netGain = endMat - startMat;

    // Must still be up material AFTER all recaptures at the end of the 6-ply PV
    const exchangeOnly = biggestCaptured === 'r' && netGain === 2;
    if (!(netGain >= 3 || exchangeOnly)) return null;

    // Verify with the deep engine evaluation that we aren't walking into a trap/counter-capture
    const requiredCp = requiredScoreCpForPiece(biggestCaptured, exchangeOnly);
    if (Number.isFinite(scoreForMover) && scoreForMover < startMat * 100 + requiredCp) {
      return null;
    }

    // If this is a multi-move tactic (not an immediate capture right now), strictly test
    // whether the opponent can simply escape or defend against the claimed piece loss!
    if (!immediate && pvFirstRaw) {
      const afterGame = new Chess(fen);
      afterGame._applyRaw(pvFirstRaw, false);
      const forced = isForcedAgainstEscapes(afterGame, biggestCaptured, moverSide, startMat, requiredCp);
      if (!forced) return null;
    }

    return {
      piece: biggestCaptured,
      netGain,
      viaPiece: firstMovePiece,
      immediate,
      exchangeOnly,
      forced: true
    };
  } catch (_err) {
    return null;
  }
}

function detectMoveTactics(fen, moveInfo, options = {}) {
  const motifs = [];
  if (!moveInfo) return motifs;
  const { pv = [], scoreForMover = null } = options;

  try {
    const beforeGame = new Chess(fen);
    const moverSide = beforeGame.side;
    const moverColor = moverSide === 1 ? 'w' : 'b';

    if (moveInfo.givesMate) {
      motifs.push({ type: 'mate', mateIn: 1, attacker: moveInfo.piece });
      return motifs;
    }
    if (Number.isFinite(scoreForMover) && scoreForMover >= 29000) {
      const mateIn = matePliesToMoves(scoreForMover);
      if (mateIn) {
        motifs.push({ type: 'mate', mateIn, attacker: moveInfo.piece });
        return motifs;
      }
    }

    const fromSq = beforeGame._sq(moveInfo.from);
    const toSq = beforeGame._sq(moveInfo.to);
    const match = beforeGame.fastMoves().find(m =>
      m.from === fromSq && m.to === toSq && (!moveInfo.promotion || beforeGame._typeChar(m.promotion) === moveInfo.promotion)
    );
    if (!match) return motifs;

    const discovered = detectDiscoveredMotifs(beforeGame, moveInfo.from, moveInfo.to, moverSide);

    const afterGame = new Chess(fen);
    afterGame._applyRaw(match, false);
    const movedType = moveInfo.promotion || moveInfo.piece;
    const movedVal = TACTIC_VAL[movedType] || 0;
    const oppAttacksAfter = afterGame._isAttacked(toSq, -moverSide);
    const defendedAfter = afterGame._isAttacked(toSq, moverSide);

    const attacked = squaresAttackedFrom(afterGame, toSq, movedType, moverSide);
    const movedPieceGivesCheck = attacked.some(t => t.type === 'k');

    if (movedPieceGivesCheck && discovered.some(d => d.isCheck)) {
      motifs.push({ type: 'double_check', attacker: movedType });
    } else if (discovered.length) {
      const top = discovered[0];
      motifs.push({
        type: 'discovered',
        mover: moveInfo.piece,
        unleashed: top.unleashed,
        target: top.target,
        targetSq: top.targetSq,
        isCheck: top.isCheck
      });
    }

    const majorOrMinor = attacked.filter(t => t.type === 'k' || (TACTIC_VAL[t.type] || 0) >= 3);
    const safeEnoughForFork = !oppAttacksAfter || defendedAfter || moveInfo.givesCheck || majorOrMinor.some(t => (TACTIC_VAL[t.type] || 0) > movedVal);
    if (safeEnoughForFork && majorOrMinor.length >= 2) {
      majorOrMinor.sort((a, b) => (TACTIC_VAL[b.type] || 0) - (TACTIC_VAL[a.type] || 0));
      motifs.push({
        type: 'fork',
        attacker: movedType,
        targets: majorOrMinor.slice(0, 2).map(t => t.type),
        targetSqs: majorOrMinor.slice(0, 2).map(t => afterGame._alg(t.sq)),
        withCheck: majorOrMinor.some(t => t.type === 'k')
      });
    }

    const safeForSlider = !oppAttacksAfter || defendedAfter || moveInfo.givesCheck;
    if (safeForSlider) {
      const { pins, skewers } = analyzeRayMotifs(afterGame, toSq, movedType, moverSide);
      if (pins.length) {
        pins.sort((a, b) => (b.absolute ? 1 : 0) - (a.absolute ? 1 : 0) || (TACTIC_VAL[b.behind] || 0) - (TACTIC_VAL[a.behind] || 0));
        motifs.push({ type: 'pin', ...pins[0] });
      }
      if (skewers.length) {
        skewers.sort((a, b) => (b.withCheck ? 1 : 0) - (a.withCheck ? 1 : 0) || (TACTIC_VAL[b.front] || 0) - (TACTIC_VAL[a.front] || 0));
        motifs.push({ type: 'skewer', ...skewers[0] });
      }
    }

    const forcedWin = detectForcedMaterialWin(fen, moveInfo, pv, moverColor, scoreForMover);
    if (forcedWin) {
      motifs.push({ type: 'win_material', ...forcedWin });
    } else if (moveInfo.captured && (TACTIC_VAL[moveInfo.captured] || 0) >= 3 && (!oppAttacksAfter || defendedAfter)) {
      const startMat = materialBalance(beforeGame, moverSide);
      const capVal = TACTIC_VAL[moveInfo.captured] || 0;
      const capturedWasUndefended = !beforeGame._isAttacked(toSq, -moverSide);
      const netImmediate = capVal - (oppAttacksAfter ? movedVal : 0);
      const scoreMatchesGain = !Number.isFinite(scoreForMover) || scoreForMover >= startMat * 100 + Math.max(150, netImmediate * 100 - 80);
      if (scoreMatchesGain && (capturedWasUndefended || capVal > movedVal)) {
        motifs.push({
          type: 'win_material',
          piece: moveInfo.captured,
          netGain: netImmediate,
          viaPiece: moveInfo.piece,
          immediate: true,
          exchangeOnly: capVal === 5 && oppAttacksAfter && movedVal === 3,
          forced: true
        });
      }
    }

    if (moveInfo.promotion) {
      motifs.push({ type: 'promotion', piece: moveInfo.promotion });
    } else if (moveInfo.piece === 'p') {
      const rank = Number(moveInfo.to[1]);
      if ((moverSide === 1 && rank === 7) || (moverSide === -1 && rank === 2)) {
        motifs.push({ type: 'promotion_threat', square: moveInfo.to });
      }
    }

    for (const target of attacked) {
      if (!['q', 'r', 'b', 'n'].includes(target.type)) continue;
      if ((TACTIC_VAL[target.type] || 0) < 3) continue;
      const targetAlg = afterGame._alg(target.sq);
      if (motifs.some(m => m.type === 'fork' && Array.isArray(m.targetSqs) && m.targetSqs.includes(targetAlg))) {
        continue;
      }
      const enemyMoves = afterGame.fastMoves().filter(m => m.from === target.sq);
      const safeEscapes = enemyMoves.filter(m => {
        const destVal = m.captured ? (TACTIC_VAL[afterGame._typeChar(m.captured)] || 0) : 0;
        afterGame._applyRaw(m, false);
        const underAttack = afterGame._isAttacked(m.to, moverSide);
        afterGame._undoRaw();
        return !underAttack || destVal >= (TACTIC_VAL[target.type] || 0);
      });
      if (safeEscapes.length === 0 && !afterGame._isAttacked(toSq, -moverSide)) {
        motifs.push({ type: 'trapped', attacker: movedType, piece: target.type, square: targetAlg });
        break;
      }
    }
  } catch (_err) {
    // Never fail coaching output due to a heuristic scan
  }

  return motifs;
}

function detectThreat(fen, playerSide) {
  // Only check opponent threat when it's the player's turn and player is not in check
  try {
    const current = new Chess(fen);
    if (current.side !== playerSide) return null;
    if (current.in_check()) return null;
    const nullFen = makeNullMoveFen(fen);
    if (!nullFen) return null;
    const nullGame = new Chess(nullFen);
    if (nullGame.in_check()) return null; // Illegal null move (would leave king hanging)

    const baselineWhite = Math.round(stonefishV66EvaluateRaw(current) * current.side);
    globalThis.SF66_LAST_SEARCH = null;
    const threatMove = getStonefishV66Move(nullGame, { nodes: 9000 });
    const threatSearch = globalThis.SF66_LAST_SEARCH;
    if (!threatMove) return null;

    const threatWhite = threatSearch && Number.isFinite(threatSearch.score)
      ? Math.round(threatSearch.score * nullGame.side)
      : Math.round(stonefishV66EvaluateRaw(nullGame) * nullGame.side);

    // Threat value measured in how much better it gets for the opponent if player passes
    const gainForOpponent = (baselineWhite - threatWhite) * playerSide;
    const rawMatch = threatMove._raw || nullGame.fastMoves().find(m => {
      const p = nullGame._publicMove(m, false);
      return p.from === threatMove.from && p.to === threatMove.to && (p.promotion || '') === (threatMove.promotion || '');
    });
    const info = rawMatch ? publicSanForRaw(nullGame, rawMatch) : null;
    if (!info) return null;

    // Report if opponent wins material, gives dangerous check, mates, or gains >= 110cp
    if (gainForOpponent >= 100 || info.givesMate || (info.captured && gainForOpponent >= 60)) {
      const threatTactics = detectMoveTactics(nullFen, info, { scoreForMover: -threatWhite * playerSide });
      const threatPv = buildPrincipalLine(nullFen, info.uci, 4);
      return {
        san: info.san,
        uci: info.uci,
        from: info.from,
        to: info.to,
        piece: info.piece,
        captured: info.captured,
        givesCheck: info.givesCheck,
        givesMate: info.givesMate,
        gainCp: Math.max(0, Math.round(gainForOpponent)),
        tactics: threatTactics,
        pv: threatPv
      };
    }
    return null;
  } catch (_err) {
    return null;
  }
}

function normalizeSanForMatch(san) {
  return String(san || '').replace(/[+#!?]+$/g, '').trim();
}

function findRawMoveForLogEntry(game, entry) {
  if (!entry) return null;
  const rawMoves = game.fastMoves();
  if (entry.from && entry.to) {
    const fromSq = game._sq(entry.from);
    const toSq = game._sq(entry.to);
    const promo = entry.promotion ? String(entry.promotion).toLowerCase() : null;
    const match = rawMoves.find(m =>
      m.from === fromSq && m.to === toSq && (!promo || game._typeChar(m.promotion) === promo)
    );
    if (match) return match;
  }
  const targetSan = normalizeSanForMatch(entry.san);
  if (targetSan) {
    for (const raw of rawMoves) {
      const info = publicSanForRaw(game, raw);
      if (info && normalizeSanForMatch(info.san) === targetSan) return raw;
    }
  }
  return null;
}

function moveAccuracyFromLoss(lossCp, playedBest) {
  if (playedBest || lossCp <= 0) return 100;
  const clamped = Math.min(lossCp, 900);
  const acc = 103.1668 * Math.exp(-0.004354 * clamped) - 3.1669;
  return Math.max(0, Math.min(100, Math.round(acc)));
}

function gradeReviewLoss(lossCp, playedBest) {
  if (playedBest || lossCp <= 20) return { grade: 'best', label: 'Best' };
  if (lossCp <= 60) return { grade: 'good', label: 'Good' };
  if (lossCp <= 135) return { grade: 'inaccuracy', label: 'Inaccuracy' };
  if (lossCp <= 280) return { grade: 'mistake', label: 'Mistake' };
  return { grade: 'blunder', label: 'Blunder' };
}

function clampEvalForReview(score) {
  if (score >= 29000) return 1000;
  if (score <= -29000) return -1000;
  return Math.max(-900, Math.min(900, score));
}

function evalPositionSnapshot(game, nodeBudget) {
  const rootSide = game.side;
  const checkmate = game.in_check() && !hasLegalMove(game);
  const drawn = !checkmate && (
    game.halfmove >= 100 ||
    game._insufficientMaterial() ||
    !hasLegalMove(game)
  );
  if (checkmate) {
    return {
      terminal: 'checkmate',
      whiteScore: rootSide === 1 ? -32000 : 32000,
      bestInfo: null,
      rawScore: -32000
    };
  }
  if (drawn) {
    return {
      terminal: 'draw',
      whiteScore: 0,
      bestInfo: null,
      rawScore: 0
    };
  }
  globalThis.SF66_LAST_SEARCH = null;
  const bestMoveObj = getStonefishV66Move(game, { nodes: nodeBudget });
  const search = globalThis.SF66_LAST_SEARCH || {};
  const bestScoreRaw = Number.isFinite(search.score) ? search.score : stonefishV66EvaluateRaw(game);
  const whiteScore = Math.round(bestScoreRaw * rootSide);
  const bestUci = moveToUci(bestMoveObj);
  const bestRaw = bestMoveObj && bestMoveObj._raw
    ? bestMoveObj._raw
    : game.fastMoves().find(m => {
      const p = game._publicMove(m, false);
      return `${p.from}${p.to}${p.promotion || ''}` === bestUci;
    });
  const bestInfo = bestRaw ? publicSanForRaw(game, bestRaw) : null;
  return {
    terminal: null,
    whiteScore,
    bestInfo,
    rawScore: bestScoreRaw
  };
}

function buildReviewTakeaways({ playerMoves, counts, reason, playerLost, playerWon, playerAccuracy }) {
  const takeaways = [];
  if (!playerMoves.length) {
    return ['Play a few moves to generate a full post-game review.'];
  }

  const openingMoves = playerMoves.filter(m => m.moveNumber <= 8);
  const midMoves = playerMoves.filter(m => m.moveNumber > 8 && m.moveNumber <= 24);
  const endMoves = playerMoves.filter(m => m.moveNumber > 24);
  const avg = list => list.length
    ? Math.round(list.reduce((s, m) => s + m.accuracy, 0) / list.length)
    : null;

  const missedTactics = playerMoves.filter(m =>
    (m.grade === 'mistake' || m.grade === 'blunder') && m.missedMotif && ['mate', 'fork', 'pin', 'skewer', 'discovered', 'win_material'].includes(m.missedMotif.type)
  );
  const allowedTactics = playerMoves.filter(m =>
    (m.grade === 'mistake' || m.grade === 'blunder') && m.allowedMotif && ['mate', 'fork', 'pin', 'skewer', 'discovered', 'win_material'].includes(m.allowedMotif.type)
  );

  if (counts.blunder === 0 && counts.mistake === 0) {
    takeaways.push(playerWon
      ? `Clean, disciplined game (${playerAccuracy}% accuracy) with no major slips — great control from start to finish.`
      : `Very steady play (${playerAccuracy}% accuracy) with no big blunders. Next step is finding sharper winning chances in tight spots.`);
  } else if (allowedTactics.some(m => m.allowedMotif.type === 'mate')) {
    takeaways.push('Check opponent checks first every turn — a forcing attack against your king decided the game.');
  } else if (allowedTactics.length >= 1) {
    const labelMap = { fork: 'forks', pin: 'pins', skewer: 'skewers', discovered: 'discovered attacks', win_material: 'hanging material' };
    const topType = allowedTactics[0].allowedMotif.type;
    takeaways.push(`Watch out for opponent ${labelMap[topType] || 'tactics'} — pause before committing and ask what your opponent threatens next.`);
  } else if (counts.blunder >= 2) {
    takeaways.push(`You had ${counts.blunder} major swings. A quick check for undefended pieces before each move will cut those right down.`);
  }

  if (missedTactics.length >= 1 && takeaways.length < 3) {
    const labelMap = { mate: 'forced mates', fork: 'forks', pin: 'pins', skewer: 'skewers', discovered: 'discovered attacks', win_material: 'free material' };
    const t = missedTactics[0].missedMotif.type;
    takeaways.push(`Look for ${labelMap[t] || 'tactical shots'} earlier — you had at least one sharp winning idea waiting on the board.`);
  }

  const openAvg = avg(openingMoves);
  const midAvg = avg(midMoves);
  const endAvg = avg(endMoves);
  const phases = [
    openAvg !== null && openingMoves.length >= 3 ? { name: 'opening', score: openAvg } : null,
    midAvg !== null && midMoves.length >= 4 ? { name: 'middlegame', score: midAvg } : null,
    endAvg !== null && endMoves.length >= 4 ? { name: 'endgame', score: endAvg } : null
  ].filter(Boolean);

  if (phases.length >= 2 && takeaways.length < 3) {
    phases.sort((a, b) => a.score - b.score);
    const weakest = phases[0];
    const strongest = phases[phases.length - 1];
    if (strongest.score - weakest.score >= 12) {
      takeaways.push(`Your strongest stretch was the ${strongest.name} (${strongest.score}%), while the ${weakest.name} (${weakest.score}%) cost the most points.`);
    }
  }

  if (!takeaways.length) {
    takeaways.push(playerLost
      ? 'Review the turning points below — fixing just one or two swings flips games like this around.'
      : reason === 'draw'
        ? 'Evenly matched fight. Revisit the key moments below to spot where you could press harder.'
        : 'Strong result — compare your best finds with the moments where pressure slipped.');
  }

  return takeaways.slice(0, 3);
}

async function reviewFullGame(data) {
  const { requestId, key, initialFen, moves = [], playerColor, resultLabel, reason, winner } = data || {};
  if (Number.isFinite(requestId) && requestId < latestRequestId) return;

  try {
    const startFen = initialFen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const temp = new Chess(startFen);
    const playerSide = playerColor === 'b' ? -1 : 1;
    const totalPlies = Array.isArray(moves) ? moves.length : 0;

    if (!totalPlies) {
      self.postMessage({
        requestId,
        key,
        mode: 'game_review',
        error: 'No moves to review.'
      });
      return;
    }

    const nodeBudget = totalPlies > 80 ? 3500 : totalPlies > 50 ? 4500 : 6000;
    const snapshots = [];
    const playedInfos = [];
    const fens = [];

    // Evaluate starting position
    fens.push(temp.fen());
    snapshots.push(evalPositionSnapshot(temp, nodeBudget));

    for (let i = 0; i < totalPlies; i += 1) {
      if (Number.isFinite(requestId) && requestId < latestRequestId) return;
      const entry = moves[i];
      const raw = findRawMoveForLogEntry(temp, entry);
      if (!raw) break;
      const info = publicSanForRaw(temp, raw);
      const color = temp.turn();
      const moveNumber = temp.fullmove;
      playedInfos.push({
        ply: i + 1,
        moveNumber,
        color,
        info,
        fenBefore: fens[i]
      });
      temp._applyRaw(raw, false);
      fens.push(temp.fen());
      snapshots.push(evalPositionSnapshot(temp, nodeBudget));

      if (i % 4 === 3 || i === totalPlies - 1) {
        self.postMessage({
          requestId,
          key,
          mode: 'game_review_progress',
          done: i + 1,
          total: totalPlies
        });
      }
    }

    const evalSeries = snapshots.map((s, idx) => ({
      ply: idx,
      whiteScore: s.whiteScore,
      displayCp: clampEvalForReview(s.whiteScore)
    }));

    const analyzedMoves = [];
    const counts = { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
    const oppCounts = { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };

    for (let i = 0; i < playedInfos.length; i += 1) {
      const p = playedInfos[i];
      const before = snapshots[i];
      const after = snapshots[i + 1];
      if (!before || !after) continue;

      const moverSide = p.color === 'b' ? -1 : 1;
      const isPlayer = moverSide === playerSide;
      const playedSameAsBest = Boolean(before.bestInfo && p.info.uci === before.bestInfo.uci);

      const beforeMover = before.whiteScore * moverSide;
      const afterMover = after.whiteScore * moverSide;
      const rawLoss = Math.max(0, Math.round(beforeMover - afterMover));
      // Normalize massive mate-number transitions so losing a mate-in-4 to mate-in-5 isn't a "blunder"
      let effectiveLoss = playedSameAsBest ? 0 : rawLoss;
      if (!playedSameAsBest && beforeMover >= 29000 && afterMover >= 29000) {
        effectiveLoss = 0;
      } else if (!playedSameAsBest && beforeMover <= -29000 && afterMover <= -29000) {
        effectiveLoss = 0;
      } else if (!playedSameAsBest && beforeMover >= 29000 && afterMover < 29000) {
        // Missed a forced mate!
        effectiveLoss = afterMover >= 350 ? 180 : 420;
      } else if (!playedSameAsBest && afterMover <= -29000 && beforeMover > -29000) {
        // Walked into a forced mate!
        effectiveLoss = 650;
      } else {
        effectiveLoss = Math.min(effectiveLoss, 1200);
      }

      const { grade, label } = gradeReviewLoss(effectiveLoss, playedSameAsBest);
      const accuracy = moveAccuracyFromLoss(effectiveLoss, playedSameAsBest);

      if (isPlayer) counts[grade] += 1;
      else oppCounts[grade] += 1;

      let missedMotif = null;
      let allowedMotif = null;
      let foundMotif = null;

      if (isPlayer && (grade === 'mistake' || grade === 'blunder' || (grade === 'inaccuracy' && beforeMover >= 29000))) {
        if (before.bestInfo) {
          const missed = detectMoveTactics(p.fenBefore, before.bestInfo, { scoreForMover: beforeMover });
          missedMotif = missed[0] || null;
        }
        if (after.bestInfo && afterMover < 0) {
          const allowed = detectMoveTactics(fens[i + 1], after.bestInfo, { scoreForMover: -afterMover });
          allowedMotif = allowed[0] || null;
        }
      } else if (isPlayer && grade === 'best') {
        const found = detectMoveTactics(p.fenBefore, p.info, { scoreForMover: beforeMover });
        foundMotif = found.find(m => ['mate', 'double_check', 'fork', 'pin', 'skewer', 'discovered', 'trapped', 'win_material', 'promotion'].includes(m.type)) || null;
      }

      // Track eval swing for picking the player's sharpest moment
      const swingImpact = isPlayer
        ? (foundMotif ? 300 : 0) + (beforeMover >= 29000 && afterMover >= 29000 ? 250 : 0) + (playedSameAsBest ? 60 : 0) - Math.max(-50, Math.min(50, effectiveLoss))
        : 0;

      analyzedMoves.push({
        ply: p.ply,
        moveNumber: p.moveNumber,
        color: p.color,
        isPlayer,
        san: p.info.san,
        uci: p.info.uci,
        bestSan: before.bestInfo ? before.bestInfo.san : null,
        bestUci: before.bestInfo ? before.bestInfo.uci : null,
        whiteScoreBefore: before.whiteScore,
        whiteScoreAfter: after.whiteScore,
        displayCp: clampEvalForReview(after.whiteScore),
        lossCp: effectiveLoss,
        accuracy,
        grade,
        label,
        missedMotif,
        allowedMotif,
        foundMotif,
        swingImpact
      });
    }

    const playerMoves = analyzedMoves.filter(m => m.isPlayer);
    const oppMoves = analyzedMoves.filter(m => !m.isPlayer);
    const playerAccuracy = playerMoves.length
      ? Math.round(playerMoves.reduce((sum, m) => sum + m.accuracy, 0) / playerMoves.length)
      : 0;
    const oppAccuracy = oppMoves.length
      ? Math.round(oppMoves.reduce((sum, m) => sum + m.accuracy, 0) / oppMoves.length)
      : 0;

    // Pick best player moment (prefer genuine tactical find or sharp winning move)
    const bestCandidates = playerMoves
      .filter(m => m.grade === 'best' && (m.foundMotif || m.moveNumber >= 4))
      .sort((a, b) => b.swingImpact - a.swingImpact || a.moveNumber - b.moveNumber);
    const bestMoment = bestCandidates.length && (bestCandidates[0].foundMotif || bestCandidates[0].swingImpact >= 60)
      ? bestCandidates[0]
      : null;

    // Pick up to 3 biggest player mistakes/blunders/inaccuracies
    const negativeMoments = playerMoves
      .filter(m => ['blunder', 'mistake', 'inaccuracy'].includes(m.grade) && m.lossCp >= 90)
      .sort((a, b) => {
        const w = m => m.lossCp + (m.allowedMotif?.type === 'mate' ? 300 : 0) + (m.missedMotif?.type === 'mate' ? 280 : 0);
        return w(b) - w(a);
      })
      .slice(0, 3);

    const keyMoments = [];
    if (bestMoment) keyMoments.push({ kind: 'best', ...bestMoment });
    for (const m of negativeMoments) {
      keyMoments.push({ kind: m.grade, ...m });
    }
    keyMoments.sort((a, b) => a.ply - b.ply);

    const takeaways = buildReviewTakeaways({
      playerMoves,
      counts,
      reason,
      playerLost: winner === 'opponent',
      playerWon: winner === 'player',
      playerAccuracy
    });

    self.postMessage({
      requestId,
      key,
      mode: 'game_review',
      resultLabel: resultLabel || 'Game complete',
      reason: reason || 'finished',
      winner: winner || 'draw',
      totalMoves: playerMoves.length,
      playerAccuracy,
      oppAccuracy,
      counts,
      oppCounts,
      evalSeries,
      moves: analyzedMoves,
      keyMoments,
      takeaways
    });
  } catch (error) {
    self.postMessage({
      requestId,
      key,
      mode: 'game_review',
      error: error instanceof Error ? error.stack || error.message : String(error)
    });
  }
}

async function analyzePosition(data) {
  const { requestId, key, fen, playerColor, mode } = data || {};
  // Skip stale queued requests so rapid moves stay snappy
  if (Number.isFinite(requestId) && requestId < latestRequestId) return;

  try {
    const game = hydrateGame(data);
    const rootSide = game.side;
    const playerSide = playerColor === 'b' ? -1 : 1;
    const isPlayersTurn = rootSide === playerSide;

    const checkmate = game.in_check() && !hasLegalMove(game);
    const drawn = !checkmate && (
      game.halfmove >= 100 ||
      game._insufficientMaterial() ||
      (game.positionCounts.get(game.fastPositionKey()) || 0) >= 3 ||
      !hasLegalMove(game)
    );

    if (checkmate || drawn) {
      const whiteScore = checkmate ? (rootSide === 1 ? -32000 : 32000) : 0;
      self.postMessage({
        requestId,
        key,
        fen,
        mode: mode || 'position',
        terminal: checkmate ? 'checkmate' : 'draw',
        rootSide,
        whiteScore,
        playerScore: whiteScore * playerSide,
        depth: 0,
        nodes: 0,
        ms: 0,
        bestMove: null,
        candidates: [],
        pv: [],
        threat: null,
        tactics: [],
        inCheck: game.in_check(),
        isPlayersTurn
      });
      return;
    }

    const started = performance.now();
    // Main Stonefish v6.6 analysis — deep enough to catch tactics, fast enough to feel live
    const primaryNodes = mode === 'review' ? 14000 : 28000;
    globalThis.SF66_LAST_SEARCH = null;
    const bestMoveObj = getStonefishV66Move(game, { nodes: primaryNodes });
    const search = globalThis.SF66_LAST_SEARCH || {};
    if (game.side !== rootSide || game.fen() !== fen) {
      throw new Error('Coach search mutated the root position');
    }

    // Check again if superseded before spending time on extras
    if (Number.isFinite(requestId) && requestId < latestRequestId) return;

    const bestUci = moveToUci(bestMoveObj);
    const bestScoreRaw = Number.isFinite(search.score)
      ? search.score
      : stonefishV66EvaluateRaw(game);
    const whiteScore = Math.round(bestScoreRaw * rootSide);
    const bestRaw = bestMoveObj && bestMoveObj._raw
      ? bestMoveObj._raw
      : game.fastMoves().find(m => {
        const p = game._publicMove(m, false);
        return `${p.from}${p.to}${p.promotion || ''}` === bestUci;
      });
    const bestInfo = bestRaw ? publicSanForRaw(game, bestRaw) : null;

    const candidates = [];
    if (bestInfo) {
      candidates.push({
        ...bestInfo,
        whiteScore,
        playerScore: whiteScore * playerSide,
        deltaCp: 0,
        isBest: true
      });
    }

    let pv = [];
    let threat = null;
    let tactics = [];

    // Only compute extra candidates, PV, tactics, and threat during active turn coaching
    if (mode !== 'review') {
      const extras = pickQuickCandidates(game, bestUci, 2);
      const seen = new Set(bestUci ? [bestUci] : []);
      for (const extra of extras) {
        if (Number.isFinite(requestId) && requestId < latestRequestId) return;
        if (seen.has(extra.uci)) continue;
        seen.add(extra.uci);
        const info = publicSanForRaw(game, extra.raw);
        if (!info) continue;
        const ev = evalMoveWithV66(game, extra.raw, 6500);
        const sideScoreWhite = ev.scoreWhite;
        // Delta relative to best move from side-to-move's perspective (<= 0 usually)
        const deltaCp = Math.round((sideScoreWhite - whiteScore) * rootSide);
        candidates.push({
          ...info,
          whiteScore: sideScoreWhite,
          playerScore: sideScoreWhite * playerSide,
          deltaCp,
          isBest: false
        });
      }

      // Sort by side-to-move strength in case shallow extra uncovered a surprise
      candidates.sort((a, b) => (b.whiteScore - a.whiteScore) * rootSide);
      if (candidates.length) {
        const topWhite = candidates[0].whiteScore;
        candidates.forEach((c, idx) => {
          c.isBest = idx === 0;
          c.deltaCp = Math.round((c.whiteScore - topWhite) * rootSide);
        });
      }

      const finalBest = candidates[0] || bestInfo;
      pv = finalBest ? buildPrincipalLine(fen, finalBest.uci, 6) : [];

      const finalWhiteScore = candidates.length ? candidates[0].whiteScore : whiteScore;
      tactics = finalBest
        ? detectMoveTactics(fen, finalBest, { pv, scoreForMover: finalWhiteScore * rootSide })
        : [];

      if (isPlayersTurn && !(finalBest && finalBest.givesMate)) {
        threat = detectThreat(fen, playerSide);
      }
    }

    const finalWhiteScore = candidates.length ? candidates[0].whiteScore : whiteScore;
    const elapsed = performance.now() - started;

    self.postMessage({
      requestId,
      key,
      fen,
      mode: mode || 'position',
      terminal: null,
      rootSide,
      whiteScore: finalWhiteScore,
      playerScore: finalWhiteScore * playerSide,
      depth: Number.isFinite(search.depth) ? search.depth : 0,
      nodes: Number.isFinite(search.nodes) ? search.nodes : 0,
      ms: Math.round(elapsed),
      bestMove: candidates[0] || bestInfo || null,
      candidates,
      pv,
      threat,
      tactics,
      inCheck: game.in_check(),
      isPlayersTurn
    });
  } catch (error) {
    self.postMessage({
      requestId,
      key,
      fen,
      mode: mode || 'position',
      error: error instanceof Error ? error.stack || error.message : String(error)
    });
  }
}
