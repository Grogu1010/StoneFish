'use strict';

// Enable exact child draws only from a theoretically drawn K+P vs K
// root. The search still verifies any alternative that can lose.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, 'wasm_v64_search.cjs');
let source = fs.readFileSync(file, 'utf8');
function replace(anchor, replacement) {
  assert.equal(source.split(anchor).length, 2, 'Expected one anchor: ' + anchor);
  source = source.replace(anchor, replacement);
}
const drawnPawn = `andThen(d.eqz(d.gget('incPhase')),
        andThen(d.eq(d.add(h.getPCnt(d.i32(1)), h.getPCnt(d.i32(8))), d.i32(1)),
          d.eqz(d.call('evaluateSolvedPawnEnding'))))`;
replace(`      d.call('isInsufficientMaterial'), d.i32(0))
  );
}`, `      d.call('isInsufficientMaterial'), andThen(d.gget('rootSolvedPawnDraw'), ${drawnPawn}))
  );
}`);
replace("  // 0. isExactDraw(ply) -> i32", "  b.addGlobal('rootSolvedPawnDraw', T_I32, true, 0);\n  // 0. isExactDraw(ply) -> i32");
replace("    d.gset('pawnHash', d.get('pKey')),", `    d.gset('pawnHash', d.get('pKey')),
    d.gset('rootSolvedPawnDraw', ${drawnPawn}),`);
fs.writeFileSync(file, source);
