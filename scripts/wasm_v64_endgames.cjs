'use strict';

// Build-time-only retrograde solver derived from the repository's existing
// v6.2 Zero three-piece solver. Keep v6.2 and v6.3 source unchanged.
// Entries store distance-to-mate + 1; zero means draw (or illegal state).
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


// Horizontal symmetry halves each table. Pawn ranks 1 and 8 are illegal.
function compactThreePiece(type) {
  const full=buildThreePieceTable(type);
  const firstRank=type===1?1:0, lastRank=type===1?7:8;
  const compact=new Uint8Array((lastRank-firstRank)*4*8192);
  for(let rank=firstRank;rank<lastRank;rank++){
    for(let file=0;file<4;file++){
      const sq=rank*8+file;
      const dst=((rank-firstRank)*4+file)*8192;
      compact.set(full.subarray(sq*8192,(sq+1)*8192),dst);
      for(let wk=0;wk<64;wk++)for(let bk=0;bk<64;bk++)for(let turn=0;turn<2;turn++){
        if(full[threePieceIndex(sq,wk,bk,turn)]!==full[threePieceIndex(sq^7,wk^7,bk^7,turn)])
          throw Error('Three-piece symmetry mismatch: '+[type,sq,wk,bk,turn]);
      }
    }
  }
  return compact;
}
module.exports={buildThreePieceTable,compactThreePiece,threePieceIndex};
