'use strict';

// The parent's fixed -20 floor excludes the engine's own draw score
// when the per-root contempt is higher. Keep the proof requirement.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');

const [input, output] = process.argv.slice(2);
const hash = text => createHash('sha256').update(text).digest('hex');
const source = fs.readFileSync(input, 'utf8');
assert.equal(hash(source), '126eff6d92e76b127eb92d6a0dcabd2d8d613203f72c7e4ddb119fe13f907949');
const signature = 'function repetitionKillEligible(staticScore,score,depth){return staticScore>=150&&score>=-20&&Math.abs(score)<29000&&depth>=8;}';
function eligible(staticScore, score, depth, contempt) {
  const drawFloor = Math.min(0, -(contempt | 0));
  return staticScore >= 150 && score >= drawFloor && Math.abs(score) < 29000 && depth >= 8;
}
assert.equal(eligible(180, -27, 28, 27), true);
assert.equal(eligible(180, -28, 28, 27), false);
assert.equal(eligible(-500, -27, 28, 27), false);
assert.equal(eligible(180, 0, 28, -15), true);
assert.equal(eligible(180, -15, 28, -15), false);
assert.equal(source.split(signature).length, 2, 'Expected exact parent function');
const call = 'repetitionKillEligible(staticScore,prevScore,lastFullDepth)';
assert.equal(source.split(call).length, 3, 'Expected both guard call sites');
const next = source.replace(signature, eligible.toString().replace('function eligible', 'function repetitionKillEligible'))
  .replaceAll(call, 'repetitionKillEligible(staticScore,prevScore,lastFullDepth,contempt)');
fs.writeFileSync(output, next);
console.log(JSON.stringify({ type: 'candidate', sha256: hash(next), source: 'RepetitionKillPawnGeometry', drawFloor: 'native root contempt' }));
