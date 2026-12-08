'use strict';

const d = require('./wasm_dsl.cjs');
const { T_I32, T_I64, T_VOID } = d;
const { M } = require('./wasm_v61_layout.cjs');

let cachedMagicData = null;

function popcnt64(bb) {
  let x = bb;
  let c = 0;
  while (x !== 0n) {
    x &= x - 1n;
    c += 1;
  }
  return c;
}

function bishopMaskJS(sq) {
  const f0 = sq & 7;
  const r0 = sq >> 3;
  let mask = 0n;
  const dirs = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (const [df, dr] of dirs) {
    let f = f0 + df;
    let r = r0 + dr;
    while (f >= 1 && f <= 6 && r >= 1 && r <= 6) {
      mask |= 1n << BigInt((r << 3) | f);
      f += df;
      r += dr;
    }
  }
  return mask;
}

function rookMaskJS(sq) {
  const f0 = sq & 7;
  const r0 = sq >> 3;
  let mask = 0n;
  for (let r = r0 + 1; r <= 6; r += 1) mask |= 1n << BigInt((r << 3) | f0);
  for (let r = r0 - 1; r >= 1; r -= 1) mask |= 1n << BigInt((r << 3) | f0);
  for (let f = f0 + 1; f <= 6; f += 1) mask |= 1n << BigInt((r0 << 3) | f);
  for (let f = f0 - 1; f >= 1; f -= 1) mask |= 1n << BigInt((r0 << 3) | f);
  return mask;
}

function bishopAttacksJS(sq, occ) {
  const f0 = sq & 7;
  const r0 = sq >> 3;
  let att = 0n;
  const dirs = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (const [df, dr] of dirs) {
    let f = f0 + df;
    let r = r0 + dr;
    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const bit = 1n << BigInt((r << 3) | f);
      att |= bit;
      if ((occ & bit) !== 0n) break;
      f += df;
      r += dr;
    }
  }
  return att;
}

function rookAttacksJS(sq, occ) {
  const f0 = sq & 7;
  const r0 = sq >> 3;
  let att = 0n;
  const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  for (const [df, dr] of dirs) {
    let f = f0 + df;
    let r = r0 + dr;
    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const bit = 1n << BigInt((r << 3) | f);
      att |= bit;
      if ((occ & bit) !== 0n) break;
      f += df;
      r += dr;
    }
  }
  return att;
}

