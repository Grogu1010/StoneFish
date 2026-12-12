'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const [input,output] = process.argv.slice(2);
let s = fs.readFileSync(input,'utf8');
assert.equal(createHash('sha256').update(s).digest('hex'),
  '64a47e61e9cb8d3b0e38a206f02739b2cad5e79d0329d6fb1deaf20f83384b25');
function patch(a,b) {
  assert.equal(s.split(a).length,2,a);
  s = s.replace(a,()=>b);
}
// For otherwise ineligible roots, use a conservative estimate from the
// last pair of complete scores. The incumbent must hold that floor and
// every rival must fail to exceed it by more than eight centipawns.
// Never cross the draw boundary with the permitted gap.
patch('      let evasionAttempts', '      let windowAttempts = 0, windowHits = 0;\n      let evasionAttempts');
patch('        if (adaptive && (!verifyLead || balanced) && rootGuard && (!rootInCheck || evasion) && proofStable',
`        const drift = Math.abs(prevScore-prevPrevScore);
        const standard = proofStable && drift <= 18 && (dominance || closeProof || tightClose || defensive || evasion);
        const windowTest = !standard && !verifyLead && !rootInCheck && completedRootRun >= 3 &&
          lastFullDepth >= 14 && drift <= 28 && Math.abs(prevScore) < MATE_BOUND &&
          Math.abs(prevPrevScore) < MATE_BOUND && Math.sign(prevScore) === Math.sign(prevPrevScore);
        if (adaptive && (!verifyLead || balanced) && rootGuard && (!rootInCheck || evasion) && (standard || windowTest)`);
patch('          && Math.abs(prevScore - prevPrevScore) <= 18 && (dominance || closeProof || tightClose || defensive || evasion)\n','');
patch('          allRivalAttempts++;','          allRivalAttempts++;\n          if (windowTest) windowAttempts++;');
patch('const floor = balanced ?',`const bound = Math.min(prevScore,prevPrevScore);
          const low = bound > 0 ? Math.max(1,bound-4) : bound === 0 ? 0 : bound-4;
          const floor = windowTest ? low : balanced ?`);
patch('const threshold = floor + (balanced', 'const threshold = windowTest ? (low > 0 ? low+8 : low === 0 ? 0 : Math.min(-1,low+8)) : floor + (balanced');
patch('if (balanced) balancedProof++;','if (windowTest) windowHits++;\n            if (balanced) balancedProof++;');
patch('        raceSeen, balancedProof,','        windowAttempts, windowHits, raceSeen, balancedProof,');
fs.writeFileSync(output,s);
