'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { buildWorkerBundle } = require('../worker-assets.cjs');

// Disjoint from both earlier Vanguard suites. Rotate shards so no worker
// draws all six extra pairs. Swap the order of the two colours per pair.
const suites = {};
for (const trial of ['relay','stride','anchor']) {
  for (const opponent of ['v67','v67reserve']) {
    suites[trial+'-'+opponent]={ start:100, opponent, candidate:'v67'+trial,
      offset:2*Object.keys(suites).length, label:trial[0].toUpperCase()+trial.slice(1) };
  }
}
function report(paths) {
  const rows = paths.flatMap(p => fs.readFileSync(p,'utf8').trim().split('\n').map(s=>JSON.parse(s)));
  assert.equal(rows.length,600);
  const openings=new Map();
  for(const g of rows) {
    assert.ok(g.fen && ['white','black','draw'].includes(g.outcome));
    if(openings.has(g.openingIndex)) assert.equal(openings.get(g.openingIndex),g.fen);
    openings.set(g.openingIndex,g.fen);
  }
  assert.equal(openings.size,50);
  console.log('Distinct starting FENs: '+new Set(openings.values()).size);
  for (const [suite, {start,opponent,candidate}] of Object.entries(suites)) {
    const games = rows.filter(g=>g.suite===suite);
    assert.equal(games.length,100);
    const points = g => g.outcome===g.side ? 1 : g.outcome==='draw' ? 0.5 : 0;
    const pairs = [];
    for (let i=start;i<start+50;i++) {
      const pair=games.filter(g=>g.openingIndex===i);
      assert.deepEqual(pair.map(g=>g.side).sort(),['black','white']);
      assert.equal(pair[0].fen,pair[1].fen);
      pairs.push(points(pair[0])+points(pair[1]));
    }
    const win=games.filter(g=>points(g)===1).length;
    const draw=games.filter(g=>points(g)===0.5).length;
    const score=win+draw/2;
    const avg=k=>games.reduce((s,g)=>s+g.metrics[k].thinkMs,0)/games.reduce((s,g)=>s+g.metrics[k].moves,0);
    const margin=2.01*Math.sqrt(50*pairs.reduce((s,x)=>s+(x-score/50)**2,0)/49);
    console.log(JSON.stringify({suite,opponent,win,draw,loss:100-win-draw,score,pairedMargin95:margin,
      candidateMs:avg(candidate),opponentMs:avg(opponent),speed:avg(opponent)/avg(candidate)}));
  }
}
async function run(shard,suite) {
  assert.ok(Number.isInteger(shard)&&shard>=0&&shard<16);
  const { start,opponent,candidate,offset,label }=suites[suite];
  const ctx=vm.createContext({performance,console,atob});
  ctx.self=ctx;
  vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
  const commit=ctx.commitChosenMove;
  const file='trial-'+suite+'-'+shard+'.jsonl';
  fs.writeFileSync(file,'');
  for (let i=start+((shard+offset)%16);i<start+50;i+=16) {
    for (const side of (i%2 ? ['white','black'] : ['black','white'])) {
      const [w,b]=side==='white'?[candidate,opponent]:[opponent,candidate];
      const moves=[];
      let fen;
      ctx.commitChosenMove=(game,move)=>{
        if (!moves.length) fen=game.fen();
        const key=game.side===1?w:b;
        const info=key===candidate?ctx['SF67'+label+'_LAST_SEARCH']:key==='v67reserve'?ctx.SF67Reserve_LAST_SEARCH:ctx.SF67_LAST_SEARCH;
        assert.ok(info && Number.isFinite(info.score));
        moves.push([move.from+move.to+(move.promotion||''),info.score,info.depth,Math.round(info.ms)]);
        commit(game,move);
      };
      const result=await ctx.playTestGame(w,b,Infinity,i);
      assert.equal(moves.length,result.metrics[candidate].moves+result.metrics[opponent].moves);
      const row={suite,side,...result,fen};
      console.log(JSON.stringify(row));
      fs.appendFileSync(file,JSON.stringify({...row,moves})+'\n');
    }
  }
}
if(process.argv[2]==='report') report(process.argv.slice(3));
else run(Number(process.argv[2]),process.argv[3]).catch(e=>{console.error(e);process.exitCode=1});
