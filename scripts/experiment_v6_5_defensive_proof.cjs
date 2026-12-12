'use strict';
// Experimental extension of the existing all-rival proof to deep, stable
// disadvantage. No changed draw scores, time limits or selective reductions.
const fs=require('node:fs');
const assert=require('node:assert/strict');
function defensiveProofEligible({sharp,depth,run,score,previous,staticScore,mateBound}) {
  return depth >= (sharp ? 16 : 14) && run >= 5 &&
    score <= -80 && score > -mateBound && staticScore <= -80 &&
    Math.abs(score-previous) <= 8;
}
function build(input,output) {
  let s=fs.readFileSync(input,'utf8');
  function patch(a,b) {
    assert.equal(s.split(a).length,2,a);
    s=s.replace(a,()=>b);
  }
  patch('  const M_BOARD = 0x0000;',defensiveProofEligible.toString()+'\n  const M_BOARD = 0x0000;');
  patch('      for (let depth = startingDepth; depth <= targetDepth; depth += 1) {',
    '      let defensiveProofAttempts = 0, defensiveProofConfirmed = 0;\n      for (let depth = startingDepth; depth <= targetDepth; depth += 1) {');
  patch('        const proofStable = !sharp || tightClose ||',
    `        const defensive = defensiveProofEligible({sharp,depth:lastFullDepth,run:completedRootRun,
          score:prevScore,previous:prevPrevScore,staticScore,mateBound:MATE_BOUND});
        const proofStable = defensive || !sharp || tightClose ||`);
  patch('(dominance || closeProof || tightClose)', '(dominance || closeProof || tightClose || defensive)');
  patch('          allRivalAttempts++;','          allRivalAttempts++;\n          if (defensive) defensiveProofAttempts++;');
  patch('const floor = prevScore - (dominance ? 18 : tightClose ? 4 : 8);',
    'const floor = prevScore - (defensive ? 4 : dominance ? 18 : tightClose ? 4 : 8);');
  patch('const threshold = floor + (dominance ? -10 : tightClose ? 4 : 12);',
    'const threshold = floor + (defensive ? 4 : dominance ? -10 : tightClose ? 4 : 12);');
  patch('            allRivalConfirmed++;','            allRivalConfirmed++;\n            if (defensive) defensiveProofConfirmed++;');
  patch('        allRivalAttempts,','        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed,');
  fs.writeFileSync(output,s);
}
function check() {
  const valid={sharp:true,depth:16,run:5,score:-150,previous:-147,staticScore:-130,mateBound:29000};
  assert.ok(defensiveProofEligible(valid));
  assert.ok(defensiveProofEligible({...valid,sharp:false,depth:14}));
  for(const change of [{depth:15},{run:4},{score:-79},{score:-29000},{previous:-140},
    {staticScore:-79}])assert.ok(!defensiveProofEligible({...valid,...change}),JSON.stringify(change));
  console.log('DefensiveProof eligibility checks passed.');
}
module.exports={defensiveProofEligible};
if(require.main===module) {
  if(process.argv[2]==='--check')check();
  else build(process.argv[2],process.argv[3]);
}
