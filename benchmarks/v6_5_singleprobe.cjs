'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function instance(file){
 const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);
 return c;
}
const cs=[instance(process.argv[2]),instance(process.argv[3])];
const fens=[
 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQ1RK1 w kq - 2 6',
 '8/2P2pk1/6p1/3R4/8/4K3/5PP1/8 w - - 0 1',
 '4k3/5pp1/8/3R4/8/4K3/5PP1/3r4 w - - 0 1'
];
function probe(c,fen){
 const g=new c.Chess(fen),before=JSON.stringify([...g.positionCounts]);
 const start=performance.now();
 const m=c.getStonefishV65Move(g,{nodes:262144,depth:20});
 const ms=performance.now()-start,s=c.SF65_LAST_SEARCH;
 assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),before);assert.ok(m&&g.move(m));assert.ok(s.nodes>0);
 return {ms,move:m.from+m.to+(m.promotion||''),score:s.score,nodes:s.nodes,depth:s.depth};
}
// Warm both instances identically for engineering throughput only.
for(const c of cs)for(const f of fens)probe(c,f);
const rows=[];
for(let rep=0;rep<5;rep++)for(let i=0;i<fens.length;i++){
 const out=[];
 for(const j of ((rep+i)%2?[1,0]:[0,1]))out[j]=probe(cs[j],fens[i]);
 const {ms:a,...control}=out[0],{ms:b,...candidate}=out[1];
 assert.deepEqual(candidate,control,'Search changed at fixture '+i);
 rows.push([a,b]);console.log(JSON.stringify({type:'paired',rep,i,controlMs:a,candidateMs:b,nodes:control.nodes}));
}
const sum=j=>rows.reduce((s,r)=>s+r[j],0);
console.log(JSON.stringify({type:'summary',pairs:rows.length,controlMs:sum(0),candidateMs:sum(1),speedup:sum(0)/sum(1),exactSearchParity:true}));
