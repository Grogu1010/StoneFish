'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { buildWorkerBundle } = require('../worker-assets.cjs');

// Select distinct positions in seed order before any match starts.
const suites={direct:{start:0,opponent:'v66'},parent:{start:0,opponent:'v67forge'}};
function select(){
  const ctx=vm.createContext({performance,console,atob});
  ctx.self=ctx;
  vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
  const Chess=vm.runInContext('Chess',ctx);
  const used=new Set(), ids=[];
  for(let i=501;ids.length<50 && i<650;i++){
    const game=new Chess();
    ctx.applyVariedOpening(game,i);
    const key=game.fen().split(' ').slice(0,4).join(' ');
    if(used.has(key)||game.game_over()) continue;
    used.add(key);
    ids.push(i);
  }
  assert.equal(ids.length,50);
  fs.appendFileSync(process.env.GITHUB_OUTPUT,'ids='+JSON.stringify(ids)+'\n');
  console.log(ids);
}
const seed=i=>JSON.parse(process.env.OPENINGS)[i];
const candidate='v67compass';
function report(paths) {
  const rows = paths.flatMap(p => fs.readFileSync(p,'utf8').trim().split('\n').map(s=>JSON.parse(s)));
  assert.equal(rows.length,200);
  assert.equal(new Set(rows.map(g=>g.fen.split(' ').slice(0,4).join(' '))).size,50);
  for(const id of JSON.parse(process.env.OPENINGS)){
    const pair=rows.filter(g=>g.openingIndex===id);
    assert.equal(pair.length,4);
    assert.equal(new Set(pair.map(g=>g.fen)).size,1);
  }
  for (const [suite, {start,opponent}] of Object.entries(suites)) {
    const games = rows.filter(g=>g.suite===suite);
    assert.equal(games.length,100);
    assert.equal(new Set(games.map(g=>g.fen)).size,50);
    assert.ok(games.every(g=>g.fen && ['white','black','draw'].includes(g.outcome)));
    const points = g => g.outcome===g.side ? 1 : g.outcome==='draw' ? 0.5 : 0;
    const pairs = [];
    for (let i=start;i<start+50;i++) {
      const pair=games.filter(g=>g.openingIndex===seed(i));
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
      compassMs:avg(candidate),opponentMs:avg(opponent),speed:avg(opponent)/avg(candidate)}));
  }
}
async function run(shard,suite) {
  assert.ok(Number.isInteger(shard)&&shard>=0&&shard<16);
  const { start,opponent }=suites[suite];
  const ctx=vm.createContext({performance,console,atob});
  ctx.self=ctx;
  vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
  const commit=ctx.commitChosenMove;
  const file='compass-'+suite+'-'+shard+'.jsonl';
  fs.writeFileSync(file,'');
  for (let i=start+((shard+(suite==='parent'?8:0))%16);i<start+50;i+=16) {
    for (const side of (i%2?['white','black']:['black','white'])) {
      const [w,b]=side==='white'?[candidate,opponent]:[opponent,candidate];
      const moves=[];
      let fen;
      ctx.commitChosenMove=(game,move)=>{
        if (!moves.length) fen=game.fen();
        const key=game.side===1?w:b;
        const info=key===candidate?ctx.SF67Compass_LAST_SEARCH:opponent==='v66'?ctx.SF66_LAST_SEARCH:ctx.SF67Forge_LAST_SEARCH;
        assert.ok(info && Number.isFinite(info.score));
        moves.push([move.from+move.to+(move.promotion||''),info.score,info.depth,Math.round(info.ms)]);
        commit(game,move);
      };
      const result=await ctx.playTestGame(w,b,Infinity,seed(i));
      assert.equal(moves.length,result.metrics[candidate].moves+result.metrics[opponent].moves);
      const row={suite,side,...result,fen};
      console.log(JSON.stringify(row));
      fs.appendFileSync(file,JSON.stringify({...row,moves})+'\n');
    }
  }
}
if(process.argv[2]==='select') select();
else if(process.argv[2]==='report') report(process.argv.slice(3));
else run(Number(process.argv[2]),process.argv[3]).catch(e=>{console.error(e);process.exitCode=1});
