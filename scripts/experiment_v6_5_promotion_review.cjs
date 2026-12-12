'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {advancedPasser} = require('./experiment_v6_5_razor_race.cjs');
const [input,output] = process.argv.slice(2);
let s = fs.readFileSync(input,'utf8');
assert.equal(createHash('sha256').update(s).digest('hex'),
  '146f7dc763e09d34e7d613bce371af1ce17e89bfa85941dd78b644be06137315');
function patch(a,b) {
  assert.equal(s.split(a).length,2,a);
  s = s.replace(a,()=>b);
}
// A roughly balanced pawn race can reverse with a single tempo.
// Use ordinary full search while the score is inside the uncertainty band.
patch('function cycleReplyTarget',advancedPasser.toString()+'\nfunction cycleReplyTarget');
patch('      let exposed = false;',`      const enemyPasser = adaptive && advancedPasser(game.boardState,-game.side);
      let exposed = false;`);
patch('const verifyLead = exposed && prevScore >= 150;',`const verifyLead = (exposed && prevScore >= 150) ||
          (enemyPasser && Math.abs(prevScore) <= 100);`);
fs.writeFileSync(output,s);
