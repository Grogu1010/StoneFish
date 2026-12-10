'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { summarize } = require('./v6_4.cjs');
const root = process.argv[2];
const expected = Number(process.argv[3] || 24);
assert.ok(root && Number.isInteger(expected) && expected >= 24 && expected % 2 === 0);
function files(dir) {
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
    const p=path.join(dir,e.name);
    return e.isDirectory()?files(p):e.name.endsWith('.jsonl')?[p]:[];
  });
}
const results=[];
for(const p of files(root)){
  const records=fs.readFileSync(p,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const suites=records.filter(x=>x.type==='suite');
  assert.equal(suites.length,1,'Missing unique suite: '+p);
  assert.equal(suites[0].mode,'default','Artificial benchmark rejected');
  assert.equal(suites[0].timeMs,null);
  assert.equal(suites[0].handicap,null);
  assert.equal(suites[0].nodes,null);
  const games=records.filter(x=>x.type==='game');
  assert.equal(games.length,suites[0].games,'Incomplete shard '+p);
  assert.deepEqual(games.map(x=>x.id).sort((a,b)=>a-b),suites[0].ids.slice().sort((a,b)=>a-b));
  results.push(...games);
}
assert.equal(results.length,expected,'Incomplete whole match');
assert.equal(new Set(results.map(x=>x.id)).size,expected,'Duplicate game IDs');
const pairs=new Map();
for(const g of results){
  const p=pairs.get(g.opening)||[];
  p.push(g.v64Side);pairs.set(g.opening,p);
}
assert.equal(pairs.size,expected/2);
assert.ok([...pairs.values()].every(p=>p.length===2&&p[0]===-p[1]),'Unbalanced colors');
const summary=summarize(results,'default');
console.log(JSON.stringify(summary,null,2));
if(process.env.GITHUB_STEP_SUMMARY){
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    '## Website-default match: '+summary.games+' games\n\n'+
    '| Metric | Value |\n|---|---:|\n'+
    '| Wins / draws / losses | '+summary.win+' / '+summary.draw+' / '+summary.loss+' |\n'+
    '| Match score | '+summary.scorePct+'% |\n'+
    '| 6.3 actual average ms | '+summary.v63AvgMs+' |\n'+
    '| 6.4 actual average ms | '+summary.v64AvgMs+' |\n'+
    '| Actual speed ratio | '+summary.speedup+'x |\n'+
    '| Move-cap draws | '+summary.truncatedGames+' |\n');
}
