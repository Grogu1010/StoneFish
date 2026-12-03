// Stonefish_v6.2 Zero — native position recovery and exact basic endgames.

(function initStonefishV62Zero(globalScope) {
  'use strict';

  let engine;
  let recoveryEngine;

  function inspectMaterial(game) {
    let phase = 0;
    let nonKingPieces = 0;
    let queens = 0;

    for (let square = 0; square < 64; square += 1) {
      const piece = game.boardState[square];
      if (!piece) continue;

      const type = Math.abs(piece);
      if (type === 6) continue;

      nonKingPieces += 1;
      if (type === 2 || type === 3) phase += 1;
      else if (type === 4) phase += 2;
      else if (type === 5) {
        phase += 4;
        queens += 1;
      }
    }

    return {
      phase,
      nonKingPieces,
      endgame: (phase <= 8 && nonKingPieces <= 12)
        || (queens === 0 && phase <= 10 && nonKingPieces <= 18)
    };
  }

  function getEndgameSearchOptions(material) {
    // Fewer pieces usually mean deeper useful search per node, and king/pawn
    // endings demand accurate distant-passer and opposition calculations.
    if (material.nonKingPieces <= 5) {
      return {
        maxDepth: 22,
        maxTimeMs: 700,
        useStaticEvalForPlan: true,
        verifyFinalists: true,
        softNodes: 1800000,
        hardNodes: 6000000
      };
    }

    if (material.nonKingPieces <= 9) {
      return {
        maxDepth: 20,
        maxTimeMs: 500,
        useStaticEvalForPlan: true,
        verifyFinalists: true,
        softNodes: 1400000,
        hardNodes: 4800000
      };
    }

    return {
      maxDepth: 19,
      maxTimeMs: 350,
      useStaticEvalForPlan: true,
        verifyFinalists: true,
      softNodes: 1100000,
      hardNodes: 3600000
    };
  }


  const threePieceTables = new Map();

  function buildThreePieceTable(type) {
    if (threePieceTables.has(type)) return threePieceTables.get(type);
    const queen = type === 1 ? buildThreePieceTable(5) : null;
    const rook = type === 1 ? buildThreePieceTable(4) : null;
    const values = new Int8Array(1 << 19);
    const kingSteps = Array.from({ length: 64 }, (_, from) =>
      Array.from({ length: 64 }, (_, to) => to)
        .filter(to => to !== from && kingDistance(from, to) === 1)
    );

    function attacks(from, to, blocker) {
      const df = (to & 7) - (from & 7);
      const dr = (to >> 3) - (from >> 3);
      if (type === 1) return dr === 1 && Math.abs(df) === 1;
      if (df !== 0 && dr !== 0 && (type === 4 || Math.abs(df) !== Math.abs(dr))) return false;
      const step = Math.sign(df) + 8 * Math.sign(dr);
      for (let square = from + step; square !== to; square += step) {
        if (square === blocker) return false;
      }
      return true;
    }

    // Cache the legal edges once. Position indices encode the extra piece,
    // attacking king, defending king and whether the defender is to move.
    const offsets = new Uint32Array(values.length + 1);
    const edges = [];
    for (let piece = 0; piece < 64; piece += 1) {
      for (let attacker = 0; attacker < 64; attacker += 1) {
        for (let defender = 0; defender < 64; defender += 1) {
          const index = threePieceIndex(piece, attacker, defender, false);
          offsets[index] = edges.length;
          if (piece === attacker || piece === defender || kingDistance(attacker, defender) <= 1
            || (type === 1 && (piece < 8 || piece >= 56))) {
            offsets[index + 1] = edges.length;
            continue;
          }

          const check = attacks(piece, defender, attacker);
          if (!check) {
            for (const target of kingSteps[attacker]) {
              if (target !== piece && kingDistance(target, defender) > 1) {
                edges.push(threePieceIndex(piece, target, defender, true));
              }
            }
            if (type === 1) {
              const target = piece + 8;
              if (target !== attacker && target !== defender) {
                if (target >= 56) {
                  // Minor promotions cannot force mate against a bare king.
                  const next = threePieceIndex(target, attacker, defender, true);
                  edges.push(-1 - Math.max(queen[next], rook[next]));
                } else {
                  edges.push(threePieceIndex(target, attacker, defender, true));
                  if (piece < 16 && target + 8 !== attacker && target + 8 !== defender) {
                    edges.push(threePieceIndex(target + 8, attacker, defender, true));
                  }
                }
              }
            } else {
              for (let target = 0; target < 64; target += 1) {
                if (target !== piece && target !== attacker && target !== defender
                  && attacks(piece, target, attacker) && attacks(piece, target, defender)) {
                  edges.push(threePieceIndex(target, attacker, defender, true));
                }
              }
            }
          }

          offsets[index + 1] = edges.length;
          for (const target of kingSteps[defender]) {
            if (kingDistance(attacker, target) <= 1) continue;
            if (target === piece) edges.push(-1); // Capturing leaves bare kings.
            else if (!attacks(piece, target, attacker)) {
              edges.push(threePieceIndex(piece, attacker, target, false));
            }
          }
          if (check && edges.length === offsets[index + 1]) values[index + 1] = 1;
        }
      }
    }
    offsets[values.length] = edges.length;

    // Work backwards from checkmate, one ply at a time. An attacker needs
    // one winning continuation. A defender must have no escape to a draw.
    // A value of zero means draw, otherwise it encodes distance to mate + 1.
    for (let distance = 2; distance <= 101; distance += 1) {
      let changed = false;
      for (let index = 0; index < values.length; index += 1) {
        const end = offsets[index + 1];
        if (values[index] || offsets[index] === end) continue;
        const defending = (index & 1) !== 0;
        let won = defending;
        for (let edge = offsets[index]; edge < end; edge += 1) {
          const next = edges[edge];
          const value = next < 0 ? -1 - next : values[next];
          const childWin = value > 0 && value < distance;
          if (childWin !== defending) {
            won = childWin;
            break;
          }
        }
        if (won) {
          values[index] = distance;
          changed = true;
        }
      }
      // Pawn promotions lead into separately solved tables, so a layer
      // with no new pawn wins can still be followed by winning layers.
      if (!changed && type !== 1) break;
    }

    threePieceTables.set(type, values);
    return values;
  }

  function kingDistance(a, b) {
    return Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
  }

  function threePieceIndex(piece, attacker, defender, defending) {
    return (piece << 13) | (attacker << 7) | (defender << 1) | Number(defending);
  }

  function findThreePieceMove(game) {
    const piece = game.boardState.findIndex(value => value !== 0 && Math.abs(value) !== 6);
    const type = Math.abs(game.boardState[piece]);
    if ((type !== 1 && type !== 4 && type !== 5) || game.castling) return null;

    const moves = game.fastMoves();
    if (moves.length === 0 || game.halfmove >= 100) return null;

    const attacker = Math.sign(game.boardState[piece]);
    const defending = game.side !== attacker;
    const flip = attacker === 1 ? 0 : 56;
    const table = buildThreePieceTable(type);
    let best = null;
    let bestScore = -Infinity;

    for (const move of moves) {
      game.fastApply(move);
      try {
        const pieceSquare = move.from === piece ? move.to : piece;
        const remains = Math.sign(game.boardState[pieceSquare]) === attacker;
        const nextTable = move.promotion && (move.promotion === 4 || move.promotion === 5)
          ? buildThreePieceTable(move.promotion)
          : table;
        let distance = remains && (!move.promotion || move.promotion >= 4)
          ? nextTable[threePieceIndex(pieceSquare ^ flip, game.kingSq[attacker] ^ flip,
            game.kingSq[-attacker] ^ flip, !defending)]
          : 0;
        const repeats = (game.positionCounts.get(game.fastPositionKey()) || 0) >= 2;
        if (distance > 1 && repeats) distance = 0;
        if (distance > 1 && game.halfmove + distance - 1 > 100) {
          // Mate distance is a safe bound, but a pawn move may reset the
          // clock before mate. Let the clock-aware native search handle it.
          if (type === 1 && remains && !move.promotion && game.halfmove < 100) return null;
          distance = 0;
        }
        const immediateDraw = !remains || repeats || game.halfmove >= 100;
        const score = distance === 0
          ? Number(immediateDraw)
          : (defending ? -1 : 1) * (128 - distance);
        if (score > bestScore) {
          bestScore = score;
          best = move;
        }
      } finally {
        game.fastUndo();
      }
    }
    return game._publicMove(best, false);
  }

  // A legal pawn capture leaves insufficient material. The promotion
  // corner is also a fortress when the bishop cannot attack that square.
  function findWrongColorRookPawnDefence(game) {
    if (!game || !game.boardState || typeof game.fastMoves !== 'function'
      || typeof game._publicMove !== 'function') return null;

    const board = game.boardState;
    let pawnSquare = -1;
    let pawnSide = 0;
    let bishopSquare = -1;

    for (let square = 0; square < 64; square += 1) {
      const piece = board[square];
      if (!piece) continue;
      const type = Math.abs(piece);
      if (type === 6) continue;

      if (type === 1 && pawnSquare < 0) {
        pawnSquare = square;
        pawnSide = Math.sign(piece);
      } else if (type === 3 && bishopSquare < 0) {
        bishopSquare = square;
        if (pawnSide && Math.sign(piece) !== pawnSide) return null;
      } else {
        return null;
      }
    }

    if (pawnSquare < 0 || bishopSquare < 0) return null;
    if (Math.sign(board[bishopSquare]) !== pawnSide) return null;

    const file = pawnSquare & 7;
    if (file !== 0 && file !== 7) return null;

    if (game.side !== -pawnSide) return null;

    const promotionSquare = pawnSide === 1 ? file + 56 : file;
    const bishopColor = ((bishopSquare & 7) + (bishopSquare >> 3)) & 1;
    const promotionColor = ((promotionSquare & 7) + (promotionSquare >> 3)) & 1;
    if (bishopColor === promotionColor) return null;

    const moves = game.fastMoves();
    const capture = moves.find(move => move.to === pawnSquare);
    if (capture) return { move: capture, strategy: 'wrong-colour-bishop rook-pawn draw capture' };

    const corner = moves.find(move => move.to === promotionSquare);
    if (corner) return { move: corner, strategy: 'wrong-colour-bishop rook-pawn fortress' };

    if (game.kingSq[game.side] === promotionSquare && moves.length > 0) {
      return { move: moves[0], strategy: 'wrong-colour-bishop rook-pawn fortress' };
    }
    return null;
  }

  // Prove forcing saves with legal moves and exact game history. An
  // exhausted budget or a quiet continuation cannot establish a draw.
  function findForcingSave(game) {
    const rootSide = game.side;
    let remaining = 3500;

    function outcome(depth, forceCheck) {
      if (--remaining < 0) return -1;
      const checked = game.in_check();
      if (forceCheck && !checked && game.halfmove < 100
        && (game.positionCounts.get(game.fastPositionKey()) || 0) < 3
        && !game._insufficientMaterial()) {
        return game.fastMoves().length === 0 ? 0 : -1;
      }

      const moves = game.fastMoves();
      if (!moves.length) return checked ? (game.side === rootSide ? -1 : 1) : 0;
      if (game.halfmove >= 100 || game._insufficientMaterial()
        || (game.positionCounts.get(game.fastPositionKey()) || 0) >= 3) return 0;
      if (depth === 0) return -1;

      const defending = game.side !== rootSide;
      let result = defending ? 1 : -1;
      for (const move of moves) {
        if (remaining <= 0) return -1;
        game._applyRaw(move, true);
        let child;
        try {
          child = outcome(depth - 1, !defending);
        } finally {
          game.fastUndo();
        }
        result = defending ? Math.min(result, child) : Math.max(result, child);
        if (result === (defending ? -1 : 1)) break;
      }
      return result;
    }

    const legal = game.fastMoves();
    let draw = null;
    for (const depth of [0, 7]) {
      for (const raw of legal) {
        if (remaining <= 0) break;
        game._applyRaw(raw, true);
        let result;
        try {
          result = outcome(depth, true);
        } finally {
          game.fastUndo();
        }
        if (result === 1) return { raw, score: 30000, terminal: true };
        if (result === 0 && !draw) draw = { raw, score: 0, terminal: true };
      }
      if (draw) return draw;
    }
    return null;
  }

  function reviewRecovery(game, bestMove, bestScore) {
    const candidates = recoveryEngine.stonefishV62ScoreMoves(game, 6, 16000);
    if (bestScore > -80 || !bestMove._raw) return null;

    const sameMove = (a, b) => a.from === b.from && a.to === b.to && a.promotion === b.promotion;
    const alternatives = candidates.filter(candidate => !candidate.terminal
      && !sameMove(candidate.raw, bestMove._raw)
      && candidate.score >= candidates[0].score - 90).slice(0, 3);
    if (!alternatives.length) return null;

    const verified = recoveryEngine.stonefishV62ScoreMoves(
      game, 9, 90000, [bestMove._raw, ...alternatives.map(candidate => candidate.raw)]
    );
    const best = verified.find(candidate => sameMove(candidate.raw, bestMove._raw));
    if (!best) return null;

    // Check the strongest defence first, then compare the opponent's
    // plausible options. A single tempting reply can never carry the score.
    let choice = best;
    let highestUtility = -Infinity;
    for (const candidate of [best, ...verified.filter(candidate => candidate !== best)]) {
      if (candidate.score < Math.max(best.score, verified[0].score) - 25 && candidate !== best) continue;
      game._applyRaw(candidate.raw, true);
      try {
        const replies = recoveryEngine.stonefishV62ScoreMoves(game, 5, 9000);
        if (!replies.length) continue;
        const plausible = replies.filter(reply => reply.score >= replies[0].score - 100);
        const weighted = plausible.map(reply => {
          const weight = Math.exp((reply.score - replies[0].score) / 65);
          return { weight, value: weight * Math.tanh(-reply.score / 200) };
        });
        const expected = weighted.reduce((sum, reply) => sum + reply.value, 0)
          / weighted.reduce((sum, reply) => sum + reply.weight, 0);
        const worst = Math.min(candidate.score, -replies[0].score);
        const utility = 0.8 * Math.tanh(worst / 200) + 0.2 * expected;
        if (utility > highestUtility) {
          highestUtility = utility;
          choice = candidate;
        }
      } finally {
        game.fastUndo();
      }
    }
    return choice === best ? null : choice;
  }

  function getStonefishV62ZeroMove(game) {
    if (!game || typeof globalScope.createStonefishV62Engine !== 'function') return null;
    // Use the same v6.2 implementation with private search and eval tables.
    engine ||= globalScope.createStonefishV62Engine();

    const material = inspectMaterial(game);
    if (material.endgame) {
      const started = performance.now();
      const tableMove = material.nonKingPieces === 1 ? findThreePieceMove(game) : null;
      const fortress = !tableMove && material.nonKingPieces === 2
        ? findWrongColorRookPawnDefence(game)
        : null;
      const solvedMove = tableMove || (fortress && game._publicMove(fortress.move, false));
      if (solvedMove) {
        globalScope.SF62_ZERO_LAST_SEARCH = {
          endgame: true,
          delegatedToV62: false,
          strategy: tableMove ? 'three-piece tablebase' : fortress.strategy,
          phase: material.phase,
          pieces: material.nonKingPieces,
          depth: 0,
          nodes: 0,
          ms: performance.now() - started,
          specialMove: true,
          move: solvedMove.from + solvedMove.to + (solvedMove.promotion || '')
        };
        return solvedMove;
      }
    }

    const started = performance.now();
    const options = material.endgame ? getEndgameSearchOptions(material) : undefined;
    engine.SF62_LAST_SEARCH = null;
    let move = engine.getStonefishV62Move(game, options);
    let search = engine.SF62_LAST_SEARCH;
    const initialScore = search?.score;
    const recovery = !!move && Number.isFinite(initialScore) && initialScore <= 130
      && Math.abs(initialScore) < 29000;
    let verifiedResult = false;
    let nodes = search?.nodes || 0;

    if (recovery) {
      // Reduce late-move pruning so quieter defences get a fuller search.
      recoveryEngine ||= globalScope.createStonefishV62Engine({ wideSearch: true });
      recoveryEngine.SF62_LAST_SEARCH = null;
      const deeperMove = recoveryEngine.getStonefishV62Move(game, {
        maxDepth: 22,
        minimumStableDepth: 14,
        maxTimeMs: material.endgame ? 1400 : 1150,
        softNodes: 950000,
        hardNodes: 1800000,
        useStaticEvalForPlan: true,
        drawRecovery: initialScore < -100 ? -35 : 0
      });
      const deeper = recoveryEngine.SF62_LAST_SEARCH;
      nodes += deeper?.nodes || 0;
      if (deeperMove && deeper?.depth >= search.depth) {
        move = deeperMove;
        search = deeper;
      }

      const underPressure = search.score <= -25
        || (search.score <= 15 && engine.stonefishV62EvaluateRaw(game) < -80);
      if (underPressure && Math.abs(search.score) < 29000) {
        const replacement = findForcingSave(game) || reviewRecovery(game, move, search.score);
        if (replacement) {
          move = game._publicMove(replacement.raw, false);
          verifiedResult = replacement.terminal;
          search = { ...search, score: replacement.score };
        }
      }
    }

    globalScope.SF62_ZERO_LAST_SEARCH = {
      endgame: material.endgame,
      delegatedToV62: !material.endgame && !recovery,
      ...(verifiedResult ? { specialMove: true } : {}),
      strategy: recovery ? 'position recovery' : 'v6.2 search',
      phase: material.phase,
      pieces: material.nonKingPieces,
      depth: search?.depth || 0,
      nodes,
      ms: performance.now() - started,
      score: Number.isFinite(search?.score) ? search.score : null,
      move: move ? move.from + move.to + (move.promotion || '') : null
    };
    return move;
  }

  globalScope.getStonefishV62ZeroMove = getStonefishV62ZeroMove;
  globalScope.stonefishV62ZeroIsEndgame = function(game) {
    return !!game && inspectMaterial(game).endgame;
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
