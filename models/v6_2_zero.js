// Stonefish_v6.2 Zero — native position recovery and exact basic endgames.

(function initStonefishV62Zero(globalScope) {
  'use strict';

  let engine;
  let recoveryEngine;
  let replyEngine;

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
    const kingClose = new Uint8Array(64 * 64);
    const kingSteps = Array.from({ length: 64 }, () => []);
    const sliderTargets = Array.from({ length: 64 }, () => []);
    const attacks = new Uint8Array(64 * 64 * 64);
    for (let from = 0; from < 64; from += 1) {
      for (let to = 0; to < 64; to += 1) {
        const df = (to & 7) - (from & 7);
        const dr = (to >> 3) - (from >> 3);
        const distance = Math.max(Math.abs(df), Math.abs(dr));
        if (distance <= 1) kingClose[(from << 6) | to] = 1;
        if (distance === 1) kingSteps[from].push(to);

        const attackIndex = (from << 12) | (to << 6);
        if (type === 1) {
          if (dr === 1 && Math.abs(df) === 1) attacks.fill(1, attackIndex, attackIndex + 64);
        } else if (df === 0 || dr === 0 || (type === 5 && Math.abs(df) === Math.abs(dr))) {
          attacks.fill(1, attackIndex, attackIndex + 64);
          if (from === to) continue;
          sliderTargets[from].push(to);
          const step = Math.sign(df) + 8 * Math.sign(dr);
          for (let square = from + step; square !== to; square += step) {
            attacks[attackIndex | square] = 0;
          }
        }
      }
    }

    // Cache the legal edges once. Position indices encode the extra piece,
    // attacking king, defending king and whether the defender is to move.
    const offsets = new Uint32Array(values.length + 1);
    let edges = new Int32Array(values.length);
    let edgeCount = 0;
    function addEdge(child) {
      if (edgeCount === edges.length) {
        const larger = new Int32Array(edges.length * 2);
        larger.set(edges);
        edges = larger;
      }
      edges[edgeCount++] = child;
    }
    for (let piece = 0; piece < 64; piece += 1) {
      for (let attacker = 0; attacker < 64; attacker += 1) {
        for (let defender = 0; defender < 64; defender += 1) {
          const index = threePieceIndex(piece, attacker, defender, false);
          offsets[index] = edgeCount;
          if (piece === attacker || piece === defender || kingClose[(attacker << 6) | defender]
            || (type === 1 && (piece < 8 || piece >= 56))) {
            offsets[index + 1] = edgeCount;
            continue;
          }

          const check = attacks[(piece << 12) | (defender << 6) | attacker];
          if (!check) {
            for (const target of kingSteps[attacker]) {
              if (target !== piece && !kingClose[(target << 6) | defender]) {
                addEdge(threePieceIndex(piece, target, defender, true));
              }
            }
            if (type === 1) {
              const target = piece + 8;
              if (target !== attacker && target !== defender) {
                if (target >= 56) {
                  // Minor promotions cannot force mate against a bare king.
                  const next = threePieceIndex(target, attacker, defender, true);
                  addEdge(-1 - Math.max(queen[next], rook[next]));
                } else {
                  addEdge(threePieceIndex(target, attacker, defender, true));
                  if (piece < 16 && target + 8 !== attacker && target + 8 !== defender) {
                    addEdge(threePieceIndex(target + 8, attacker, defender, true));
                  }
                }
              }
            } else {
              for (const target of sliderTargets[piece]) {
                const attackIndex = (piece << 12) | (target << 6);
                if (target !== attacker && target !== defender
                  && attacks[attackIndex | attacker] && attacks[attackIndex | defender]) {
                  addEdge(threePieceIndex(target, attacker, defender, true));
                }
              }
            }
          }

          offsets[index + 1] = edgeCount;
          for (const target of kingSteps[defender]) {
            if (kingClose[(attacker << 6) | target]) continue;
            if (target === piece) addEdge(-1); // Capturing leaves bare kings.
            else if (!attacks[(piece << 12) | (target << 6) | attacker]) {
              addEdge(threePieceIndex(piece, attacker, target, false));
            }
          }
          if (check && edgeCount === offsets[index + 1]) values[index + 1] = 1;
        }
      }
    }
    offsets[values.length] = edgeCount;

    // Index predecessors so each newly solved position visits only its parents.
    // A zero value remains a draw, otherwise the value is distance to mate + 1.
    const reverseOffsets = new Uint32Array(values.length + 1);
    const remaining = new Uint8Array(values.length);
    const layers = Array.from({ length: 102 }, () => []);
    const promotions = Array.from({ length: 101 }, () => []);
    for (let index = 0; index < values.length; index += 1) {
      if (values[index]) layers[1].push(index);
      const start = offsets[index];
      const end = offsets[index + 1];
      if (index & 1) remaining[index] = end - start;
      for (let edge = start; edge < end; edge += 1) {
        const child = edges[edge];
        if (child >= 0) reverseOffsets[child + 1] += 1;
        else {
          const distance = -1 - child;
          if (distance > 0 && distance < promotions.length) promotions[distance].push(index);
        }
      }
    }
    for (let index = 1; index < reverseOffsets.length; index += 1) {
      reverseOffsets[index] += reverseOffsets[index - 1];
    }
    const predecessors = new Uint32Array(reverseOffsets[values.length]);
    const write = reverseOffsets.slice(0, values.length);
    for (let index = 0; index < values.length; index += 1) {
      for (let edge = offsets[index]; edge < offsets[index + 1]; edge += 1) {
        const child = edges[edge];
        if (child >= 0) predecessors[write[child]++] = index;
      }
    }

    for (let distance = 1; distance < 101; distance += 1) {
      const nextDistance = distance + 1;
      const nextLayer = layers[nextDistance];
      // Promotion edges already have a distance from the queen or rook table.
      for (const index of promotions[distance]) {
        if (values[index]) continue;
        values[index] = nextDistance;
        nextLayer.push(index);
      }
      for (const child of layers[distance]) {
        const end = reverseOffsets[child + 1];
        for (let edge = reverseOffsets[child]; edge < end; edge += 1) {
          const parent = predecessors[edge];
          if (values[parent]) continue;
          // One winning reply is enough for the attacker. All replies
          // must lose for the defender, including any capture-to-draw.
          if ((parent & 1) && --remaining[parent] !== 0) continue;
          values[parent] = nextDistance;
          nextLayer.push(parent);
        }
      }
    }

    threePieceTables.set(type, values);
    return values;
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

  function sameMove(a, b) {
    return a.from === b.from && a.to === b.to && a.promotion === b.promotion;
  }

  function reviewRecovery(game, bestMove, bestScore) {
    if (bestScore > -80 || !bestMove._raw) return null;
    const candidates = recoveryEngine.stonefishV62ScoreMoves(game, 6, 16000);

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

  function reviewOpponentThreat(game, move, quickMove, score) {
    if (!move._raw || score > 115 || score < -350) return null;
    replyEngine ||= globalScope.createStonefishV62Engine({ exactRepetition: true });

    function afterBestReply(raw) {
      game._applyRaw(raw, true);
      try {
        if (game.in_checkmate()) return 29999;
        if (game.in_draw()) return 0;
        replyEngine.SF62_LAST_SEARCH = null;
        replyEngine.getStonefishV62Move(game, {
          maxDepth: 18, minimumStableDepth: 13, maxTimeMs: 420,
          softNodes: 360000, hardNodes: 600000, drawRecovery: 0
        });
        const reply = replyEngine.SF62_LAST_SEARCH;
        return reply && reply.depth >= 8 ? -reply.score : null;
      } finally {
        game.fastUndo();
      }
    }

    const replyScore = afterBestReply(move._raw);
    if (replyScore === null || replyScore >= -35 || replyScore >= score - 45) return null;

    // Search alternatives from the opponent's side of the board as well.
    // A move must hold up in both searches before it can displace the
    // principal variation.
    const shallow = recoveryEngine.stonefishV62ScoreMoves(game, 7, 20000);
    const alternatives = shallow.filter(candidate => !sameMove(candidate.raw, move._raw))
      .slice(0, 3).map(candidate => candidate.raw);
    if (quickMove._raw && ![move._raw, ...alternatives].some(raw => sameMove(raw, quickMove._raw))) {
      alternatives.push(quickMove._raw);
    }
    if (!alternatives.length) return null;

    const checked = recoveryEngine.stonefishV62ScoreMoves(game, 11, 210000, [move._raw, ...alternatives]);
    const played = checked.find(candidate => sameMove(candidate.raw, move._raw));
    if (!played) return null;

    let selected = null;
    let bestScore = replyScore + 40;
    for (const candidate of checked) {
      if (sameMove(candidate.raw, move._raw) || candidate.score < played.score - 15) continue;
      const opponentScore = afterBestReply(candidate.raw);
      if (opponentScore === null) continue;
      const floor = Math.min(candidate.score, opponentScore);
      if (floor > bestScore) {
        bestScore = floor;
        selected = { ...candidate, score: floor };
      }
    }
    return selected;
  }

  function probeEnding(game, material) {
    if (material.endgame) {
      const started = performance.now();
      const tableMove = material.nonKingPieces === 1 ? findThreePieceMove(game) : null;
      const fortress = !tableMove && material.nonKingPieces === 2
        ? findWrongColorRookPawnDefence(game)
        : null;
      const solvedMove = tableMove || (fortress && game._publicMove(fortress.move, false));
      if (solvedMove) {
        const search = {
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
        return { move: solvedMove, search };
      }
    }

    return null;
  }

  globalScope.stonefishZeroEndings = Object.freeze({ inspectMaterial, probeEnding });

  function getStonefishV62ZeroMove(game) {
    if (!game || typeof globalScope.createStonefishV62Engine !== 'function') return null;
    // Use the same v6.2 implementation with private search and eval tables.
    engine ||= globalScope.createStonefishV62Engine({ exactRepetition: true });

    const material = inspectMaterial(game);
    const solved = probeEnding(game, material);
    if (solved) {
      globalScope.SF62_ZERO_LAST_SEARCH = solved.search;
      return solved.move;
    }

    const started = performance.now();
    const options = material.endgame ? getEndgameSearchOptions(material) : undefined;
    engine.SF62_LAST_SEARCH = null;
    let move = engine.getStonefishV62Move(game, options);
    let search = engine.SF62_LAST_SEARCH;
    const initialScore = search?.score;
    const staticScore = Number.isFinite(initialScore) ? engine.stonefishV62EvaluateRaw(game) : null;
    // Search contested advantages as carefully as deficits. A shallow lead
    // can hide a passed pawn, a king attack or a losing simplification.
    const recovery = !!move && Number.isFinite(initialScore) && Math.abs(initialScore) < 29000
      && (initialScore <= 350 || staticScore <= 250);
    let verifiedResult = false;
    let nodes = search?.nodes || 0;

    if (recovery) {
      const quickMove = move;
      const critical = initialScore <= 95 && Math.abs(staticScore) < 550;
      const development = critical && game.fullmove <= 17 && material.phase >= 16;
      // Reduce late-move pruning so quieter defences get a fuller search.
      recoveryEngine ||= globalScope.createStonefishV62Engine({ wideSearch: true, exactRepetition: true });
      recoveryEngine.SF62_LAST_SEARCH = null;
      const deeperMove = recoveryEngine.getStonefishV62Move(game, {
        maxDepth: material.endgame ? 32 : 28,
        minimumStableDepth: critical ? 22 : 17,
        maxTimeMs: development ? 4900 : critical ? (material.endgame ? 3600 : 3000) : 1550,
        softNodes: development ? 6500000 : critical ? 4000000 : 1700000,
        hardNodes: development ? 9000000 : critical ? 6000000 : 3000000,
        useStaticEvalForPlan: true,
        drawRecovery: initialScore <= 55 && staticScore <= 65 ? -45 : 0
      });
      const deeper = recoveryEngine.SF62_LAST_SEARCH;
      nodes += deeper?.nodes || 0;
      // Wider search spends more nodes per completed ply.
      const widerCompleted = deeper && deeper.depth >= Math.max(8, search.depth - 3)
        && deeper.nodes >= search.nodes * 2;
      if (deeperMove && (deeper?.depth >= search.depth || widerCompleted)) {
        move = deeperMove;
        search = deeper;
      }

      if (critical || (initialScore <= 180 && staticScore <= 160)) {
        const safer = reviewOpponentThreat(game, move, quickMove, search.score);
        if (safer) {
          move = game._publicMove(safer.raw, false);
          search = { ...search, score: safer.score };
        }
      }

      if (search.score <= 45 && Math.abs(search.score) < 29000) {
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
