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
// Once a race looks close, a single volatile score cannot clear the
// review. Let a stable zero through only for fresh all-move verification.
patch('      let exposed = false;', '      let raceSeen = false, zeroRun = 0, balancedProof = 0;\n      let exposed = false;');
patch('        const verifyLead = (exposed && prevScore >= 150) ||\n          (enemyPasser && Math.abs(prevScore) <= 100);',
`        if (enemyPasser && lastFullDepth >= 8 && Math.abs(prevScore) <= 100) raceSeen = true;
        const exposedLead = exposed && prevScore >= 150;
        const verifyLead = exposedLead || raceSeen;
        const balanced = raceSeen && zeroRun >= 3 && completedRootRun >= 4
          && lastFullDepth >= 16 && depth < targetDepth;`);
patch('if (adaptive && !verifyLead && rootGuard && (!rootInCheck || evasion)',
  'if (adaptive && (!verifyLead || balanced) && rootGuard && (!rootInCheck || evasion)');
patch('const reviewDepth = evasion ?', 'const reviewDepth = (balanced || evasion) ?');
patch('const floor = prevScore - (evasion ?', 'const floor = balanced ? 0 : prevScore - (evasion ?');
patch('const threshold = floor + (evasion ?', 'const threshold = floor + (balanced || evasion ?');
patch('if (evasion) evasionConfirmed++;','if (balanced) balancedProof++;\n            if (evasion) evasionConfirmed++;');
patch('        prevScore = iterBestScore;',`        prevScore = iterBestScore;
        zeroRun = !reducedRoot && prevScore === 0 ? zeroRun + 1 : 0;`);
patch('        evasionAttempts, evasionConfirmed,','        raceSeen, balancedProof, evasionAttempts, evasionConfirmed,');
fs.writeFileSync(output,s);
