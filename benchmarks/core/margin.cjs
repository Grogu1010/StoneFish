'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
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




const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const prev=require('../../prior/models.json');
fs.mkdirSync('field',{recursive:true});
const models=[];
function change(code,a,b){assert.equal(code.split(a).length,2,a);return code.replace(a,b)}
const src=fs.readFileSync('prior/2.js','utf8'),entry=prev[1];
assert.equal(entry.name,'Margin');assert.equal(hash(src),entry.hash);
const gate='const reducedRoot = natural && rootGuard';
const aspiration='delta = Math.max(aspMin, Math.min(aspMax, osc + aspPad));';
// Margin exposes more precise cutoff scores. Refine the following
// iteration using that information without changing evaluation weights.
function adapt(code){
 return change(code,aspiration,aspiration+`
        if(natural && !race && !rootInCheck && depth>=9){
         if(osc<=12 && completedRootRun>=3 && !retried && !unsettled)
           delta=Math.min(delta,28+osc);
         else if(retried || osc>=40)delta=Math.max(delta,Math.min(165,osc+60));
        }`);
}
function guard(code){
 return change(code,gate,'const reducedRoot = aspirationResearches===retriesAtLastDepth && !sharp && completedRootRun>=3 && natural && rootGuard');
}
function quiet(code){
 return change(code,'const carefulLMR=normalLMR.slice();',`
    for(let d=5;d<32;d++)for(let m=5;m<64;m++){
      const divisor=m<9?1.96:m<18?1.76:1.55;
      normalLMR[(d<<6)|m]=(0.85+Math.log(d)*Math.log(m)/divisor)|0;
    }
    const carefulLMR=normalLMR.slice();`);
}
for(const [name,code] of [['Window',adapt(src)],['Guard',guard(src)],['Priority',quiet(src)],['Composite',quiet(guard(adapt(src)))]]){
 const id=models.length+1;
 const checks=check(code);
 assert.equal(checks.checksum,-53366);
 models.push({id,name,hash:hash(code),...checks});
 console.log('Verified',name,checks);
 fs.writeFileSync('field/'+id+'.js',code);
}
assert.equal(new Set(models.map(m=>m.hash)).size,4);
fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));
