'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const entry=require('../../archive/models.json').find(m=>m.name==='Development');
assert(entry);
const base=fs.readFileSync('archive/'+entry.id+'.js','utf8');
const old='const pace=0.38*riskFactor;',next='const pace=0.41*riskFactor;';
assert.equal(base.split(old).length,2);
assert(!base.includes('ARMX_1_6'));
const tuned=base.replace(old,next);
assert.equal(tuned.replace(next,old),base);
fs.mkdirSync('field',{recursive:true});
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

const models=[base,tuned].map((code,i)=>{
 const id=i+1,name=i?'Development41':'Development';
 const result=check(code);
 const hash=crypto.createHash('sha256').update(code).digest('hex');
 console.log('Verified',name,hash,result);
 fs.writeFileSync('field/'+id+'.js',code);
 return {...entry,id,name,hash,...result,pace:i?0.41:0.38,originalId:entry.id};
});
assert.equal(models[0].checksum,models[1].checksum);
assert.equal(models[0].checksum,entry.checksum);
fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));
