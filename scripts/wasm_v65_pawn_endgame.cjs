'use strict';

// Retrograde king-and-pawn versus king evaluator. The table stores only
// plies to a winning promotion or mate. Zero means draw, never a move.
const WIDTH = 1 << 13;
const TABLE_SIZE = 24 * WIDTH;
const kingMoves = Array.from({ length: 64 }, (_, from) =>
  Array.from({ length: 64 }, (_, to) => to).filter(to => distance(from, to) === 1));

function distance(a, b) {
  return Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
}

function pawnAttacks(pawn, square) {
  return (square >> 3) === (pawn >> 3) + 1 && Math.abs((square & 7) - (pawn & 7)) === 1;
}

function index(pawn, king, defender, attackingTurn) {
  const mirror = (pawn & 7) > 3 ? 7 : 0;
  pawn ^= mirror;
  return ((((pawn >> 3) - 1) * 4 + (pawn & 3)) << 13)
    | (Number(attackingTurn) << 12) | ((king ^ mirror) << 6) | (defender ^ mirror);
}

function sliderAttacks(from, to, blocker, queen) {
  const file = (to & 7) - (from & 7);
  const rank = (to >> 3) - (from >> 3);
  if (file && rank && (!queen || Math.abs(file) !== Math.abs(rank))) return false;
  const step = Math.sign(file) + 8 * Math.sign(rank);
  for (let square = from + step; square !== to; square += step) {
    if (square === blocker) return false;
  }
  return true;
}

function winningPromotion(square, king, defender) {
  const escapes = kingMoves[defender].filter(to => distance(king, to) > 1);
  if (escapes.includes(square)) return false;
  // K+Q/K+R versus K wins once the promotion survives and isn't stalemate.
  return [true, false].some(queen =>
    sliderAttacks(square, defender, king, queen)
    || escapes.some(to => !sliderAttacks(square, to, king, queen)));
}

function generatePawnEndgameTable() {
  // Positive values are solved wins. 255 marks reachable yet unsolved
  // states. Invalid states stay zero and never appear as legal successors.
  let old = new Uint8Array(TABLE_SIZE);
  const successors = [];
  const forced = [];
  for (let rank = 1; rank < 7; rank++) for (let file = 0; file < 4; file++) {
    const pawn = rank * 8 + file;
    for (let king = 0; king < 64; king++) for (let defender = 0; defender < 64; defender++) {
      if (king === pawn || defender === pawn || distance(king, defender) <= 1) continue;
      const checked = pawnAttacks(pawn, defender);
      if (!checked) {
        const state = index(pawn, king, defender, true);
        const next = kingMoves[king].filter(to => to !== pawn && distance(to, defender) > 1)
          .map(to => index(pawn, to, defender, false));
        if (pawn + 8 !== king && pawn + 8 !== defender) {
          if (rank === 6) {
            if (winningPromotion(pawn + 8, king, defender)) forced.push(state);
          } else {
            next.push(index(pawn + 8, king, defender, false));
            if (rank === 1 && pawn + 16 !== king && pawn + 16 !== defender) {
              next.push(index(pawn + 16, king, defender, false));
            }
          }
        }
        if (next.length) {
          successors[state] = next;
          old[state] = 255;
        }
      }

      const state = index(pawn, king, defender, false);
      const replies = kingMoves[defender].filter(to => distance(king, to) > 1 && !pawnAttacks(pawn, to));
      if (replies.includes(pawn)) continue; // The defending king can capture.
      if (!replies.length) {
        if (checked) forced.push(state);
        continue;
      }
      successors[state] = replies.map(to => index(pawn, king, to, true));
      old[state] = 255;
    }
  }
  for (const state of forced) old[state] = 1;

  // Solve synchronously, one ply per pass. An attacking king chooses
  // its quickest win. The defending king can force any available draw.
  for (let plies = 2; plies < 255; plies++) {
    const current = old.slice();
    let changed = false;
    for (let state = 0; state < TABLE_SIZE; state++) {
      if (old[state] !== 255) continue;
      const solved = next => old[next] > 0 && old[next] < 255;
      const attack = Boolean(state & 4096);
      if (attack ? successors[state].some(solved) : successors[state].every(solved)) {
        current[state] = plies;
        changed = true;
      }
    }
    if (!changed) return Uint8Array.from(current, value => value === 255 ? 0 : value);
    old = current;
  }
  throw Error('Pawn endgame retrograde pass did not converge');
}

function addPawnEndgameEvaluator(b, offset) {
  const d = require('./wasm_dsl.cjs');
  const { T_I32 } = d;
  b.addDataSegment(offset, generatePawnEndgameTable());
  b.addFunc('evaluateSolvedPawnEnding', [], T_I32, [
    ['white', T_I32], ['flip', T_I32], ['pawn', T_I32], ['king', T_I32],
    ['defender', T_I32], ['turn', T_I32], ['distance', T_I32], ['rank', T_I32]
  ], () => d.seq(
    d.set('white', d.eqz(d.i64_eqz(d.gget('wPawns')))),
    d.set('flip', d.ifVal(d.get('white'), T_I32, d.i32(0), d.i32(56))),
    d.set('pawn', d.xor(d.ctz64(d.i64_or(d.gget('wPawns'), d.gget('bPawns'))), d.get('flip'))),
    d.set('rank', d.shru(d.get('pawn'), d.i32(3))),
    d.if_(d.or(d.eqz(d.get('rank')), d.eq(d.get('rank'), d.i32(7))), [d.ret(d.i32(0))]),
    d.set('king', d.xor(d.ifVal(d.get('white'), T_I32, d.gget('wk'), d.gget('bk')), d.get('flip'))),
    d.set('defender', d.xor(d.ifVal(d.get('white'), T_I32, d.gget('bk'), d.gget('wk')), d.get('flip'))),
    d.set('turn', d.eq(d.get('white'), d.gt(d.gget('side'), d.i32(0)))),
    d.set('flip', d.ifVal(d.and(d.get('pawn'), d.i32(4)), T_I32, d.i32(7), d.i32(0))),
    d.set('distance', d.ld8u(d.add(d.i32(offset), d.or(
      d.shl(d.add(d.shl(d.sub(d.get('rank'), d.i32(1)), d.i32(2)),
        d.and(d.xor(d.get('pawn'), d.get('flip')), d.i32(3))), d.i32(13)),
      d.or(d.shl(d.get('turn'), d.i32(12)),
        d.or(d.shl(d.xor(d.get('king'), d.get('flip')), d.i32(6)),
          d.xor(d.get('defender'), d.get('flip')))))), 0)),
    d.if_(d.eqz(d.get('distance')), [d.ret(d.i32(0))]),
    d.mul(d.ifVal(d.get('turn'), T_I32, d.i32(1), d.i32(-1)),
      d.sub(d.i32(820), d.mul(d.get('distance'), d.i32(4))))
  ));
}
module.exports = { TABLE_SIZE, index, generatePawnEndgameTable, addPawnEndgameEvaluator };
