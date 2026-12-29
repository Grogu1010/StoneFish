'use strict';
// Audit only. Run after the match in a separate job. The engine and the play
// jobs never fetch or consult these games.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {rules, openings, score} = require('./plan-match.cjs');
const {observe, repeated} = require('./gravity-ultra.cjs');

function archive() {
  const refs = require('./plan-gravity-refs.json');
  const git = (...args) => execFileSync('git', args, {encoding:'utf8',maxBuffer:16*1024*1024});
  assert.equal(refs.length,16);
  for (const hash of refs) assert.match(hash,/^[0-9a-f]{40}$/);
  git('fetch','--quiet','--no-tags','--depth=1','origin',...refs);
  return refs.flatMap((hash,shard) => {
    const s=JSON.parse(git('show',hash+':tournament-state.json'));
    assert.equal(s.shard,shard);
    assert.equal(s.active,null);
    return s.rows;
  });
}
const result = row => row.outcome===row.side ? 'W' : row.outcome==='draw' ? 'D' : 'L';
function replay(rows) {
  const {Chess,ctx}=rules(),ids=openings();
  assert.equal(rows.length,100);
  assert.deepEqual(rows.map(r=>r.i).sort((a,b)=>a-b),Array.from({length:100},(_,i)=>i));
  return rows.map(row=>{
    assert.equal(row.openingIndex,ids[row.i%50]);
    assert.equal(row.side,row.i<50?'white':'black');
    assert(row.phase===6 && row.opponent==='v67' && row.budget===null);
    const g=new Chess();
    ctx.applyVariedOpening(g,row.openingIndex);
    assert.equal(g.fen(),row.fen);
    let previous=null,first=null,core=null,turns=0,returns=0,alerts=0;
    for (const [j,[uci,,depth,value,,reason,reuse]] of row.moves.entries()) {
      const m=g.fastMoves().find(r=>g._alg(r.from)+g._alg(r.to)+(r.promotion?g._typeChar(r.promotion):'')===uci);
      assert(m,'Illegal move in game '+row.i+' at ply '+(j+1));
      if ((g.side===1)===(row.side==='white')) {
        turns++;
        const repeat=repeated(g,m);
        returns+=Number(repeat);
        const quiet=!m.captured&&!m.promotion&&!g.fastGivesCheck(m);
        const sample=reason==='forced' ? {state:null} : observe(reuse?previous:null,value,quiet,repeat);
        previous=sample.state;
        if (sample.reason && depth>=4) {
          alerts++;
          first ||= {turn:turns,ply:j+1,uci,value,reason:sample.reason};
          if (sample.loop||sample.passive) core ||= {turn:turns,ply:j+1,reason:sample.loop?'repeat':'passive'};
        }
      }
      g._applyRaw(m,true);
    }
    assert.equal(g.historyStack.length,row.plies);
    assert.equal(turns,row.metrics.plan.moves);
    const ending=g.in_checkmate()?'mate':g.halfmove>=100?'50 moves':g._insufficientMaterial()?'material':
      g.positionCounts.get(g.fastPositionKey())>=3?'threefold':!g.fastMoves().length?'stalemate':null;
    assert(ending);
    assert.equal(ending==='mate'?(g.side===1?'black':'white'):'draw',row.outcome);
    return {i:row.i,baseline:result(row),turns,ending,returns,first,core,alerts};
  });
}
function compare(old,now) {
  assert(now);
  for (const field of ['i','side','fen','openingIndex','opponent','phase','budget']) assert.equal(now[field],old[field]);
  const n=Math.max(old.moves.length,now.moves.length);
  let divergence=null,firstReview=null,switches=0,reviews=0;
  for(let j=0;j<n;j++){
    const a=old.moves[j]?.[0],b=now.moves[j]?.[0],s=now.moves[j]?.[19];
    if(s){
      firstReview ||= j+1;
      reviews++;
      switches+=Number(s.changed);
    }
    if(!divergence&&a!==b){
      const ours=(j%2===0)===(old.side==='white');
      divergence={ply:j+1,old:a,new:b,by:!ours?'v6.7':s?.changed?'Ultra':'base search'};
    }
  }
  if(!divergence)assert.equal(now.outcome,old.outcome);
  return {result:result(now),identical:!divergence,divergence,firstReview,reviews,switches};
}
function run(rows,match) {
  rows.sort((a,b)=>a.i-b.i);
  const games=replay(rows);
  const count=fn=>games.filter(fn).length;
  const total=fn=>games.reduce((sum,g)=>sum+fn(g),0);
  const audit={baseline:score(rows),plies:rows.reduce((s,r)=>s+r.moves.length,0),
    decisions:total(g=>g.turns),winDecisions:total(g=>g.baseline==='W'?g.turns:0),
    flaggedWins:count(g=>g.baseline==='W'&&g.first),flaggedLosses:count(g=>g.baseline==='L'&&g.first),
    flaggedDraws:count(g=>g.baseline==='D'&&g.first),coreHits:count(g=>g.core),
    earlier:count(g=>g.core&&g.first.ply<g.core.ply)};
  if(match){
    assert.equal(match.length,100);
    const byId=new Map(match.map(r=>[r.i,r]));
    for(const g of games)Object.assign(g,compare(rows[g.i],byId.get(g.i)));
    audit.ultra=score(match);
    audit.identicalWins=count(g=>g.baseline==='W'&&g.identical);
    audit.retainedWins=count(g=>g.baseline==='W'&&g.result==='W');
    audit.gainedWins=count(g=>g.baseline!=='W'&&g.result==='W');
    audit.reviewedGames=count(g=>g.reviews);
    audit.changedGames=count(g=>g.switches);
    audit.switches=total(g=>g.switches);
    const summary=process.env.GITHUB_STEP_SUMMARY;
    if(summary)fs.appendFileSync(summary,[
      '','### Gravity Ultra I vs the original Gravity match','',
      '- '+audit.identicalWins+'/74 winning games identical on every ply',
      '- '+audit.retainedWins+'/74 wins retained, '+audit.gainedWins+'/26 other games converted to wins',
      '- '+audit.reviewedGames+' games reviewed, '+audit.switches+' switches in '+audit.changedGames+' games','',
      '| Game | Gravity | Ultra | First different ply | Switches |','|---|---|---|---|---|',
      ...games.filter(g=>!g.identical).map(g=>'| '+g.i+' | '+g.baseline+' | '+g.result+' | '+g.divergence.ply+' ('+g.divergence.by+') | '+g.switches+' |'),''
    ].join('\n'));
  }
  console.log(JSON.stringify(audit));
  fs.writeFileSync('summary-ultra.json',JSON.stringify({audit,games},null,2)+'\n');
  assert.equal(audit.baseline.wins,74);
  assert.equal(audit.flaggedWins,0);
  assert.equal(audit.flaggedLosses,15);
  assert.equal(audit.flaggedDraws,11);
  assert.equal(audit.coreHits,26);
  // Do not certify a score if the winning-line requirement failed.
  if(match)assert.equal(audit.identicalWins,74,'Check summary-ultra.json for the first changed ply in each line');
}
if(require.main===module){
  const baseline=process.argv[2]?JSON.parse(fs.readFileSync(process.argv[2],'utf8')):archive();
  const match=process.argv.includes('--baseline-only')?null:Array.from({length:16},(_,i)=>
    fs.readFileSync('plan-v67-6-'+i+'.jsonl','utf8').trim().split('\n').map(JSON.parse)).flat();
  run(baseline,match);
}
module.exports={compare};
