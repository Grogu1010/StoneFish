'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const scripts=['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'].map(f=>new vm.Script(fs.readFileSync(f+'.js','utf8')));
function check(code){
 const c=vm.createContext({atob,Buffer,console,performance});
 for(const script of scripts)script.runInContext(c);
 vm.runInContext(code,c);
 const Chess=vm.runInContext('Chess',c),e=c.createStonefishV67Engine();
 const b=new Chess();
 const trace=[];let checksum=0,seed=937,roots=0;
 for(let i=0;i<90&&!b.game_over();i++){
  const legal=b.fastMoves();
  if(!legal.length)break;
  if(i%5===0)checksum+=e.stonefishV67EvaluateRaw(b)*(i+1);
  if(i===0||i===20||i===45||i===70){
   e.stonefishV67ResetSearch();
   const fen=b.fen(),m=e.getStonefishV67Move(b,{nodes:65536});
   if(b.fen()!==fen||!m||!new Chess(fen).move(m))throw Error('Illegal fixed search');
   const r=e.SF67_LAST_SEARCH;trace.push([m.from,m.to,m.promotion,r.score,r.nodes,r.fullRootDepth]);roots++;
  }
  seed=(1664525*seed+1013904223)>>>0;
  b._applyRaw(legal[seed%legal.length],true);
 }
 if(roots<2)throw Error('Insufficient checks');
 const fresh=new Chess(),fen=fresh.fen();
 e.stonefishV67ResetSearch();
 const m=e.getStonefishV67Move(fresh);
 if(fresh.fen()!==fen||!m||!fresh.move(m))throw Error('Illegal natural search');
 const mate=new Chess('7k/5Q2/6K1/8/8/8/3P4/2B5 w - - 0 1');
 assert(mate.move(e.getStonefishV67Move(mate,{nodes:131072})));assert(mate.in_checkmate());
 return {roots,checksum,trace};
}




const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const prev=require('../../prior/models.json');
fs.mkdirSync('field',{recursive:true});
const models=[];
function change(code,a,b){assert.equal(code.split(a).length,2,a);return code.replace(a,b)}
function read(id,name){
 const m=prev[id-1],src=fs.readFileSync('prior/'+id+'.js','utf8');
 assert.equal(m.name,name);assert.equal(hash(src),m.hash);return src;
}
const original=read(1,'Window'),deep=read(2,'WindowDeep'),close=read(3,'WindowClose');
assert.equal(prev[2].id,3);
const anchor='const extraEffort=natural ?',raised=anchor+' (1.06)*';
assert.equal(change(original,anchor,raised),deep);
assert(close.includes('secondBestGap>=0 && secondBestGap<=18 && completedRootRun<3'));
const both=change(close,anchor,raised);
assert.equal(change(both,raised,anchor),close);
const cases=[
 ['WindowCloseDeep','Window Close with the 6% natural budget increase from Window Deep',both],
 ['WindowClose','Exact archived control',close]
];
let reference;
for(const [name,description,code] of cases){
 const id=models.length+1,checks=check(code);
 if(!reference)reference=checks;
 assert.deepEqual(checks,reference,name);
 assert.equal(checks.checksum,prev[0].checksum);
 const digest=hash(code);
 models.push({id,name,description,hash:digest,roots:checks.roots,checksum:checks.checksum});
 fs.writeFileSync('field/'+id+'.js',code);
 console.log('Verified',id,name,digest);
}
assert.equal(new Set(models.map(m=>m.hash)).size,2);
fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,['# Window Close Deep','',...models.map(m=>m.id+'. **'+m.name+'** — '+m.description)].join('\n'));
