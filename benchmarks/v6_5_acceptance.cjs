'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {summarize}=require('./v6_5.cjs');
const {games:holdoutGames,bookHash}=require('./v6_5_holdout.cjs');
const expectedGames=new Map(holdoutGames.map(g=>[g.id,g]));

// Only score complete, color-paired, real-default matches on one exact
// candidate and one exact baseline. Never combine speed from one candidate
// with strength from another or count an unfinished game as a draw.
function evaluate(shards){
 assert.ok(Array.isArray(shards)&&shards.length>0,'No match shards');
 const first=shards[0].suite;
 assert.ok(first&&first.mode==='default'&&first.split==='holdout','Require default holdout results');
 assert.match(first.candidateHash,/^[a-f0-9]{64}$/);
 assert.match(first.baselineHash,/^[a-f0-9]{64}$/);
 assert.match(first.bundleHash,/^[a-f0-9]{64}$/);
 const seen=new Set(),pairs=new Map(),games=[];
 for(const {suite,results} of shards){
  assert.equal(suite.mode,'default');assert.equal(suite.split,'holdout');assert.equal(suite.bookHash,bookHash,'Frozen holdout book mismatch');
  for(const k of ['candidateHash','baselineHash','bundleHash'])assert.equal(suite[k],first[k],k+' mismatch');
  assert.equal(results.length,suite.games,'Incomplete shard');
  assert.deepEqual(results.map(g=>g.id).sort((a,b)=>a-b),[...suite.ids].sort((a,b)=>a-b),'Unexpected game IDs');
  for(const g of results){
   assert.ok(!seen.has(g.id),'Duplicate game ID');seen.add(g.id);
   const expected=expectedGames.get(g.id);
   assert.ok(expected&&g.opening===expected.opening&&g.v65Side===expected.zeroSide,'Game does not match frozen holdout manifest');
   assert.ok(['win','draw','loss'].includes(g.outcome),'Invalid outcome');
   assert.equal(g.truncated,false,'Unfinished game cannot qualify');
   assert.ok([1,-1].includes(g.v65Side),'Invalid color');
   for(const k of ['v65Ms','v64Ms','v65Moves','v64Moves'])assert.ok(Number.isFinite(g[k])&&g[k]>0,'Missing measured '+k);
   const colors=pairs.get(g.opening)||[];colors.push(g.v65Side);pairs.set(g.opening,colors);
   games.push(g);
  }
 }
 assert.ok([...pairs.values()].every(c=>c.length===2&&c[0]===-c[1]),'Require both colors per opening');
 const summary=summarize(games,'default');
 const {win,loss,draw}=summary;
 const rawSpeed=(games.reduce((s,g)=>s+g.v64Ms,0)/games.reduce((s,g)=>s+g.v64Moves,0))/(games.reduce((s,g)=>s+g.v65Ms,0)/games.reduce((s,g)=>s+g.v65Moves,0));
 const checks={
  sample:games.length===holdoutGames.length&&holdoutGames.every(g=>seen.has(g.id)),
  ratio:win>0&&win>=5*loss,
  score:6*(2*win+draw)>=10*games.length,
  speed:rawSpeed>=2.5
 };
 return {type:'acceptance',candidateHash:first.candidateHash,baselineHash:first.baselineHash,bundleHash:first.bundleHash,
  summary,rawSpeed,checks,pass:Object.values(checks).every(Boolean)};
}
function readShard(file){
 const rows=fs.readFileSync(file,'utf8').split(/\r?\n/).filter(l=>l.startsWith('{')).map(l=>JSON.parse(l));
 const suites=rows.filter(r=>r.type==='suite');assert.equal(suites.length,1,'Expected exactly one suite');
 return {suite:suites[0],results:rows.filter(r=>r.type==='game')};
}
if(require.main===module){
 try{const report=evaluate(process.argv.slice(2).map(readShard));console.log(JSON.stringify(report,null,2));if(!report.pass)process.exitCode=1;}
 catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={evaluate};
