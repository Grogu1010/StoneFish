'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
function load(file){
  const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
  vm.runInContext([...files,file].map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);
  return c;
}
const [a,b]=process.argv.slice(2).map(load);
const weights=[0,0,1,1,2,4,0];
const synthetic=[
 new a.Chess().fen(),
 '8/4P3/8/8/8/8/7k/4K3 w - - 0 1',
 '7k/8/8/8/8/8/8/R3K3 w - - 0 1',
 'r6k/7p/8/P1P5/2P5/8/5K2/R7 w - - 0 1',
 'r6k/7p/8/P1P5/2P5/8/5K2/R7 b - - 0 1',
 'r6k/8/8/P1P5/2P5/8/5K2/R7 w - - 0 1',
 'r4k2/8/5p2/p1p5/5p1p/8/7P/R6K b - - 0 1',
 '4k3/8/8/3p4/3P4/8/2K5/8 w - - 0 1'
];
const history=require('./v6_5_capture_conversion_trajectory.json').fixtures.map(f=>{
 const g=new a.Chess();
 for(const m of [f.opening,f.moves].join(' ').split(' ').filter(Boolean))assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]}));
 return g.fen();
});
let changed=0,eligible=0;
for(const fen of [...synthetic,...history]){
 const g=new a.Chess(fen),pieces=Array.from(g.boardState).filter(p=>p&&Math.abs(p)!==6);
 const relevant=pieces.reduce((n,p)=>n+weights[Math.abs(p)],0)<=6&&pieces.some(p=>p>0)&&pieces.some(p=>p<0);
 const p=a.stonefishV65EvaluateRaw(g),q=b.stonefishV65EvaluateRaw(new b.Chess(fen));
 assert.ok(Number.isFinite(p)&&Number.isFinite(q));
 if(!relevant)assert.equal(q,p,fen);else eligible++;
 if(p!==q){changed++;assert.ok(Math.abs(p-q)<=250,fen);}
 console.log(JSON.stringify({type:'drive',fen,relevant,parent:p,candidate:q}));
}
assert.ok(changed>0,'Expected contested endgame score changes');
console.log(JSON.stringify({type:'summary',positions:synthetic.length+history.length,eligible,changed}));
