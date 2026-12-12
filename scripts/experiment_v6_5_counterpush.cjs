'use strict';
// Do not infer safety from a run of zeroes while advancing another
// pawn against an opponent's advanced passer. Keep the normal search.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const [input, output] = process.argv.slice(2);
const s = fs.readFileSync(input,'utf8');
assert.equal(createHash('sha256').update(s).digest('hex'),
  '4380035208c79f124c34588fecabc44d31669d3d9e651b19957bcc9351eda585');
const anchor = 'const balanced = raceSeen && zeroRun >= 3';
assert.equal(s.split(anchor).length,2);
fs.writeFileSync(output,s.replace(anchor,
  'const balanced = raceSeen && Math.abs(game.boardState[bestMove & 63]) !== 1 && zeroRun >= 3'));
