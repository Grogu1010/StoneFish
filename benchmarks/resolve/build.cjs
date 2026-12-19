'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const base=fs.readFileSync('field/1.js','utf8'),learn=fs.readFileSync('field/learned.js','utf8');
const large=require('./cache.cjs')(base),largeLearn=require('./cache.cjs')(learn);
const scripts=['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'].map(f=>new vm.Script(fs.readFileSync(f+'.js','utf8')));
function check(code){
 const c=vm.createContext({atob,Buffer,console,performance});
 for(const script of scripts)script.runInContext(c);
 vm.runInContext(code,c);
 const Chess=vm.runInContext('Chess',c),e=c.createStonefishV67Engine();
 const b=new Chess();
 let checksum=0,seed=937,roots=0;
 for(let i=0;i<90&&!b.game_over();i++){
  const legal=b.fastMoves();
  if(!legal.length)break;
  if(i%5===0)checksum+=e.stonefishV67EvaluateRaw(b)*(i+1);
  if(i===0||i===20||i===45||i===70){
   e.stonefishV67ResetSearch();
   const fen=b.fen(),m=e.getStonefishV67Move(b,{nodes:65536});
   if(b.fen()!==fen||!m||!new Chess(fen).move(m))throw Error('Illegal fixed search');
   roots++;
  }
  seed=(1664525*seed+1013904223)>>>0;
  b._applyRaw(legal[seed%legal.length],true);
 }
 if(roots<2)throw Error('Insufficient checks');
 const fresh=new Chess(),fen=fresh.fen();
 e.stonefishV67ResetSearch();
 const m=e.getStonefishV67Move(fresh);
 if(fresh.fen()!==fen||!m||!fresh.move(m))throw Error('Illegal natural search');
 return {roots,checksum};
}


const lookup='const memBuf=W.memory.buffer;';
const ctx=vm.createContext({atob,Buffer,console,performance});
for(const s of scripts)s.runInContext(ctx);
vm.runInContext(large.replace(lookup,'scope.nativeProbe=W;'+lookup),ctx);
const eng=ctx.createStonefishV67Engine(),W=ctx.nativeProbe;
const mem=new Uint8Array(W.memory.buffer),offset=193*65536;
assert.equal(mem.length,offset+16777216);
mem.fill(123,offset);eng.stonefishV67ResetSearch();
assert(mem.subarray(offset).every(x=>x===0),'Incomplete TT clear');
eng.getStonefishV67Move(new (vm.runInContext('Chess',ctx))(),{nodes:131072});
assert(mem.subarray(offset+12582912).some(x=>x!==0),'No TT writes in high range');
console.log('Verified full table clear and high addresses');
function edit(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,b)}
// Spend less in settled positions, protect the first few alternatives and
// concentrate late reductions on lower-ranked quiets.
let focus=edit(largeLearn,'m<5 || d<5 ? 1.92 : 1.76','d<5 || m<6 ? 1.98 : m<12 ? 1.76 : 1.57');
focus=edit(focus,'const pace=0.38*riskFactor;', 'const pace=(natural && !race && !rootInCheck && Math.abs(staticScore)>350 ? 0.32 : 0.38)*riskFactor;');
const models=[['Insight',learn],['Recall',large],['Resolve',largeLearn],['ResolveDeep',focus]].map(([name,code],i)=>{
 const result=check(code),id=i+1;
 const hash=crypto.createHash('sha256').update(code).digest('hex');
 console.log('Verified',name,hash,result);
 fs.writeFileSync('field/'+id+'.js',code);
 return {name,id,hash,...result};
});
assert.equal(models[1].checksum,-50867);
assert.equal(models[0].checksum,models[2].checksum);
assert.notEqual(models[0].checksum,models[1].checksum);
fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));
