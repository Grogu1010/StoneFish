'use strict';

// Require decisive separation for early verification in sharp, close
// positions. An inconclusive check falls back to the existing search.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');

const [input, output] = process.argv.slice(2);
const hash = text => createHash('sha256').update(text).digest('hex');
let source = fs.readFileSync(input, 'utf8');
assert.equal(hash(source), '816377aecac4b88f71a5bd57a87ae80810602778630016a5a1b518af8d01b30e');
function replace(anchor, next) {
  assert.equal(source.split(anchor).length, 2, 'Expected parent anchor: ' + anchor);
  source = source.replace(anchor, () => next);
}
replace('        const dominance = prevScore >= 20 && secondBestGap >= 30;',
  '        const dominance = prevScore >= 20 && secondBestGap >= 30;\n        const sharpClose = sharp && !dominance;');
replace('&& lastFullDepth >= 10 && completedDepth === lastFullDepth',
  '&& lastFullDepth >= (sharpClose ? 16 : 10) && completedDepth === lastFullDepth');
replace('          const floor = prevScore - (dominance ? 18 : tightClose ? 4 : 8);',
  '          const floor = prevScore - (sharpClose ? 4 : dominance ? 18 : tightClose ? 4 : 8);');
replace('          const threshold = floor + (dominance ? -10 : tightClose ? 4 : 12);',
  '          const threshold = floor + (sharpClose ? -4 : dominance ? -10 : tightClose ? 4 : 12);');
fs.writeFileSync(output, source);
console.log(JSON.stringify({ type: 'candidate', sha256: hash(source), parent: 'PawnGeometry',
  gate: 'sharp close proof starts at full-root depth 16 and verifies a 4cp separation' }));
