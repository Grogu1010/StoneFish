'use strict';

// Opt-in calibration estimated on 518 independent teacher positions.
// Apply the same monotone transform to full and lazy positional scores.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, 'wasm_v64_eval.cjs');
let source = fs.readFileSync(file, 'utf8');
const start = source.indexOf("  b.addFunc('evaluateMiss',");
const end = source.indexOf("  // Two adjacent entries share a bucket", start);
assert.ok(start >= 0 && end > start, 'Expected full evaluator boundaries');
const body = source.slice(start, end);
const cache = body.lastIndexOf("    d.if_(d.gget('evalCacheEnabled'), [");
assert.ok(cache >= 0, 'Expected final raw evaluation cache write');
const helper = `  b.addFunc('calibrateEndgameScore', [['value', T_I32]], T_I32, [], () => d.seq(
    d.if_(d.or(d.gt(d.gget('incPhase'), d.i32(6)),
      d.or(d.and(d.eqz(d.gget('incWPhase')), d.i64_eqz(d.gget('wPawns'))),
        d.and(d.eqz(d.gget('incBPhase')), d.i64_eqz(d.gget('bPawns'))))),
      [d.ret(d.get('value'))]),
    d.add(d.get('value'), d.max32(d.i32(-150), d.min32(d.i32(150),
      d.div(d.mul(d.get('value'), d.i32(-420)), d.i32(1000)))))
  ));
`;
source = source.slice(0, start) + helper + body.slice(0, cache)
  + "    d.set('val', d.call('calibrateEndgameScore', d.get('val'))),\n"
  + body.slice(cache) + source.slice(end);
const lazy = "    d.add(d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.get('lazyRaw'), d.neg(d.get('lazyRaw'))), d.i32(12))";
assert.equal(source.split(lazy).length, 2, 'Expected final lazy assessment');
source = source.replace(lazy, "    d.call('calibrateEndgameScore',\n  " + lazy + ")");
fs.writeFileSync(file, source);
