'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const [parent,candidate]=process.argv.slice(2);
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
function context(file){
 const c=vm.createContext({performance:{now:()=>0},console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext([...files,file].map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);
 return c;
}
const fens=[
 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
 'r3k2r/p1ppqpb1/bn2pnp1/2pPN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
 'rnbqkbnr/ppp2ppp/8/3pP3/8/8/PPP1PPPP/RNBQKBNR w KQkq d6 0 3',
 '8/4P3/8/8/8/8/7k/4K3 w - - 0 1',
 '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
 'r5k1/5p1p/6p1/6N1/8/1Q6/5PPP/6K1 w - - 0 1',
 '8/2P2pk1/6p1/3R4/8/4K3/5PP1/8 w - - 0 1'
];
const [a,b]=[context(parent),context(candidate)];
function probe(c,g,nodes){
 const before=JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
 const evalRaw=c.stonefishV65EvaluateRaw(g);
 const m=c.getStonefishV65Move(g,{nodes,depth:12});
 const s=c.SF65_LAST_SEARCH;
 assert.equal(JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]),before);
 assert.ok(m&&g.move(m));g.undo();
 assert.equal(JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]),before);
 return {move:m.from+m.to+(m.promotion||''),score:s.score,nodes:s.nodes,depth:s.depth,evalRaw};
}
const roots=fens.map(f=>c=>new c.Chess(f));
for(const f of require('./v6_5_defensive_roots.json').fixtures.slice(0,12))roots.push(c=>{
 const g=new c.Chess();
 for(const u of (f.opening+' '+f.moves).trim().split(/\s+/))assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}));
 return g;
});
let checks=0;
for(const root of roots)for(const nodes of [32768,131072]){
 assert.deepEqual(probe(a,root(a),nodes),probe(b,root(b),nodes));checks++;
}
console.log(JSON.stringify({type:'fixed-work-parent-parity',checks}));
