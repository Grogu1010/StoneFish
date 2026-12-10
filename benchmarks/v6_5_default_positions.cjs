'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js','models/v6_5.js'];
const code=files.map(f=>fs.readFileSync(path.join(root,f),'utf8')).join('\n;\n')+'\n;globalThis.Chess=Chess;';
const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(code,c);
const fens=[
 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQ1RK1 w kq - 2 6',
 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
 '4k3/5pp1/8/3R4/8/4K3/5PP1/3r4 w - - 0 1',
 '8/2P2pk1/6p1/3R4/8/4K3/5PP1/8 w - - 0 1',
 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 b - - 0 7',
 '8/8/4k3/2p5/2P1K3/8/8/8 w - - 0 1'
];
// Real default entrypoints; no time, node or depth overrides.
// Alternate engine order, clear each search state, and use two repeats.
function run(id,fen){
 c['stonefishV'+id+'ResetSearch']();
 const g=new c.Chess(fen),t=performance.now();
 const move=c['getStonefishV'+id+'Move'](g),ms=performance.now()-t,s=c['SF'+id+'_LAST_SEARCH'];
 assert.equal(g.fen(),fen);assert.ok(move&&g.move(move));assert.ok(s.nodes>0);
 return {ms,nodes:s.nodes,depth:s.depth,fullRootDepth:s.fullRootDepth,move:move.from+move.to+(move.promotion||'')};
}
for(const id of [64,65])c['getStonefishV'+id+'Move'](new c.Chess(),{depth:5,nodes:32768});
const rows=[];
for(let repeat=0;repeat<2;repeat++)for(let i=0;i<fens.length;i++){
 const order=(i+repeat)%2?[65,64]:[64,65],out={};
 for(const id of order)out[id]=run(id,fens[i]);
 const row={type:'position',repeat,fen:fens[i],baseline:out[64],candidate:out[65]};rows.push(row);console.log(JSON.stringify(row));
}
const mean=(key,field)=>rows.reduce((s,r)=>s+r[key][field],0)/rows.length;
const pct=(key,p)=>{const a=rows.map(r=>r[key].ms).sort((a,b)=>a-b);return a[Math.floor((a.length-1)*p)];};
console.log(JSON.stringify({type:'default-position-summary',positions:rows.length,speedup:mean('baseline','ms')/mean('candidate','ms'),baselineMeanMs:mean('baseline','ms'),candidateMeanMs:mean('candidate','ms'),baselineMedianMs:pct('baseline',.5),candidateMedianMs:pct('candidate',.5),baselineP95Ms:pct('baseline',.95),candidateP95Ms:pct('candidate',.95),baselineDepth:mean('baseline','fullRootDepth'),candidateDepth:mean('candidate','fullRootDepth'),moveAgreement:rows.filter(r=>r.baseline.move===r.candidate.move).length}));
