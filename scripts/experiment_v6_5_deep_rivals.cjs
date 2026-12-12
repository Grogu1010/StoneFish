'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const [input,output] = process.argv.slice(2);
let s = fs.readFileSync(input,'utf8');
assert.equal(createHash('sha256').update(s).digest('hex'),
  '823a15c9cd4c42b7f69dd882d72f50981543f9663f0641449a98e3978b52223a');
function patch(a,b) {
  assert.equal(s.split(a).length,2,a);
  s = s.replace(a,()=>b);
}
// Extend the extra-ply verification to stable leaders with volatile scores.
// The leader must hold its latest evaluation within 5cp, and all other
// legal moves must fail to beat that conservative lower bound.
patch('      let evasionAttempts', '      let deepAttempts = 0, deepConfirmed = 0;\n      let evasionAttempts');
patch('        if (adaptive && !verifyLead && rootGuard && (!rootInCheck || evasion) && proofStable',`        const drift = Math.abs(prevScore-prevPrevScore);
        const standard = proofStable && drift <= 18 && (dominance || closeProof || tightClose || defensive || evasion);
        const extra = !standard && !rootInCheck && depth < targetDepth && lastFullDepth >= 14
          && completedRootRun >= 4 && drift <= 35 && Math.abs(prevScore) < MATE_BOUND;
        if (adaptive && !verifyLead && rootGuard && (!rootInCheck || evasion) && (standard || extra)`);
patch('          && Math.abs(prevScore - prevPrevScore) <= 18 && (dominance || closeProof || tightClose || defensive || evasion)\n','');
patch('const reviewDepth = evasion ?',`if (extra) deepAttempts++;
          const deeper = evasion || extra;
          const reviewDepth = deeper ?`);
patch('const floor = prevScore - (evasion ?', 'const floor = prevScore - (deeper ?');
patch('const threshold = floor + (evasion ?', 'const threshold = floor + (deeper ?');
patch('if (evasion) evasionConfirmed++;','if (extra) deepConfirmed++;\n            if (evasion) evasionConfirmed++;');
patch('        evasionAttempts, evasionConfirmed,','        deepAttempts, deepConfirmed, evasionAttempts, evasionConfirmed,');
fs.writeFileSync(output,s);
