'use strict';

// At the fifty-move threshold, a checkmated side has already lost.
// The ordinary draw classification stays in place when an evasion exists.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, 'wasm_v64_search.cjs');
let source = fs.readFileSync(file, 'utf8');
function replace(anchor, next) {
  assert.equal(source.split(anchor).length, 2, 'Expected search anchor: ' + anchor);
  source = source.replace(anchor, () => next);
}
const helper = `  b.addFunc('isMateAtDrawClock', [['ply', T_I32]], T_I32, [
    ['count', T_I32], ['base', T_I32], ['i', T_I32], ['move', T_I32]
  ], () => d.seq(
    d.if_(d.eqz(checkAtPly()), [d.ret(d.i32(0))]),
    d.set('count', d.call('generatePseudoMoves', d.get('ply'), d.i32(0))),
    d.set('base', d.shl(d.get('ply'), d.i32(8))),
    d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('count')), d.add(d.get('i'), d.i32(1)),
      d.set('move', h.ld32A(M.moveBuf, d.add(d.get('base'), d.get('i')))),
      d.if_(d.call('makeMove', d.get('move'), d.get('ply'), d.i32(0)), [
        d.call('unmakeMove', d.get('move'), d.get('ply')),
        d.ret(d.i32(0))
      ])
    ),
    d.i32(1)
  ));

`;
replace("  b.addFunc('qsearch',", helper + "  b.addFunc('qsearch',");
const exception = `      d.if_(andThen(d.ge(d.gget('halfmove'), d.i32(100)),
        d.call('isMateAtDrawClock', d.get('ply'))), [
        d.ret(d.add(d.i32(-MATE_SCORE), d.get('ply')))
      ]),
`;
for (const anchor of [
  "    d.if_(drawAtPly(), [\n",
  "    d.if_(d.and(d.gt(d.get('ply'), d.i32(0)), drawAtPly()), [\n"
]) replace(anchor, anchor + exception);
fs.writeFileSync(file, source);