function getMagicData() {
  if (cachedMagicData) return cachedMagicData;

  let seed = 0x9e3779b97f4a7c15n;
  const rand64 = () => {
    seed = BigInt.asUintN(64, seed + 0x9e3779b97f4a7c15n);
    let z = seed;
    z = BigInt.asUintN(64, (z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
    z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94d049bb133111ebn);
    return z ^ (z >> 31n);
  };
  const sparseRand64 = () => rand64() & rand64() & rand64();

  const findMagic = (sq, isBishop) => {
    const mask = isBishop ? bishopMaskJS(sq) : rookMaskJS(sq);
    const bits = popcnt64(mask);
    const size = 1 << bits;
    const shift = BigInt(64 - bits);
    const occs = new Array(size);
    const atts = new Array(size);

    // Enumerate subsets using Carry-Rippler
    let sub = 0n;
    for (let i = 0; i < size; i += 1) {
      occs[i] = sub;
      atts[i] = isBishop ? bishopAttacksJS(sq, sub) : rookAttacksJS(sq, sub);
      sub = (sub - mask) & mask;
    }

    const used = new Array(size);
    while (true) {
      const magic = sparseRand64();
      if (popcnt64(BigInt.asUintN(64, (mask * magic) & 0xFF00000000000000n)) < 6) continue;
      used.fill(null);
      let fail = false;
      for (let i = 0; i < size; i += 1) {
        const idx = Number(BigInt.asUintN(64, occs[i] * magic) >> shift);
        const cur = used[idx];
        if (cur === null) {
          used[idx] = atts[i];
        } else if (cur !== atts[i]) {
          fail = true;
          break;
        }
      }
      if (!fail) return { magic, size, bits };
    }
  };

  const bMagics = new Array(64);
  const rMagics = new Array(64);
  let bTotal = 0;
  let rTotal = 0;
  for (let sq = 0; sq < 64; sq += 1) {
    const bm = findMagic(sq, true);
    bMagics[sq] = bm.magic;
    bTotal += bm.size;
    const rm = findMagic(sq, false);
    rMagics[sq] = rm.magic;
    rTotal += rm.size;
  }

  // Pack seeds into 1024 bytes: bishopMagics[64], rookMagics[64]
  const seedBytes = new Uint8Array(1024);
  const dv = new DataView(seedBytes.buffer);
  for (let sq = 0; sq < 64; sq += 1) {
    dv.setBigUint64(sq * 8, bMagics[sq], true);
    dv.setBigUint64((64 + sq) * 8, rMagics[sq], true);
  }

  cachedMagicData = { bMagics, rMagics, bTotal, rTotal, seedBytes };
  return cachedMagicData;
}

// Helper AST node to trace one ray starting at (f0, r0) with step (df, dr) given occ
function traceRayAst(sqVar, f0Var, r0Var, df, dr, occVar, outVar, maskMode) {
  const f = 'rf', r = 'rr', bit = 'rbit';
  return d.seq(
    d.set(f, d.add(d.get(f0Var), d.i32(df))),
    d.set(r, d.add(d.get(r0Var), d.i32(dr))),
    d.while_(
      d.and(
        d.and(d.ge(d.get(f), d.i32(maskMode ? (df === 0 ? 0 : 1) : 0)), d.le(d.get(f), d.i32(maskMode ? (df === 0 ? 7 : 6) : 7))),
        d.and(d.ge(d.get(r), d.i32(maskMode ? (dr === 0 ? 0 : 1) : 0)), d.le(d.get(r), d.i32(maskMode ? (dr === 0 ? 7 : 6) : 7)))
      ),
      d.set(bit, d.bit64(d.or(d.shl(d.get(r), d.i32(3)), d.get(f)))),
      d.set(outVar, d.i64_or(d.get(outVar), d.get(bit))),
      ...(maskMode ? [] : [d.if_(d.i64_ne(d.i64_and(d.get(occVar), d.get(bit)), d.i64(0n)), [
        d.set(f, d.i32(99)) // break cleanly
      ])]),
      d.set(f, d.add(d.get(f), d.i32(df))),
      d.set(r, d.add(d.get(r), d.i32(dr)))
    )
  );
}

function registerMagicTables(b) {
  const { seedBytes } = getMagicData();
  b.addDataSegment(M.MAGIC_SEEDS, seedBytes);

  // WASM Start Function: expands 1KB magic seeds -> B_MAGIC_META/ATT, R_MAGIC_META/ATT,
  // and precomputes W_BEHIND_ADJ, B_BEHIND_ADJ, W_OUTPOST_THREAT, B_OUTPOST_THREAT in >= 0x520000.
  b.addFunc('initEngineTables', [], T_VOID, [
    ['sq', T_I32], ['f0', T_I32], ['r0', T_I32], ['rf', T_I32], ['rr', T_I32],
    ['f2', T_I32], ['bits', T_I32], ['shift', T_I32], ['bPtr', T_I32], ['rPtr', T_I32],
    ['meta', T_I32], ['idx', T_I32],
    ['mask', T_I64], ['magic', T_I64], ['sub', T_I64], ['att', T_I64], ['rbit', T_I64],
    ['shift64', T_I64], ['wb', T_I64], ['bb', T_I64], ['wo', T_I64], ['bo', T_I64]
  ], () => d.seq(
    d.set('bPtr', d.i32(M.B_MAGIC_ATT)),
    d.set('rPtr', d.i32(M.R_MAGIC_ATT)),
    d.for_('sq', d.i32(0), d.lt(d.get('sq'), d.i32(64)), d.add(d.get('sq'), d.i32(1)),
      d.set('f0', d.and(d.get('sq'), d.i32(7))),
      d.set('r0', d.shru(d.get('sq'), d.i32(3))),

      // 1. Precompute pawn behind-adj & knight outpost threat bitboards
      d.set('wb', d.i64(0n)),
      d.set('bb', d.i64(0n)),
      d.set('wo', d.i64(0n)),
      d.set('bo', d.i64(0n)),
      d.for_('rr', d.i32(1), d.le(d.get('rr'), d.i32(6)), d.add(d.get('rr'), d.i32(1)),
        d.for_('f2', d.i32(-1), d.le(d.get('f2'), d.i32(1)), d.add(d.get('f2'), d.i32(2)),
          d.set('rf', d.add(d.get('f0'), d.get('f2'))),
          d.if_(d.and(d.ge(d.get('rf'), d.i32(0)), d.le(d.get('rf'), d.i32(7))), [
            d.set('rbit', d.bit64(d.or(d.shl(d.get('rr'), d.i32(3)), d.get('rf')))),
            d.if_(d.le(d.get('rr'), d.get('r0')), [d.set('wb', d.i64_or(d.get('wb'), d.get('rbit')))]),
            d.if_(d.ge(d.get('rr'), d.get('r0')), [d.set('bb', d.i64_or(d.get('bb'), d.get('rbit')))]),
            d.if_(d.gt(d.get('rr'), d.get('r0')), [d.set('wo', d.i64_or(d.get('wo'), d.get('rbit')))]),
            d.if_(d.lt(d.get('rr'), d.get('r0')), [d.set('bo', d.i64_or(d.get('bo'), d.get('rbit')))])
          ])
        )
      ),
      d.st64(d.add(d.i32(M.W_BEHIND_ADJ), d.shl(d.get('sq'), d.i32(3))), d.get('wb'), 0),
      d.st64(d.add(d.i32(M.B_BEHIND_ADJ), d.shl(d.get('sq'), d.i32(3))), d.get('bb'), 0),
      d.st64(d.add(d.i32(M.W_OUTPOST_THREAT), d.shl(d.get('sq'), d.i32(3))), d.get('wo'), 0),
      d.st64(d.add(d.i32(M.B_OUTPOST_THREAT), d.shl(d.get('sq'), d.i32(3))), d.get('bo'), 0),

      // 2. Build Bishop Magic Meta + Table
      d.set('mask', d.i64(0n)),
      traceRayAst('sq', 'f0', 'r0', 1, 1, 'sub', 'mask', true),
      traceRayAst('sq', 'f0', 'r0', -1, 1, 'sub', 'mask', true),
      traceRayAst('sq', 'f0', 'r0', 1, -1, 'sub', 'mask', true),
      traceRayAst('sq', 'f0', 'r0', -1, -1, 'sub', 'mask', true),
      d.set('bits', d.popcnt64(d.get('mask'))),
      d.set('shift', d.sub(d.i32(64), d.get('bits'))),
      d.set('shift64', d.ext_u(d.get('shift'))),
      d.set('magic', d.ld64(d.add(d.i32(M.MAGIC_SEEDS), d.shl(d.get('sq'), d.i32(3))), 0)),
      d.set('meta', d.add(d.i32(M.B_MAGIC_META), d.shl(d.get('sq'), d.i32(5)))),
      d.st64(d.get('meta'), d.get('mask'), 0),
      d.st64(d.get('meta'), d.get('magic'), 8),
      d.st32(d.get('meta'), d.get('bPtr'), 16),
      d.st64(d.get('meta'), d.get('shift64'), 24),
      d.set('sub', d.i64(0n)),
      d.blockL('bSubDone', [
        d.loopL('bSubLp', [
          d.set('att', d.i64(0n)),
          traceRayAst('sq', 'f0', 'r0', 1, 1, 'sub', 'att', false),
          traceRayAst('sq', 'f0', 'r0', -1, 1, 'sub', 'att', false),
          traceRayAst('sq', 'f0', 'r0', 1, -1, 'sub', 'att', false),
          traceRayAst('sq', 'f0', 'r0', -1, -1, 'sub', 'att', false),
          d.set('idx', d.wrap(d.i64_shru(d.i64_mul(d.get('sub'), d.get('magic')), d.get('shift64')))),
          d.st64(d.add(d.get('bPtr'), d.shl(d.get('idx'), d.i32(3))), d.get('att'), 0),
          d.set('sub', d.i64_and(d.i64_sub(d.get('sub'), d.get('mask')), d.get('mask'))),
          d.brIfL('bSubLp', d.i64_ne(d.get('sub'), d.i64(0n))),
          d.brL('bSubDone')
        ])
      ]),
      d.set('bPtr', d.add(d.get('bPtr'), d.shl(d.i32(1), d.add(d.get('bits'), d.i32(3))))),

      // 3. Build Rook Magic Meta + Table
      d.set('mask', d.i64(0n)),
      traceRayAst('sq', 'f0', 'r0', 0, 1, 'sub', 'mask', true),
      traceRayAst('sq', 'f0', 'r0', 0, -1, 'sub', 'mask', true),
      traceRayAst('sq', 'f0', 'r0', 1, 0, 'sub', 'mask', true),
      traceRayAst('sq', 'f0', 'r0', -1, 0, 'sub', 'mask', true),
      d.set('bits', d.popcnt64(d.get('mask'))),
      d.set('shift', d.sub(d.i32(64), d.get('bits'))),
      d.set('shift64', d.ext_u(d.get('shift'))),
      d.set('magic', d.ld64(d.add(d.i32(M.MAGIC_SEEDS + 512), d.shl(d.get('sq'), d.i32(3))), 0)),
      d.set('meta', d.add(d.i32(M.R_MAGIC_META), d.shl(d.get('sq'), d.i32(5)))),
      d.st64(d.get('meta'), d.get('mask'), 0),
      d.st64(d.get('meta'), d.get('magic'), 8),
      d.st32(d.get('meta'), d.get('rPtr'), 16),
      d.st64(d.get('meta'), d.get('shift64'), 24),
      d.set('sub', d.i64(0n)),
      d.blockL('rSubDone', [
        d.loopL('rSubLp', [
          d.set('att', d.i64(0n)),
          traceRayAst('sq', 'f0', 'r0', 0, 1, 'sub', 'att', false),
          traceRayAst('sq', 'f0', 'r0', 0, -1, 'sub', 'att', false),
          traceRayAst('sq', 'f0', 'r0', 1, 0, 'sub', 'att', false),
          traceRayAst('sq', 'f0', 'r0', -1, 0, 'sub', 'att', false),
          d.set('idx', d.wrap(d.i64_shru(d.i64_mul(d.get('sub'), d.get('magic')), d.get('shift64')))),
          d.st64(d.add(d.get('rPtr'), d.shl(d.get('idx'), d.i32(3))), d.get('att'), 0),
          d.set('sub', d.i64_and(d.i64_sub(d.get('sub'), d.get('mask')), d.get('mask'))),
          d.brIfL('rSubLp', d.i64_ne(d.get('sub'), d.i64(0n))),
          d.brL('rSubDone')
        ])
      ]),
      d.set('rPtr', d.add(d.get('rPtr'), d.shl(d.i32(1), d.add(d.get('bits'), d.i32(3)))))
    )
  ));

  b.setStart('initEngineTables');

  // Inline O(1) Fancy Magic Bitboard lookups
  b.addFunc('bishopAttacks', [['sq', T_I32], ['occ', T_I64]], T_I64, [['meta', T_I32]], () => d.seq(
    d.set('meta', d.add(d.i32(M.B_MAGIC_META), d.shl(d.get('sq'), d.i32(5)))),
    d.ld64(
      d.add(
        d.ld32(d.get('meta'), 16),
        d.shl(
          d.wrap(d.i64_shru(
            d.i64_mul(d.i64_and(d.get('occ'), d.ld64(d.get('meta'), 0)), d.ld64(d.get('meta'), 8)),
            d.ld64(d.get('meta'), 24)
          )),
          d.i32(3)
        )
      ),
      0
    )
  ), false, { inline: true });

  b.addFunc('rookAttacks', [['sq', T_I32], ['occ', T_I64]], T_I64, [['meta', T_I32]], () => d.seq(
    d.set('meta', d.add(d.i32(M.R_MAGIC_META), d.shl(d.get('sq'), d.i32(5)))),
    d.ld64(
      d.add(
        d.ld32(d.get('meta'), 16),
        d.shl(
          d.wrap(d.i64_shru(
            d.i64_mul(d.i64_and(d.get('occ'), d.ld64(d.get('meta'), 0)), d.ld64(d.get('meta'), 8)),
            d.ld64(d.get('meta'), 24)
          )),
          d.i32(3)
        )
      ),
      0
    )
  ), false, { inline: true });

  b.addFunc('queenAttacks', [['sq', T_I32], ['occ', T_I64]], T_I64, [], () =>
    d.i64_or(d.call('bishopAttacks', d.get('sq'), d.get('occ')), d.call('rookAttacks', d.get('sq'), d.get('occ'))),
    false, { inline: true }
  );
}

module.exports = { registerMagicTables, bishopAttacksJS, rookAttacksJS };
