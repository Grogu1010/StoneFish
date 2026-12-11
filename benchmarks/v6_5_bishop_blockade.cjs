'use strict';
// Offline diagnostic only. Random legal material arrangements, unrelated to
// the match book. Compare changed static scores to a finite UCI reference.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const [parent, candidate, reference, seed='24681'] = process.argv.slice(2);
const files = ['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
function context(file) {
  const c = vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
  vm.runInContext([...files,file].map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);
  return c;
}
const a = context(parent), b = context(candidate);
let state = Number(seed) >>> 0;
const rand = n => Math.floor(((state = (Math.imul(state,1664525)+1013904223)>>>0)/4294967296)*n);
const queue = [];
for (let attempt=0; attempt<10000 && queue.length<256; attempt++) {
  const g = new a.Chess();
  g.boardState.fill(0);
  g.castling = 0;
  g.side = rand(2) ? 1 : -1;
  function place(p) {
    let sq;
    do { sq = Math.abs(p) === 1 ? 8+rand(48) : rand(64); } while (g.boardState[sq]);
    g.boardState[sq] = p;
    return sq;
  }
  g.kingSq[1] = place(6);
  g.kingSq[-1] = place(-6);
  const side = rand(2) ? 1 : -1;
  place(side*3);
  const count = 1+rand(4);
  for (let j=0;j<count;j++) place(side);
  for (let j=0,n=count+1+rand(3);j<n;j++) place(-side);
  if (g.in_check() || g._isAttacked(g.kingSq[-g.side],g.side) || !g.fastMoves().length) continue;
  const fen = g.fen();
  const old = a.stonefishV65EvaluateRaw(new a.Chess(fen));
  const next = b.stonefishV65EvaluateRaw(new b.Chess(fen));
  if (old === next) continue;
  assert.ok((next-old)*side*g.side > 0);
  queue.push({fen,old,next});
}
assert.equal(queue.length,256);
const engine = reference.endsWith('.js') ? spawn(process.execPath,[reference]) : spawn(reference,[]);
engine.stderr.pipe(process.stderr);
const send = m=>engine.stdin.write(m+'\n');
let index = 0, score, oldError = 0, newError = 0, improved = 0;
function start() {
  score = undefined;
  send('ucinewgame');
  send('position fen '+queue[index].fen);
  send('go nodes 60000');
}
createInterface({input:engine.stdout}).on('line',line=>{
  if (line==='readyok') start();
  const m = line.match(/score (cp|mate) (-?\d+) .* pv /);
  if (m) score = m[1]==='mate' ? Math.sign(+m[2])*1200 : Math.max(-1200,Math.min(1200,+m[2]));
  if (!line.startsWith('bestmove')) return;
  assert.ok(Number.isFinite(score));
  const row = queue[index++];
  const before = Math.abs(row.old-score), after = Math.abs(row.next-score);
  oldError += before;
  newError += after;
  improved += Number(after < before);
  console.log(JSON.stringify({...row,score}));
  if (index<queue.length) return start();
  console.log(JSON.stringify({seed,count:index,improved,parentMAE:oldError/index,candidateMAE:newError/index}));
  send('quit');
});
engine.on('close',code=>{assert.equal(code,0);assert.equal(index,queue.length);});
send('uci');
send('isready');
