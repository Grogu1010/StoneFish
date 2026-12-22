'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {buildWorkerBundle} = require('../worker-assets.cjs');

function engine(root) {
  const ctx = vm.createContext({ performance, console, atob });
  ctx.self = ctx;
  vm.runInContext(buildWorkerBundle('test-worker.js',root), ctx);
  return ctx;
}

function report(paths) {
  const games = paths.flatMap(p => fs.readFileSync(p,'utf8').trim().split('\n').map(s=>JSON.parse(s)));
  for (const build of ['original','pressure']) {
    const rows = games.filter(g=>g.build===build);
    assert.equal(rows.length,100);
    assert.equal(new Set(rows.map(g=>g.openingIndex+'-'+g.side)).size,100);
    const win = rows.filter(g=>g.outcome===g.side).length;
    const draw = rows.filter(g=>g.outcome==='draw').length;
    const average = k => rows.reduce((a,r)=>a+r.metrics[k].thinkMs,0)/rows.reduce((a,r)=>a+r.metrics[k].moves,0);
    console.log(JSON.stringify({build,win,draw,loss:100-win-draw,score:win+draw/2,v67:average('v67'),v66:average('v66'),speed:average('v66')/average('v67')}));
  }
}

async function run(shard) {
  const engines={original:engine(process.argv[3]),pressure:engine()};
  const file='browser-'+shard+'.jsonl';
  fs.writeFileSync(file,'');
  for(let i=shard;i<50;i+=16) {
    for (const side of ['white','black']) {
      // Both builds get the same colour and opening on the same runner.
      const order = (i + Number(side==='black'))%2 ? ['original','pressure'] : ['pressure','original'];
      for(const build of order) {
        const [w,b] = side==='white' ? ['v67','v66'] : ['v66','v67'];
        const result=await engines[build].playTestGame(w,b,Infinity,i);
        const line=JSON.stringify({build,side,...result});
        console.log(line);
        fs.appendFileSync(file,line+'\n');
      }
    }
  }
}
if(process.argv[2]==='report') report(process.argv.slice(3));
else run(Number(process.argv[2])).catch(e=>{console.error(e);process.exitCode=1});
