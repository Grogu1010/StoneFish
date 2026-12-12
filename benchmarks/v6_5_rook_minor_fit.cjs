'use strict';
// Fit only simple, monotone material/geometry calibration factors.
// All architecture and validation gates are set before seeing labels.
const fs=require('node:fs'),assert=require('node:assert/strict');
function read(p){return fs.readFileSync(p,'utf8').trim().split('\n').map(JSON.parse).filter(r=>r.type==='row')}
const train=read(process.argv[2]),validation=read(process.argv[3]);
assert.equal(train.length,192);assert.equal(validation.length,192);
const trainKeys=new Set(train.map(r=>r.group));assert.equal(trainKeys.size,192);
assert.equal(new Set(validation.map(r=>r.group)).size,192);
const valid=validation.filter(r=>!trainKeys.has(r.group));
assert.ok(valid.length>=180,'too many train/validation geometry overlaps');
const cap=x=>Math.max(-600,Math.min(600,x));
const truth=r=>r.referenceKind==='mate'?600*Math.sign(r.reference):cap(r.reference);
const scale=(r,p)=>Math.trunc(r.raw*p/100);
const metrics=(rows,predict)=>{
 let abs=0,squared=0,draw=0,drawAbs=0,win=0,winPreserved=0,winLost=0;
 for(const r of rows){const y=truth(r),p=cap(predict(r)),e=Math.abs(y-p);
  abs+=e;squared+=e*e;
  if(Math.abs(y)<=50){draw++;drawAbs+=Math.abs(p)}
  if(y>=150&&r.raw>=150){win++;winPreserved+=Number(p>=100);winLost+=Number(p<80)}
 }
 return {n:rows.length,mae:abs/rows.length,rmse:Math.sqrt(squared/rows.length),draw,drawAbs:drawAbs/Math.max(1,draw),win,winPreserved,winLost};
};
const scales=[20,35,50,65,80,100];
const choose=rows=>scales.map(p=>({p,...metrics(rows,r=>scale(r,p))})).sort((a,b)=>a.mae-b.mae||b.p-a.p)[0].p;
const global=choose(train);
function bucket(r){
 if(r.minorAttacked||r.rookAttacked)return 'tactical';
 if(r.edge===0)return r.minor+':edge';
 if(r.minorDistance<=2)return r.minor+':compact';
 return r.minor+':separated';
}
const factors={};for(const b of new Set(train.map(bucket))){const rows=train.filter(r=>bucket(r)===b);factors[b]=b==='tactical'?100:rows.length>=16?choose(rows):global;}
const predict=r=>scale(r,factors[bucket(r)]??global);
const base=metrics(valid,r=>r.raw),flat=metrics(valid,r=>scale(r,global)),fit=metrics(valid,predict),search=metrics(valid,r=>r.search);
const gate=fit.mae<=base.mae*0.85&&fit.mae<=flat.mae*0.98&&fit.drawAbs<=base.drawAbs*0.65&&fit.win>=10&&fit.winLost<=Math.floor(fit.win*0.10);
console.log(JSON.stringify({type:'summary',train:train.length,validation:valid.length,overlap:validation.length-valid.length,global,factors,base,flat,fit,search,gate,note:'Finite reference scores; offline fit only.'}));
for(const minor of ['n','b'])for(const b of ['edge','compact','separated']){
 const rows=valid.filter(r=>bucket(r)===minor+':'+b);if(rows.length)console.log(JSON.stringify({type:'bucket',bucket:minor+':'+b,n:rows.length,baseline:metrics(rows,r=>r.raw),fitted:metrics(rows,predict)}));
}
