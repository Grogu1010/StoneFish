'use strict';

// Check a twofold revisit while the search still sees an advantage. Use
// spare time from the normal search and require a comparable live score.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');

const [input, output] = process.argv.slice(2);
const hash = text => createHash('sha256').update(text).digest('hex');
let source = fs.readFileSync(input, 'utf8');
assert.equal(hash(source), '126eff6d92e76b127eb92d6a0dcabd2d8d613203f72c7e4ddb119fe13f907949');
function replace(anchor, next) {
  assert.equal(source.split(anchor).length, 2, 'Expected one parent anchor: ' + anchor);
  source = source.replace(anchor, () => next);
}
replace('if((counts.get(game.fastPositionKey())||0)>=2)return 2;',
  'if((counts.get(game.fastPositionKey())||0)>=1)return 2;');
replace('try{if((counts.get(game.fastPositionKey())||0)>=2)return 1;}',
  'try{if((counts.get(game.fastPositionKey())||0)>=1)return 1;}');
replace('return staticScore>=150&&score>=-20&&Math.abs(score)<29000&&depth>=8;',
  'return staticScore>=80&&score>=120&&score<29000&&depth>=8;');
replace('function repetitionKillSelect(moves,best,risk,probe,canContinue){',
  'function repetitionKillSelect(moves,best,risk,probe,canContinue,floor){');
replace('if(bound>=100)return {move:m,bound};', 'if(bound>=floor)return {move:m,bound};');
replace('staticScore>=150 && game.halfmove>=4 && [...game.positionCounts.values()].some(n=>n>=2);',
  'staticScore>=80 && game.halfmove>=4;');

const reserveStart = source.indexOf('        // When the current leader is an immediate draw threat');
const reserveEnd = source.indexOf('        // New confidence path:', reserveStart);
assert.ok(reserveStart >= 0 && reserveEnd > reserveStart, 'Expected original review reserve');
source = source.slice(0, reserveStart) + source.slice(reserveEnd);
replace('if(repetitionKillActive && repetitionKillEligible(staticScore,prevScore,lastFullDepth)){',
  'if(repetitionKillActive && !recoveredDepth && completedDepth===lastFullDepth\n        && repetitionKillEligible(staticScore,prevScore,lastFullDepth)){');
replace('if(remaining>=15 && W.getNodeCount()<hardNodeLimit){',
  'if(remaining>=15 && W.getNodeCount()<hardNodeLimit){\n            const floor=Math.max(100,prevScore-12);');
replace('W.evalCandidate(i,lastFullDepth-1,-100,1-100,limit)',
  'W.evalCandidate(i,lastFullDepth-1,-floor,1-floor,limit)');
replace('},()=>performance.now()+3<searchDeadline&&W.getNodeCount()<limit);',
  '},()=>performance.now()+3<searchDeadline&&W.getNodeCount()<limit,floor);');
replace('cycleRiskMax=48;', 'cycleRiskMax=0;');
fs.writeFileSync(output, source);
console.log(JSON.stringify({ type: 'candidate', sha256: hash(source), parent: 'RepetitionKillPawnGeometry',
  history: 'twofold or reply into twofold', lowerBound: 'max(100, previous score - 12)', reservesTime: false }));
