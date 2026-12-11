'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function ctx(file){const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);return c;}
const q=JSON.parse(fs.readFileSync(process.env.STONEFISH_NEURAL_NETWORK,'utf8')).weights,H=16,B=768*H,O=B+H,E=O+H,T=E+H;
const clamp=x=>Math.max(0,Math.min(512,x));
function expected(g,base){
 let ph=0;const a=q.slice(B,O),b=q.slice(B,O);
 for(let i=0;i<64;i++){const p=g.boardState[i];if(!p)continue;const t=Math.abs(p)-1;ph+=[0,1,1,2,4,0][t];const w=((p>0?0:6)+t)*64+i,k=((p>0?6:0)+t)*64+(i^56);for(let j=0;j<H;j++){a[j]+=q[w*H+j];b[j]+=q[k*H+j];}}
 if(ph<=6||Math.abs(base)>1200)return base;
 // Bare king branch is outside correction; test both sides.
 const nonKings=[...g.boardState].filter(p=>p&&Math.abs(p)!==6);
 if(!nonKings.some(p=>p>0)||!nonKings.some(p=>p<0))return base;
 ph=Math.min(24,ph);let mg=0,eg=0;for(let j=0;j<H;j++){const d=clamp(a[j])-clamp(b[j]);mg+=d*q[O+j];eg+=d*q[E+j];}
 const x=g.side*Math.trunc(Math.trunc((ph*mg+(24-ph)*eg)/24)*100/65536)+Math.trunc(q[T]*100/256);
 return base+Math.sign(x)*Math.round(150*Math.tanh(Math.min(1200,Math.abs(x))/150));
}
test('trained residual matches independent integer model, preserves endgames and legal play',()=>{
 const a=ctx(process.env.STONEFISH_RESIDUAL_CONTROL),b=ctx('models/v6_5.js');let count=0,changed=0;
 const fixtures=['8/8/8/4k3/8/8/3Q4/4K3 w - - 0 1','4k3/8/8/3pP3/8/8/8/4K3 w - e6 0 1','r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'];
 function check(g){const fen=g.fen(),base=a.stonefishV65EvaluateRaw(g),actual=b.stonefishV65EvaluateRaw(g);assert.equal(actual,expected(g,base),fen);assert.equal(g.fen(),fen);count++;changed+=Number(base!==actual);}
 fixtures.forEach(f=>check(new a.Chess(f)));
 for(let seed of [1234,5678,8901,2468]){const g=new a.Chess();for(let i=0;i<80&&!g.game_over();i++){check(g);const m=g.fastMoves();seed=(Math.imul(seed,1664525)+1013904223)>>>0;g._applyRaw(m[seed%m.length],true);}}
 assert.ok(changed>=50);console.log(JSON.stringify({type:'residual-parity',count,changed}));
 for(const fen of fixtures){const g=new b.Chess(fen),before=JSON.stringify([...g.positionCounts]);const m=b.getStonefishV65Move(g);assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),before);assert.ok(m&&g.move(m));}
});
