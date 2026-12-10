'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
const root = path.resolve(__dirname, '..');
const files = ['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js','models/v6_5.js'];
const read = f => fs.readFileSync(path.join(root,f),'utf8');
const context = vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
vm.runInContext(files.map(read).join('\n;\n')+'\n;globalThis.Chess=Chess;', context);
const fens = [
 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
 'rnbqkbnr/ppp2ppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3',
 '8/4P3/8/8/8/8/7k/4K3 w - - 0 1',
 '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1'
];
const uci = m => m && m.from+m.to+(m.promotion||'');
test('candidate A retains the exact released WASM binary',()=>{
 const extract = s => s.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
 assert.equal(extract(read('models/v6_5.js')),extract(read('models/v6_4.js')));
});
test('fixed-node mode retains v6.4 results and leaves caller positions intact',()=>{
 for(const fen of fens){
  const a=new context.Chess(fen),b=new context.Chess(fen),opts={nodes:16384,depth:8};
  const m4=context.getStonefishV64Move(a,opts),m5=context.getStonefishV65Move(b,opts);
  assert.equal(a.fen(),fen);assert.equal(b.fen(),fen);
  assert.equal(uci(m5),uci(m4));
  for(const field of ['score','nodes','depth','fullRootDepth']) assert.equal(context.SF65_LAST_SEARCH[field],context.SF64_LAST_SEARCH[field],field+' '+fen);
  assert.ok(b.move(m5));
 }
});
test('adaptive candidate returns legal live-search moves without mutation',()=>{
 for(const fen of fens){
  const g=new context.Chess(fen);
  const move=context.getStonefishV65Move(g);
  assert.equal(g.fen(),fen);
  assert.ok(context.SF65_LAST_SEARCH.nodes>0);
  assert.ok(g.move(move));
 }
});
