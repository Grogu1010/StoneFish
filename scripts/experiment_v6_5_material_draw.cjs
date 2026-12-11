'use strict';
// Experimental follow-up to CycleExit + BishopBlockade. Do not change
// fixed-work, explicit clocks or the ordinary draw policy when down material.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [input,output] = process.argv.slice(2);
const src = fs.readFileSync(input,'utf8');
const anchor = 'const contempt = armxPlan?.contempt ?? ultraPlan?.drawRecovery ?? (staticScore <= -30 ? -12 : 18);';
assert.equal(src.split(anchor).length,2);
const policy = `
      if (adaptive && contempt < 0 && staticScore > -200 && game.halfmove >= 3) {
        let edge = 0, pawns = 0;
        for (const p of game.boardState) {
          edge += game.side * Math.sign(p)*[0,0,3,3,5,9,0][Math.abs(p)];
          if (Math.abs(p) === 1) pawns += game.side * Math.sign(p);
        }
        if (edge >= 3 && edge + pawns >= 1) contempt = 22;
      }
`;
fs.writeFileSync(output,src.replace(anchor,anchor.replace('const','let')+policy.trimEnd()));
