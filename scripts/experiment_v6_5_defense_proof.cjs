'use strict';
// Verified defensive early-exit eligibility. No extra depth or node/time
// allocation: use the existing full-rival selective-search proof path.
const fs=require('node:fs'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const [control,out]=process.argv.slice(2);assert.ok(control&&out);
let s=fs.readFileSync(control,'utf8');const hash=x=>createHash('sha256').update(x).digest('hex');
assert.equal(hash(s),'d441059836c6671f49fbe4b95ca037e009318ad46f244af1491ba8593dd4d60c');
function once(a,b){assert.equal(s.split(a).length,2,'anchor '+a);s=s.replace(a,b);}
once('      let prevPrevScore = 0;','      let prevPrevScore = 0;\n      let prevThirdScore = 0;\n      let defenseAttempts=0,defenseConfirmed=0;');
once('        const proofStable = !sharp ||','        const defenseProof = sharp && lastFullDepth >= 18 && completedRootRun >= 5\n          && prevScore >= -1200 && prevScore < -150 && game.halfmove < 80\n          && Math.max(prevScore,prevPrevScore,prevThirdScore)-Math.min(prevScore,prevPrevScore,prevThirdScore)<=12\n          && Math.abs(prevScore-prevPrevScore)<=6;\n        const proofStable = defenseProof || !sharp ||');
once('&& Math.abs(prevScore - prevPrevScore) <= 18 && (dominance || closeProof || tightClose)','&& Math.abs(prevScore - prevPrevScore) <= 18 && (dominance || closeProof || tightClose || defenseProof)');
once('&& elapsed >= 120 && elapsed < fullMaxTimeMs * 0.65','&& elapsed >= 120 && elapsed < fullMaxTimeMs * (defenseProof ? 0.8 : 0.65)');
once('          allRivalAttempts++;','          allRivalAttempts++;\n          defenseAttempts += Number(defenseProof);');
once('          const floor = prevScore - (dominance ? 18 : tightClose ? 4 : 8);','          const floor = prevScore - (defenseProof ? 4 : dominance ? 18 : tightClose ? 4 : 8);');
once('          const threshold = floor + (dominance ? -10 : tightClose ? 4 : 12);','          const threshold = floor + (defenseProof ? 0 : dominance ? -10 : tightClose ? 4 : 12);');
once('            allRivalConfirmed++;','            allRivalConfirmed++;\n            defenseConfirmed += Number(defenseProof);');
once('        prevPrevScore = prevScore;','        prevThirdScore = prevPrevScore;\n        prevPrevScore = prevScore;');
once('        sharpContext: sharp,','        sharpContext: sharp, defenseAttempts, defenseConfirmed,');
fs.writeFileSync(out,s);
console.log(JSON.stringify({type:'candidate',sha256:hash(s),note:'Strict all-rival selective verification in stable negative roots, no new depth/allowance.'}));
