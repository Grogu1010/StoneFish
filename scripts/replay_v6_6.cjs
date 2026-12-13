// Reconstruct positions from diagnostics, including history. No match clocks.
'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const ctx = vm.createContext({ atob, Buffer, performance, console });
for (const file of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra','models/v6_5','models/v6_6']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file+'.js'),'utf8'),ctx);
}
const Chess = vm.runInContext('Chess',ctx);
const uci = m => m.from + m.to + (m.promotion || '');
function play(game,m) {
  if (!game.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4] || 'q'})) throw Error('Illegal move '+m);
}
const [file,...specs] = process.argv.slice(2);
if (!file) throw Error('Expected diagnostics.txt [game:ply ...] (one-based, including opening)');
const records = new Map();
for (const block of fs.readFileSync(file,'utf8').split(/^=== GAME /m).slice(1)) {
  const moves = block.match(/^Moves: (.*)/m)[1].trim().split(/\s+/).filter(m=>/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m));
  const timed = block.split('Every timed move:')[1].trim().split('\n').length - 1;
  records.set(parseInt(block,10),{moves,opening:moves.length-timed,timed});
}
if (!records.size) throw Error('No games in report');
const ids = [...records.keys()];
const jobs = specs.length ? specs : ids.filter((_,i)=>i%2===0).slice(0,24).map((id,i)=>{
  const {opening,timed} = records.get(id);
  return id+':'+(opening+1+Math.floor(timed*((17*i+1)%24)/24));
});
const totals = {65:0,66:0};
let changed = 0;
for (const [i,job] of jobs.entries()) {
  const [id,ply] = job.split(':').map(Number);
  const r = records.get(id);
  if (!r || !Number.isInteger(ply) || ply<=r.opening || ply>r.moves.length) throw Error('Invalid position '+job);
  const g = new Chess();
  for (const m of r.moves.slice(0,ply-1)) play(g,m);
  g.armxObservationStartPly = r.opening;
  const row = {job,fen:g.fen(),played:r.moves[ply-1]};
  for (const v of (i%2 ? [65,66] : [66,65])) {
    ctx['stonefishV'+v+'ResetSearch']();
    const start = performance.now();
    const move = uci(ctx['getStonefishV'+v+'Move'](g));
    const ms = Math.round(performance.now()-start);
    const {score,depth,nodes,replyChecks,reversal,forecastExit} = ctx['SF'+v+'_LAST_SEARCH'];
    if (g.fen()!==row.fen || g.historyStack.length!==ply-1) throw Error('Root changed');
    play(g,move);
    g.undo();
    row[v] = {move,ms,score,depth,nodes,replyChecks,reversal,forecastExit};
    totals[v]+=ms;
  }
  if (row[65].move !== row[66].move) changed++;
  console.log(JSON.stringify(row));
}
console.log(JSON.stringify({positions:jobs.length,changed,mean65:totals[65]/jobs.length,mean66:totals[66]/jobs.length}));
