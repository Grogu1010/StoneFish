'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const [data,out]=process.argv.slice(2),{train,validation,audit}=JSON.parse(fs.readFileSync(data,'utf8'));
const F=14,S=256;
assert.ok(train.every(r=>r.x.length===F)&&validation.every(r=>r.x.length===F));
const tg=new Set(train.map(r=>r.group)),tk=new Set(train.map(r=>r.key));assert.ok(validation.every(r=>!tg.has(r.group)&&!tk.has(r.key)));
const pos=rows=>rows.filter(r=>r.label===1).length;
const clip=(x,a,b)=>Math.max(a,Math.min(b,x)),sigmoid=z=>1/(1+Math.exp(-clip(z,-30,30)));
function metric(rows,predict){
 if(!rows.length)return {rows:0,positives:0,brier:null,logLoss:null,ap:null};
 const pairs=rows.map(r=>({p:clip(predict(r),1e-8,1-1e-8),y:r.label})).sort((a,b)=>b.p-a.p);
 let brier=0,loss=0,tp=0,ap=0,P=pos(rows);
 for(const {p,y} of pairs){brier+=(p-y)**2;loss-=y*Math.log(p)+(1-y)*Math.log1p(-p);}
 for(let i=0;i<pairs.length;){let j=i,newTP=0;while(j<pairs.length&&Math.abs(pairs[j].p-pairs[i].p)<1e-12){newTP+=pairs[j].y;j++;}tp+=newTP;if(P)ap+=newTP/P*tp/j;i=j;}
 return {rows:rows.length,positives:P,brier:brier/rows.length,logLoss:loss/rows.length,ap:P?ap:null};
}
function fit(indices,H){
 const D=indices.length,B=H*D,O=B+H,L=O+H,T=L+D,N=T+1;
 const w=new Float64Array(N),g=new Float64Array(N),m=new Float64Array(N),v=new Float64Array(N),hidden=new Float64Array(H);
 let seed=0x91f52a3d;const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};
 for(let i=0;i<B;i++)w[i]=(random()-.5)*.2;for(let h=0;h<H;h++)w[O+h]=(random()-.5)*.1;
 const prior=clip(pos(train)/train.length,.001,.999);w[T]=Math.log(prior/(1-prior));
 function predict(r,p,save){let z=p[T];for(let j=0;j<D;j++)z+=p[L+j]*r.x[indices[j]];for(let h=0;h<H;h++){let a=p[B+h];for(let j=0;j<D;j++)a+=p[h*D+j]*r.x[indices[j]];const u=Math.tanh(a);if(save)save[h]=u;z+=p[O+h]*u;}return sigmoid(z);}
 const ids=Array.from({length:train.length},(_,i)=>i);let step=0;
 for(let epoch=0;epoch<40;epoch++){
  for(let i=ids.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];}
  for(let off=0;off<ids.length;off+=128){
   const n=Math.min(128,ids.length-off);g.fill(0);
   for(let i=0;i<n;i++){const r=train[ids[off+i]],err=predict(r,w,hidden)-r.label;g[T]+=err;
    for(let j=0;j<D;j++)g[L+j]+=err*r.x[indices[j]];
    for(let h=0;h<H;h++){g[O+h]+=err*hidden[h];const e=err*w[O+h]*(1-hidden[h]**2);g[B+h]+=e;for(let j=0;j<D;j++)g[h*D+j]+=e*r.x[indices[j]];}
   }
   step++;const lr=.004*(1-.65*epoch/40)*Math.sqrt(1-.999**step)/(1-.9**step);
   for(let j=0;j<N;j++){const e=g[j]/n+(j===T?0:.003*w[j]);m[j]=.9*m[j]+.1*e;v[j]=.999*v[j]+.001*e*e;w[j]=clip(w[j]-lr*m[j]/(Math.sqrt(v[j])+1e-8),-8,8);}
  }
 }
 const weights=Array.from(w,x=>Math.round(x*S)),q=Float64Array.from(weights,x=>x/S);
 return {indices,H,weights,predict:r=>predict(r,q),quantError:Math.max(0,...validation.map(r=>Math.abs(predict(r,w)-predict(r,q))))};
}
const indices=Array.from({length:F},(_,i)=>i),models={shortOnly:fit([0],0),linear:fit(indices,0),neural:fit(indices,8)};
const metrics={},long=validation.filter(r=>r.short<48);
for(const [name,m] of Object.entries(models)){
 metrics[name]={all:metric(validation,m.predict),long:metric(long,m.predict),ahead:metric(validation.filter(r=>r.raw>=80),m.predict),behind:metric(validation.filter(r=>r.raw<=-80),m.predict),quantError:m.quantError};
}
const a=metrics.shortOnly.all,b=metrics.linear.all,n=metrics.neural.all;
const sufficient=pos(train)>=30&&pos(validation)>=10&&new Set(validation.filter(r=>r.label).map(r=>r.group)).size>=3&&pos(long)>=5;
const gate=sufficient&&n.brier<=Math.min(a.brier*.95,b.brier)&&n.ap>=Math.max(a.ap+.02,b.ap+.01)&&metrics.neural.long.brier<=metrics.shortOnly.long.brier&&metrics.neural.long.ap>=metrics.shortOnly.long.ap&&models.neural.quantError<=.02;
const summary={type:'summary',trainRows:train.length,trainPositives:pos(train),validationRows:validation.length,validationPositives:pos(validation),validationGroups:new Set(validation.map(r=>r.group)).size,longRows:long.length,longPositives:pos(long),sufficient,metrics,gate,note:'Predicts observed next-12-ply third occurrences before irreversible progress; not a proof, counterfactual risk or strength result.'};
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(summary,null,2));
fs.writeFileSync(path.join(out,'network.json'),JSON.stringify({format:'stonefish-cycle-risk-v1',hidden:8,features:F,scale:S,weights:models.neural.weights,gate}));
console.log(JSON.stringify(summary));
