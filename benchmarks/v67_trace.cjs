'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { buildWorkerBundle } = require('../worker-assets.cjs');

function report(paths) {
  const games = paths.flatMap(p => fs.readFileSync(p,'utf8').trim().split('\n').map(s=>JSON.parse(s)));
  assert.equal(games.length,100);
  assert.equal(new Set(games.map(g=>g.openingIndex+'-'+g.side)).size,100);
  const win = games.filter(g=>g.outcome===g.side).length;
  const draw = games.filter(g=>g.outcome==='draw').length;
  const average = k => games.reduce((a,r)=>a+r.metrics[k].thinkMs,0)/games.reduce((a,r)=>a+r.metrics[k].moves,0);
  console.log(JSON.stringify({win,draw,loss:100-win-draw,score:win+draw/2,v67:average('v67'),v66:average('v66'),speed:average('v66')/average('v67')}));
}

async function run(shard) {
  const ctx = vm.createContext({ performance, console, atob });
  ctx.self = ctx;
  vm.runInContext(buildWorkerBundle('test-worker.js'), ctx);
  const commit = ctx.commitChosenMove;
  const file = 'trace-'+shard+'.jsonl';
  fs.writeFileSync(file,'');
  for (let i=shard;i<50;i+=16) {
    for (const side of ['white','black']) {
      const [w,b] = side==='white' ? ['v67','v66'] : ['v66','v67'];
      const moves = [];
      let fen;
      // The worker stops its move timer before calling commitChosenMove.
      ctx.commitChosenMove = (game,move) => {
        if (!moves.length) fen = game.fen();
        const info = (game.side===1?w:b)==='v67' ? ctx.SF67_LAST_SEARCH : ctx.SF66_LAST_SEARCH;
        moves.push([move.from+move.to+(move.promotion||''), info.score, info.depth, Math.round(info.ms), info.recoveredDepth||0, info.replyChecks||0, info.replyFailures||0, info.replyAborts||0]);
        commit(game,move);
      };
      const result = await ctx.playTestGame(w,b,Infinity,i);
      assert.equal(moves.length,result.metrics.v67.moves+result.metrics.v66.moves);
      const line = JSON.stringify({side,...result,fen,moves});
      console.log(line);
      fs.appendFileSync(file,line+'\n');
    }
  }
}
if (process.argv[2]==='report') report(process.argv.slice(3));
else run(Number(process.argv[2])).catch(e=>{console.error(e);process.exitCode=1});
