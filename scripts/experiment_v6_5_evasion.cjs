'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const [input,output] = process.argv.slice(2);
let s = fs.readFileSync(input,'utf8');
assert.equal(createHash('sha256').update(s).digest('hex'),
  '5df4b223403eb2c07268a600a14cc7920a94e61d7ce009ef118d5250fae0ac90');
function patch(a,b) {
  assert.equal(s.split(a).length,2,a);
  s = s.replace(a,()=>b);
}
// Require a stable full-search leader and prove every legal escape
// one ply deeper than normal verification. No extension to the clock.
patch('      let allRivalAttempts = 0;', '      let evasionAttempts = 0, evasionConfirmed = 0;\n      let allRivalAttempts = 0;');
patch('        const proofStable = defensive',`        const evasion = rootInCheck && rootLen <= 6 && lastFullDepth >= 14
          && depth < targetDepth && completedRootRun >= 4
          && Math.abs(prevScore) < MATE_BOUND && Math.abs(prevScore-prevPrevScore) <= 10;
        const proofStable = evasion || defensive`);
patch('rootGuard && !rootInCheck && proofStable','rootGuard && (!rootInCheck || evasion) && proofStable');
patch('dominance || closeProof || tightClose || defensive)', 'dominance || closeProof || tightClose || defensive || evasion)');
patch('          allRivalAttempts++;',`          allRivalAttempts++;
          if (evasion) evasionAttempts++;
          const reviewDepth = evasion ? depth + 1 : depth;`);
patch('const floor = prevScore - (defensive ?', 'const floor = prevScore - (evasion ? 5 : defensive ?');
patch('const threshold = floor + (defensive ?', 'const threshold = floor + (evasion ? 0 : defensive ?');
patch('W.evalCandidate(0, depth - 1, -floor','W.evalCandidate(0, reviewDepth - 1, -floor');
patch('W.evalCandidate(i, depth - 1, -threshold','W.evalCandidate(i, reviewDepth - 1, -threshold');
patch('            verifiedLeaderDepth = Math.max(verifiedLeaderDepth, depth);\n            verifiedRootDepth = depth;',`            if (evasion) evasionConfirmed++;
            verifiedLeaderDepth = Math.max(verifiedLeaderDepth, reviewDepth);
            verifiedRootDepth = reviewDepth;`);
patch('        allRivalAttempts, defensiveProofAttempts,','        evasionAttempts, evasionConfirmed, allRivalAttempts, defensiveProofAttempts,');
fs.writeFileSync(output,s);
