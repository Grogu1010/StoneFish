'use strict';
// A narrowly verified adaptive exit in stable slight-disadvantage
// positions, motivated by fresh full-history blocker diagnostics.
// Neither a time/depth cap nor automatic acceptance of a stable leader.
const fs=require('node:fs'),assert=require('node:assert/strict');
const [input,output]=process.argv.slice(2);let s=fs.readFileSync(input,'utf8');
function once(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
once('      let prevPrevScore = 0;','      let prevPrevScore = 0;\n      let plateauThirdScore = NaN, plateauAttempts=0, plateauConfirmed=0;');
once('        prevPrevScore = prevScore;','        plateauThirdScore = prevPrevScore;\n        prevPrevScore = prevScore;');
once('        const proofStable = defensive ||',`        const minusPlateau = sharp && lastFullDepth >= 18 && completedRootRun >= 6
          && prevScore >= -150 && prevScore < -25 && game.halfmove < 80
          && Math.abs(prevScore-prevPrevScore) <= 6
          && Math.max(prevScore,prevPrevScore,plateauThirdScore)-Math.min(prevScore,prevPrevScore,plateauThirdScore) <= 8;
        const proofStable = minusPlateau || defensive ||`);
once('(dominance || closeProof || tightClose || defensive)', '(dominance || closeProof || tightClose || defensive || minusPlateau)');
once('          allRivalAttempts++;','          allRivalAttempts++;\n          if (minusPlateau && !defensive && !tightClose) plateauAttempts++;');
once('const floor = prevScore - (defensive ? 4 : dominance ? 18 : tightClose ? 4 : 8);',
 'const floor = prevScore - (minusPlateau || defensive ? 4 : dominance ? 18 : tightClose ? 4 : 8);');
once('const threshold = floor + (defensive ? 4 : dominance ? -10 : tightClose ? 4 : 12);',
 'const threshold = floor + (minusPlateau ? 0 : defensive ? 4 : dominance ? -10 : tightClose ? 4 : 12);');
once('            allRivalConfirmed++;','            allRivalConfirmed++;\n            if (minusPlateau && !defensive && !tightClose) plateauConfirmed++;');
once('        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed,',
 '        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed, plateauAttempts, plateauConfirmed,');
fs.writeFileSync(output,s);
