'use strict';
// Account for a bishop controlling an advanced passer's route before
// treating its race against the king as a source of winning chances.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const file = require('node:path').join(__dirname,'wasm_v64_eval.cjs');
let src = fs.readFileSync(file, 'utf8');
function patch(anchor, replacement) {
  assert.equal(src.split(anchor).length,2,anchor);
  src = src.replace(anchor, () => replacement);
}
const start = "  b.addFunc('evaluateMiss',";
patch(start,`  b.addFunc('bishopBlockade', [['passers',T_I64],['bishops',T_I64],['step',T_I32]], T_I32, [
    ['sq',T_I32],['rank',T_I32],['lane',T_I64],['control',T_I64],['occ',T_I64],['discount',T_I32]
  ], () => d.seq(
    d.if_(d.or(d.i64_eqz(d.get('passers')),d.i64_eqz(d.get('bishops'))),[d.ret(d.i32(0))]),
    d.set('occ',d.i64_or(d.gget('wOcc'),d.gget('bOcc'))),
    d.set('control',d.get('bishops')),
    d.while_(d.eqz(d.i64_eqz(d.get('bishops'))),
      h.popLsb('bishops','sq'),
      d.set('control',d.i64_or(d.get('control'),d.call('bishopAttacks',d.get('sq'),d.get('occ'))))
    ),
    d.while_(d.eqz(d.i64_eqz(d.get('passers'))),
      h.popLsb('passers','sq'),
      d.set('rank',d.shru(d.get('sq'),d.i32(3))),
      d.if_(d.lt(d.get('step'),d.i32(0)),[d.set('rank',d.sub(d.i32(7),d.get('rank')))]),
      d.if_(d.ge(d.get('rank'),d.i32(4)),[
        d.set('lane',d.bit64(d.add(d.get('sq'),d.get('step')))),
        d.if_(d.lt(d.get('rank'),d.i32(6)),[
          d.set('lane',d.i64_or(d.get('lane'),d.bit64(d.add(d.get('sq'),d.shl(d.get('step'),d.i32(1))))))
        ]),
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('control'),d.get('lane')))),[
          d.set('discount',d.add(d.get('discount'),d.add(h.ld32A(M.PASSED_EG,d.get('rank')),
            d.mul(d.sub(d.get('rank'),d.i32(3)),d.i32(25)))))
        ])
      ])
    ),
    d.get('discount')
  ));
` + start);
// The pawn cache omits piece locations. Apply only after the cache load.
// At phase <=6 a high passer already forces a full evaluation.
const anchor = '    // Bishop pair';
patch(anchor,`    d.if_(d.le(d.get('phase'),d.i32(6)),[
      d.if_(d.eqz(d.get('wmc')),[
        d.set('eg',d.sub(d.get('eg'),d.call('bishopBlockade',d.get('wPassHi'),d.gget('bBishops'),d.i32(8))))
      ]),
      d.if_(d.eqz(d.get('bmc')),[
        d.set('eg',d.add(d.get('eg'),d.call('bishopBlockade',d.get('bPassHi'),d.gget('wBishops'),d.i32(-8))))
      ])
    ]),

` + anchor);
fs.writeFileSync(file,src);
