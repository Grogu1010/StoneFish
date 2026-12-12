'use strict';
// Targeted early-exit guard for contested queen/minor endgames. The
// development trajectory contained three high-regret, shallow confirmed
// decisions in this material class. Not a general ban on repetitions.
const fs=require('node:fs'),assert=require('node:assert/strict');
const [input,output]=process.argv.slice(2);
let s=fs.readFileSync(input,'utf8');
function patch(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
patch('      const rootGuard = options.rootGuard !== false;',`      const rootGuard = options.rootGuard !== false;
      const queenConversion = adaptive && options.depth === undefined
        && material.phase >= 8 && material.phase <= 12
        && game.boardState.includes(5) && game.boardState.includes(-5);
      let queenLeadGuardIterations = 0;`);
patch('        const verifyLead = exposed && prevScore >= 150;',`        const verifyQueenLead = queenConversion && prevScore >= 80
          && prevScore < MATE_BOUND && lastFullDepth < 18;
        if (verifyQueenLead) queenLeadGuardIterations++;
        const verifyLead = (exposed && prevScore >= 150) || verifyQueenLead;`);
patch('        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed,',
  '        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed, queenLeadGuardIterations,');
fs.writeFileSync(output,s);
