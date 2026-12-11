'use strict';
// Fit bounded rank/file PST residuals to independent quiet-move pairs.
// Group split is fixed by the opening prefix, not label quality. Remove
// duplicate parent positions across every shard before splitting.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const {createHash}=require('node:crypto');
const input=process.argv[2],model=process.argv[3],out=process.argv[4];assert.ok(input&&model&&out);fs.mkdirSync(out,{recursive:true});
const files=fs.readdirSync(input).filter(f=>/^teacher-\d+\.json$/.test(f)).sort();
assert.equal(files.length,4);
const data=files.map(f=>JSON.parse(fs.readFileSync(path.join(input,f),'utf8')));
assert.equal(new Set(data.map(d=>d.shard)).size,4);
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const original=fs.readFileSync(model,'utf8');
function instance(src){const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+src+'\n;globalThis.Chess=Chess;',c);return c;}
const base=instance(original),N=144,phaseWeights=[0,0,1,1,2,4,0],clip=(v,a,b)=>Math.max(a,Math.min(b,v));
function split(group){return createHash('sha256').update('stonefish-teacher-pairs-v1|'+group).digest()[0]%5===0?'validation':'train';}
function features(g){
 const x=new Float64Array(N);
 let phase=0;for(const p of g.boardState)phase+=phaseWeights[Math.abs(p)];phase=Math.min(24,phase);
 for(let sq=0;sq<64;sq++){
  const p=g.boardState[sq];if(!p)continue;
  const a=p>0?sq:sq^56,f=a&7,r=a>>3,file=Math.min(f,7-f),sign=(p>0?1:-1)*(-g.side);
  for(let ph=0;ph<2;ph++){
   const z=(ph===0?phase:24-phase)/24*sign,k=ph*72+(Math.abs(p)-1)*12;
   x[k+file]+=z;x[k+4+r]+=z;
  }
 }
 return {x,phase};
}
const rows=[],seen=new Map();
for(const d of data)for(const r of d.rows){
 const key=r.fen.split(' ').slice(0,4).join(' '),owner=seen.get(key);
 if(owner!==undefined&&owner!==r.id)continue;
 seen.set(key,r.id);
 const a=features(new base.Chess(r.highFen)),b=features(new base.Chess(r.lowFen));
 if(a.phase<3||a.phase!==b.phase)continue;
 const x=[];for(let k=0;k<N;k++){const v=a.x[k]-b.x[k];if(Math.abs(v)>1e-8)x.push([k,v]);}
 if(!x.length)continue;
 rows.push({...r,split:split(r.group),x,raw:r.highRaw-r.lowRaw,phase:a.phase});
}
const train=rows.filter(r=>r.split==='train'),validation=rows.filter(r=>r.split==='validation');
const groups=a=>new Set(a.map(r=>r.group));
assert.ok(train.length>=400&&validation.length>=100,JSON.stringify({train:train.length,validation:validation.length}));
assert.ok(groups(train).size>=35&&groups(validation).size>=10);
assert.ok(!validation.some(r=>groups(train).has(r.group)));
const dot=(r,w)=>r.x.reduce((a,[k,v])=>a+v*w[k],0);
function fit(rows){
 const w=new Float64Array(N);
 // One pre-registered fit. No validation feedback or threshold tuning.
 for(let iter=0;iter<700;iter++){
  const grad=new Float64Array(N);
  for(const r of rows){
   const z=clip((r.raw+dot(r,w))/55,-30,30);
   const factor=-clip(r.gap/65,.5,2)/(55*(1+Math.exp(z)));
   for(const [k,v] of r.x)grad[k]+=factor*v;
  }
  for(let k=0;k<N;k++)w[k]=clip(w[k]-1600*(grad[k]/rows.length+.000035*w[k]),-24,24);
 }
 return Array.from(w,v=>Math.round(v*.8));
}
function patch(src,w){
 const key='      // Packed signed middlegame/endgame PST entries for native quiet moves.';
 assert.equal(src.split(key).length,2);
 const addition=`      // Offline learned bounded rank/file residual, initialization only.
      const teacherWeights=${JSON.stringify(w)};
      for(let p=1;p<=6;p++)for(let sq=0;sq<64;sq++){
        const f=sq&7,r=sq>>3,fi=Math.min(f,7-f),k=(p-1)*12;
        memI32[mgBase+p*64+sq]+=Math.max(-24,Math.min(24,teacherWeights[k+fi]+teacherWeights[k+4+r]));
        memI32[egBase+p*64+sq]+=Math.max(-24,Math.min(24,teacherWeights[k+72+fi]+teacherWeights[k+76+r]));
      }

`;
 return src.replace(key,addition+key);
}
function metrics(rows,key){
 return {n:rows.length,agreement:rows.reduce((s,r)=>s+(r[key]>0?1:r[key]===0?.5:0),0)/rows.length,
  logLoss:rows.reduce((s,r)=>s+Math.log1p(Math.exp(clip(-r[key]/55,-30,30))),0)/rows.length,
  meanMargin:rows.reduce((s,r)=>s+r[key],0)/rows.length};
}
const w=fit(train),candidate=patch(original,w),c=instance(candidate);
for(const r of rows){
 const a=-c.stonefishV65EvaluateRaw(new c.Chess(r.highFen)),b=-c.stonefishV65EvaluateRaw(new c.Chess(r.lowFen));
 assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<25000&&Math.abs(b)<25000);r.adjusted=a-b;
}
const before=metrics(validation,'raw'),after=metrics(validation,'adjusted');
const groupMetrics=[...groups(validation)].map(group=>{const q=validation.filter(r=>r.group===group);return {group,before:metrics(q,'raw'),after:metrics(q,'adjusted')};});
const gate=after.agreement>=before.agreement+.025&&after.logLoss<before.logLoss*.99&&groupMetrics.filter(g=>g.after.logLoss<g.before.logLoss).length>=Math.ceil(groupMetrics.length*.6);
const report={type:'summary',generatedGames:data.reduce((s,d)=>s+d.games.length,0),usablePairs:rows.length,trainGroups:groups(train).size,validationGroups:groups(validation).size,trainBefore:metrics(train,'raw'),trainAfter:metrics(train,'adjusted'),validationBefore:before,validationAfter:after,groupMetrics,w,gate,note:'Offline finite MultiPV teacher preference proxy; not a measured strength or speed improvement. No final holdout or runtime teacher.'};
fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(report,null,2));fs.writeFileSync(path.join(out,'labels.json'),JSON.stringify(rows));fs.writeFileSync(path.join(out,'candidate.js'),candidate);
console.log(JSON.stringify(report));
