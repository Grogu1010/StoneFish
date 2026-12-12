'use strict';
// Preserve some practical winning pressure in pawnless R+minor vs R,
// without valuing a trade into this material like a clean extra piece.
// Static evaluation only. Search and terminal scores remain untouched.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const file = require('node:path').join(__dirname, 'wasm_v64_eval.cjs');
let src = fs.readFileSync(file,'utf8');
function before(anchor, code) {
  assert.equal(src.split(anchor).length,2,anchor);
  src = src.replace(anchor, () => code + '\n' + anchor);
}
before("  b.addFunc('evaluateMiss',",`  b.addFunc('rookMinorVsRook', [], T_I32, [], () => d.seq(
    d.if_(d.ne(d.popcnt64(d.i64_or(d.gget('wOcc'),d.gget('bOcc'))),d.i32(5)),[d.ret(d.i32(0))]),
    d.if_(d.or(d.i64_eqz(d.gget('wRooks')),d.i64_eqz(d.gget('bRooks'))),[d.ret(d.i32(0))]),
    d.eqz(d.i64_eqz(d.i64_or(d.i64_or(d.gget('wBishops'),d.gget('bBishops')),
      d.i64_or(d.gget('wKnights'),d.gget('bKnights')))))
  ));`);
before("    d.set('val', d.add(d.get('tempo'), d.div(",
  `    d.if_(d.eq(d.gget('incPhase'),d.i32(5)),[
      d.if_(d.call('rookMinorVsRook'),[d.set('tapered', d.div(d.get('tapered'),d.i32(8)))])
    ]),`);
before("    d.set('lazyMg', d.gget('incMg')),",
  `    d.if_(d.eq(d.gget('incPhase'),d.i32(5)),[
      d.if_(d.call('rookMinorVsRook'),[d.ret(d.i32(32767))])
    ]),`);
fs.writeFileSync(file,src);
