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
function tune(src,swing){
 const anchor='const extraEffort=natural ?';
 // Invest in balanced play only. Leave races, special recovery and forced play alone.
 const fraction=swing?0.10:0.06;
 const code=change(src,anchor,`const tempoBoost=natural && !race && !critical && !largeEdge && Math.abs(staticScore)<=225
          ? ${fraction} : 0;
      const extraEffort=natural ? (1+tempoBoost)*`);
 return change(code,'startingDepth, recovery, refutation, runner,','startingDepth, recovery, refutation, runner, tempoBoost,');
}
for(const [srcId,name] of [[3,'TempoSwing'],[4,'TempoBase']]){
 const src=fs.readFileSync('prior/'+srcId+'.js','utf8'),m=prev[srcId-1];
 assert.equal(m.name,name);assert.equal(hash(src),m.hash);
 const candidate=tune(src,srcId===3);
 for(const [code,label] of [[candidate,name+'Deep'],[src,name]]){
  const id=models.length+1,checks=check(code);
  assert.equal(checks.checksum,m.checksum);
  fs.writeFileSync('field/'+id+'.js',code);
  models.push({id,name:label,hash:hash(code),parent:m.hash,...checks});
  console.log('Verified',label,checks);
 }
}
assert.equal(new Set(models.map(m=>m.hash)).size,4);
fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));
