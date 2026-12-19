'use strict';
const fs=require('node:fs'),vm=require('node:vm'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const code=fs.readFileSync('field/1.js','utf8');
for(const row of require('../../prior/standings.json')) console.log('Rank',row.name,row.points,row.speed,row.bishop.activeChain);
const samples=fs.readdirSync('samples').filter(x=>x.endsWith('.gz')).flatMap(x=>JSON.parse(zlib.gunzipSync(fs.readFileSync('samples/'+x))).moves.filter(m=>m.model==='v67'&&m.legalMoves>1));
const ctx=vm.createContext({atob,Buffer,console,performance});
for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
vm.runInContext(code,ctx);
const Chess=vm.runInContext('Chess',ctx);
const games=Array.from({length:24},(_,i)=>new Chess(samples[Math.floor(i*samples.length/24)].fen));
function measure(label){
 let saved=0,spent=0;
 const a=ctx.ARMX_1_6,old=ctx.armx15FullPlanSearch;
 let full=0,count=0;
 ctx.armx15FullPlanSearch=(...args)=>{const t=performance.now(),v=old(...args);full+=performance.now()-t;count++;return v};
 let elapsed=0,planning=0,sorting=0,plans=0,orders=0;
 ctx.ARMX_1_6={...a,plan(...args){const t=performance.now(),v=a.plan(...args);planning+=performance.now()-t;plans++;return v},
 order(...args){const t=performance.now(),v=a.order(...args);sorting+=performance.now()-t;orders++;return v}};
 const engine=ctx.createStonefishV67Engine();
 for(const g of games){
  const t=performance.now(),move=engine.getStonefishV67Move(g);
  elapsed+=performance.now()-t;
  assert(move);const s=engine.SF67_LAST_SEARCH;saved+=+!!s.armxSaved;spent+=+!!s.armxSpent;
 }
 console.log('Timing',JSON.stringify({label,saved,spent,plans,orders,elapsed,planning,sorting,full,count,percent:100*(full+planning+sorting)/elapsed}));
 ctx.ARMX_1_6=a;ctx.armx15FullPlanSearch=old;
}
measure('original');
require('./build.cjs');
for(const id of [1,2,3]){
 vm.runInContext(fs.readFileSync('field/'+id+'.js','utf8'),ctx);
 measure(JSON.parse(fs.readFileSync('field/models.json'))[id-1]?.name||id);
}
