'use strict';
// Independent evaluation of development histories. Never linked into a model.
const {fixtures} = require('./v6_5_cycle_exit.json');
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const assert = require('node:assert/strict');
const [reference,scope='sample',offset='0',stride='1'] = process.argv.slice(2);
assert.ok(['sample','final'].includes(scope));
assert.ok(Number.isInteger(+offset) && Number.isInteger(+stride) && +offset >= 0 && +offset < +stride);
const engine = reference.endsWith('.js') ? spawn(process.execPath,[reference]) : spawn(reference,[]);
engine.stderr.pipe(process.stderr);
const send = m => engine.stdin.write(m+'\n');
const queue = [];
for (let index=+offset;index<fixtures.length;index+=+stride) {
  const f = fixtures[index], moves = f.moves.split(' ');
  for (let ply=moves.length%2; ply<=moves.length; ply+=2) {
    const back = (moves.length-ply)/2;
    if (scope==='final' ? back!==0 : back>3 && Math.floor(ply/2)%4!==0) continue;
    queue.push({index,ply,back,line:[f.opening,...moves.slice(0,ply)].join(' ')});
  }
}
assert.ok(queue.length);
let cursor = 0, result;
function start() {
  result = null;
  send('ucinewgame');
  send('isready');
}
createInterface({input:engine.stdout}).on('line',line=>{
  if (line==='uciok') start();
  if (line==='readyok') {
    send('position startpos moves '+queue[cursor].line);
    send('go nodes '+(scope==='final'?900000:100000));
  }
  const m = line.match(/\bscore (cp|mate) (-?\d+) (?!lowerbound|upperbound).*\bpv (\S+)/);
  if (m) result = {move:m[3],score:m[1]==='cp'?+m[2]:Math.sign(+m[2])*30000};
  if (!line.startsWith('bestmove ')) return;
  assert.ok(result);
  const {index,ply,back} = queue[cursor++];
  console.log(JSON.stringify({index,ply,back,...result}));
  if (cursor===queue.length) send('quit');
  else start();
});
engine.on('close',code=>{assert.equal(code,0);assert.equal(cursor,queue.length);});
send('uci');
