'use strict';
// Fit six actual native evaluation components on prior training groups.
// A fresh offline generation run supplies a separate validation corpus.
// No runtime reference engine, no position/move memorization.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path'),{createHash}=require('node:crypto');
const [trainDir,valDir,model,out]=process.argv.slice(2);assert.ok(trainDir&&valDir&&model&&out);fs.mkdirSync(out,{recursive:true});
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+fs.readFileSync(model,'utf8')+'\n;globalThis.Chess=Chess;',c);
const clip=(v,a,b)=>Math.max(a,Math.min(b,v)),phaseWeight=[0,0,1,1,2,4,0],cache=new Map();
const split=g=>createHash('sha256').update('stonefish-teacher-pairs-v1|'+g).digest()[0]%5===0?'validation':'train';
function data(dir){const files=fs.readdirSync(dir).filter(f=>/^teacher-\d+\.json$/.test(f)).sort();assert.equal(files.length,4);return files.flatMap(f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8')).rows);}
function features(fen,raw){
 if(cache.has(fen)){const a=cache.get(fen);assert.equal(a.raw,raw);return a;}
 const g=new c.Chess(fen),phase=Math.min(24,Array.from(g.boardState).slice(0,64).reduce((s,p)=>s+phaseWeight[Math.abs(p)],0));
 const score=-c.stonefishV65EvaluateRaw(g)||0;
 assert.equal(score,raw,'Instrumented evaluation must match original label at '+fen);
 const parts=Array.from(c.__evalComponents);assert.equal(parts.length,6);assert.ok(parts.every(Number.isFinite));
 const x=parts.map((v,i)=>v*(-g.side)*([2,4].includes(i)?24-phase:phase)/24);
 const a={raw,x,phase};cache.set(fen,a);return a;
}
const used=new Set(),groups=new Set(),train=[],validation=[];
function add(rows,training){
 const seen=new Map(),out=training?train:validation;
 for(const r of rows){
  if(training&&split(r.group)!=='train')continue;
  if(!training&&groups.has(r.group))continue;
  const key=r.fen.split(' ').slice(0,4).join(' '),owner=seen.get(key);
  if(owner!==undefined&&owner!==r.id)continue;
  if(!training&&used.has(key))continue;
  const hi=features(r.highFen,r.highRaw),lo=features(r.lowFen,r.lowRaw);
  if(hi.phase<8||hi.phase!==lo.phase)continue;
  const x=hi.x.map((v,i)=>v-lo.x[i]);if(!x.some(v=>Math.abs(v)>.1))continue;
  seen.set(key,r.id);
  if(training){used.add(key);groups.add(r.group);}
  out.push({...r,x,raw:r.highRaw-r.lowRaw});
 }
}
add(data(trainDir),true);add(data(valDir),false);
assert.ok(train.length>=400&&validation.length>=100,JSON.stringify({train:train.length,validation:validation.length}));
assert.ok(new Set(train.map(r=>r.group)).size>=35&&new Set(validation.map(r=>r.group)).size>=10);
const dot=(r,w)=>r.x.reduce((s,v,i)=>s+v*w[i],0);
let w=Array(6).fill(0);
for(let iter=0;iter<400;iter++){
 const grad=Array(6).fill(0);
 for(const r of train){
  const z=clip((r.raw+dot(r,w))/55,-30,30),factor=-clip(r.gap/65,.5,2)/(55*(1+Math.exp(z)));
  for(let i=0;i<6;i++)grad[i]+=factor*r.x[i];
 }
 w=w.map((v,i)=>clip(v-.65*(grad[i]/train.length+.035*v),-.5,.5));
}
const weights=w.map(v=>Math.round(100+100*v*.8));
function metrics(rows,weights){const adjusted=rows.map(r=>r.raw+dot(r,weights));return {n:rows.length,agreement:adjusted.reduce((s,v)=>s+(v>0?1:v===0?.5:0),0)/rows.length,logLoss:adjusted.reduce((s,v)=>s+Math.log1p(Math.exp(clip(-v/55,-30,30))),0)/rows.length};}
const report={type:'fit',weights,train:train.length,validation:validation.length,trainGroups:groups.size,validationGroups:new Set(validation.map(r=>r.group)).size,trainBefore:metrics(train,Array(6).fill(0)),trainAfter:metrics(train,weights.map(v=>(v-100)/100)),validationBefore:metrics(validation,Array(6).fill(0)),validationPredicted:metrics(validation,weights.map(v=>(v-100)/100)),note:'Predicted component changes before integer rounding/scaling. Final gate uses actual compiled evaluator.'};
fs.writeFileSync(path.join(out,'fit.json'),JSON.stringify(report,null,2));fs.writeFileSync(path.join(out,'rows.json'),JSON.stringify({train,validation}));console.log(JSON.stringify(report));
