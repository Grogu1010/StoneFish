'use strict';
const fs=require('node:fs'),vm=require('node:vm'),{execFileSync}=require('node:child_process');
const source=fs.readFileSync('models/v6_6.js','utf8');
const encoded=source.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
fs.writeFileSync('base.wasm',Buffer.from(encoded,'base64'));
const c=vm.createContext({Buffer,console,performance,atob});
for(const file of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra','models/v6_6'])
 vm.runInContext(fs.readFileSync(file+'.js','utf8'),c);
const Chess=vm.runInContext('Chess',c);
const fixtures=require('./cases67.json').map(row=>new Chess(row[2]));
fixtures.push(new Chess());
const variants={base:encoded};
for(const level of ['O2','O3','Oz']){
 execFileSync('wasm-opt',['--all-features','-'+level,'base.wasm','-o',level+'.wasm']);
 variants[level]=fs.readFileSync(level+'.wasm').toString('base64');
}
const candidates=Object.entries(variants).map(([name,wasmB64])=>({name,engine:c.createStonefishV66Engine({wasmB64}),times:[],ok:true}));
const expected=new Map();
for(let pass=-1;pass<5;pass++){
 const order=pass<0?candidates:candidates.slice(pass%4).concat(candidates.slice(0,pass%4));
 for(const v of order){
  let total=0;
  for(const [i,g] of fixtures.entries()){
   const fen=g.fen(),start=performance.now();
   const m=v.engine.getStonefishV66Move(g,{nodes:pass<0?16384:131072});
   total+=performance.now()-start;
   const {score,depth,nodes}=v.engine.SF66_LAST_SEARCH;
   const sig=[m.from,m.to,m.promotion,score,depth,nodes].join('/');
   if(g.fen()!==fen)throw Error('Board changed');
   if(pass<0)continue;
   if(!expected.has(i))expected.set(i,sig);
   if(sig!==expected.get(i))v.ok=false;
  }
  if(pass>=0)v.times.push(total);
 }
}
const results=candidates.map(({name,times,ok})=>({name,ok,times,median:[...times].sort((a,b)=>a-b)[2]}));
const ref=results[0];
if(!ref.ok)throw Error('Nondeterministic control');
const winner=results.filter(r=>r.ok&&r.median<ref.median*.98&&r.times.filter((t,i)=>t<ref.times[i]).length>=4).sort((a,b)=>a.median-b.median)[0]||ref;
console.log('Kernel',JSON.stringify({results,winner:winner.name}));
fs.writeFileSync('kernel.js',source.replace(encoded,variants[winner.name]));
fs.writeFileSync('kernel-results.json',JSON.stringify(results));
