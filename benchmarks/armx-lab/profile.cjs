'use strict';
const fs=require('node:fs'),vm=require('node:vm'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const code=fs.readFileSync('field/1.js','utf8');
for(const l of code.split('\n'))if(l.length<240&&/ultraPlan|armx|aspir|extraEffort|fullMaxTime|riskFactor|stableRoot|stableCount|rootGap|timePolicy|probeMin|lastFullDepth|oscill|rootInCheck|now\(\)/i.test(l))console.log('Control',l.trim());
const samples=fs.readdirSync('samples').filter(x=>x.endsWith('.gz')).flatMap(x=>JSON.parse(zlib.gunzipSync(fs.readFileSync('samples/'+x))).moves.filter(m=>m.model==='v67'&&m.legalMoves>1));
const ctx=vm.createContext({atob,Buffer,console,performance});
for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
vm.runInContext(code,ctx);
const Chess=vm.runInContext('Chess',ctx);
const games=Array.from({length:24},(_,i)=>new Chess(samples[Math.floor(i*samples.length/24)].fen));
function measure(label){
 const a=ctx.ARMX_1_6;
 let elapsed=0,planning=0,sorting=0,plans=0,orders=0;
 ctx.ARMX_1_6={...a,plan(...args){const t=performance.now(),v=a.plan(...args);planning+=performance.now()-t;plans++;return v},
 order(...args){const t=performance.now(),v=a.order(...args);sorting+=performance.now()-t;orders++;return v}};
 const engine=ctx.createStonefishV67Engine();
 for(const g of games){
  const t=performance.now(),move=engine.getStonefishV67Move(g);
  elapsed+=performance.now()-t;
  assert(move);
 }
 console.log('Timing',JSON.stringify({label,plans,orders,elapsed,planning,sorting,percent:100*(planning+sorting)/elapsed}));
 ctx.ARMX_1_6=a;
}
measure('original');
