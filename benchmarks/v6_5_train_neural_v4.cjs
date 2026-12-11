'use strict';
// Offline architecture pilot: shared sparse two-perspective accumulator.
// Inference uses only feature sums, clipped ReLU and a linear phase blend.
// No validation-dependent training choices, search integration or runtime teacher.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const input=process.argv[2],out=process.argv[3],prior=process.argv[4],prior2=process.argv[5],prior3=process.argv[6];assert.ok(input&&out&&prior&&prior2&&prior3);fs.mkdirSync(out,{recursive:true});
const H=16,F=768,W=F*H,B=W,O=B+H,E=O+H,T=E+H,N=T+1,S=256;
const material=[1,3.2,3.3,5,9,0],phaseWeight=[0,1,1,2,4,0],clip=(v,a,b)=>Math.max(a,Math.min(b,v));
let state=0x734ee1d1;
function rng(){state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296;}
function features(fen){
 const [board,turn]=fen.split(' '),white=[],black=[];let sq=56,phase=0,mat=0,side=turn==='w'?1:-1;
 for(const c of board){
  if(c==='/'){sq-=16;continue;}
  if(/[1-8]/.test(c)){sq+=Number(c);continue;}
  const p='pnbrqk'.indexOf(c.toLowerCase()),w=c===c.toUpperCase();
  assert.ok(p>=0&&sq>=0&&sq<64);
  white.push(((w?0:6)+p)*64+sq);
  black.push(((w?6:0)+p)*64+(sq^56));
  mat+=(w?1:-1)*material[p];phase+=phaseWeight[p];sq++;
 }
 assert.equal(sq,8);return {own:side===1?white:black,opp:side===1?black:white,phase:Math.min(24,phase)/24,mat:side*mat};
}
function load(dir,n=8){
 const files=fs.readdirSync(dir).filter(f=>/^teacher-\d+\.json$/.test(f)).sort();assert.equal(files.length,n);
 const data=files.map(f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8')));assert.equal(new Set(data.map(d=>d.shard)).size,n);return data;
}
const data=load(input,4),old=load(prior),old2=load(prior2),old3=load(prior3,4),oldRows=old.flatMap(d=>d.rows),oldRows2=old2.flatMap(d=>d.rows),oldRows3=old3.flatMap(d=>d.rows);
const v1Groups=new Set(oldRows.map(r=>r.group)),oldGroups=new Set([...oldRows,...oldRows2,...oldRows3].map(r=>r.group));
const key=r=>r.fen.split(' ').slice(0,4).join(' ');
const oldKeys=new Set([...oldRows,...oldRows2,...oldRows3].map(key)),rows=[],seen=new Set();
const held=(prefix,r)=>createHash('sha256').update(prefix+'|'+r.group).digest()[0]%5===0;
function add(r,split){
 const k=key(r);if(seen.has(k))return;seen.add(k);
 assert.ok(Number.isFinite(r.target)&&Number.isFinite(r.raw));
 rows.push({...r,...features(r.fen),split});
}
// Reuse only training groups, reserve every new trajectory for independent validation.
for(const r of oldRows)if(!held('stonefish-neural-pilot-v1',r))add(r,'train');
for(const r of oldRows2)if(!v1Groups.has(r.group)&&!held('stonefish-neural-v2',r))add(r,'train');
for(const d of data)for(const r of d.rows)if(!oldGroups.has(r.group)&&!oldKeys.has(key(r)))add(r,'validation');
const train=rows.filter(r=>r.split==='train'),val=rows.filter(r=>r.split==='validation');
const groups=a=>new Set(a.map(r=>r.group));const tg=groups(train),vg=groups(val);
assert.ok(train.length>=10000&&val.length>=1000&&tg.size>=150&&vg.size>=30,JSON.stringify({train:train.length,val:val.length,tg:tg.size,vg:vg.size}));
assert.ok(![...vg].some(g=>tg.has(g)));
const p=new Float64Array(N),grad=new Float64Array(N),m=new Float64Array(N),v=new Float64Array(N);
for(let i=0;i<W;i++)p[i]=(rng()-.5)*.06;
for(let h=0;h<H;h++){p[B+h]=.35;p[O+h]=(rng()-.5)*.2;p[E+h]=(rng()-.5)*.2;}
const u=new Float64Array(H),b=new Float64Array(H);
function sums(r,weights){
 for(let h=0;h<H;h++){u[h]=weights[B+h];b[h]=weights[B+h];}
 for(const f of r.own)for(let h=0;h<H;h++)u[h]+=weights[f*H+h];
 for(const f of r.opp)for(let h=0;h<H;h++)b[h]+=weights[f*H+h];
}
function correction(r,weights){
 sums(r,weights);let y=weights[T];
 for(let h=0;h<H;h++)y+=(clip(u[h],0,2)-clip(b[h],0,2))*(r.phase*weights[O+h]+(1-r.phase)*weights[E+h]);
 return y;
}
const CAP=1.5;
function predict(r,weights){return r.raw/100+CAP*Math.tanh(correction(r,weights)/CAP);}
function accumulate(r){
 const z=Math.tanh(correction(r,p)/CAP),y=r.raw/100+CAP*z,target=r.target/100;
 // Huber score loss plus a small smooth win-probability direction term.
 const prob=x=>1/(1+Math.exp(-clip(x/1.5,-20,20)));
 const error=(clip(y-target,-1.5,1.5) + 2.4*(prob(y)-prob(target))/1.5)*(1-z*z);grad[T]+=error;
 for(let h=0;h<H;h++){
  const diff=clip(u[h],0,2)-clip(b[h],0,2);
  grad[O+h]+=error*diff*r.phase;grad[E+h]+=error*diff*(1-r.phase);
  const d=error*(r.phase*p[O+h]+(1-r.phase)*p[E+h]);
  const du=u[h]>0&&u[h]<2?d:0,db=b[h]>0&&b[h]<2?-d:0;
  grad[B+h]+=du+db;
  if(du)for(const f of r.own)grad[f*H+h]+=du;
  if(db)for(const f of r.opp)grad[f*H+h]+=db;
 }
}
let step=0;const order=Array.from({length:train.length},(_,i)=>i),batch=128,epochs=20;
for(let epoch=0;epoch<epochs;epoch++){
 for(let i=order.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
 for(let off=0;off<order.length;off+=batch){
  const n=Math.min(batch,order.length-off);grad.fill(0);for(let i=0;i<n;i++)accumulate(train[order[off+i]]);
  step++;const a=.003*(1-.65*epoch/epochs)*Math.sqrt(1-Math.pow(.999,step))/(1-Math.pow(.9,step));
  for(let k=0;k<N;k++){const g=grad[k]/n+.00035*p[k];m[k]=.9*m[k]+.1*g;v[k]=.999*v[k]+.001*g*g;p[k]=clip(p[k]-a*m[k]/(Math.sqrt(v[k])+1e-8),-4,4);}
 }
 if(epoch%6===5)console.log(JSON.stringify({type:'training',epoch:epoch+1,trainMaeCp:train.reduce((s,r)=>s+Math.abs(predict(r,p)*100-r.target),0)/train.length}));
}
const q=Array.from(p,x=>Math.round(x*S));const quant=Float64Array.from(q,x=>x/S);
function metrics(a,fn){let abs=0,sq=0,sg=0;for(const r of a){const y=fn(r),err=y-r.target;assert.ok(Number.isFinite(y));abs+=Math.abs(err);sq+=err*err;sg+=Number(Math.sign(y)===Math.sign(r.target));}return {n:a.length,mae:abs/a.length,rmse:Math.sqrt(sq/a.length),signAgreement:sg/a.length};}
const raw=r=>r.raw,neural=r=>100*predict(r,quant),unquant=r=>100*predict(r,p),mat=r=>100*r.mat;
const before=metrics(val,raw),after=metrics(val,neural),float=metrics(val,unquant);
const quantError=val.reduce((s,r)=>s+Math.abs(neural(r)-unquant(r)),0)/val.length;
const byGroup=[...vg].map(g=>{const a=val.filter(r=>r.group===g);return {group:g,before:metrics(a,raw),after:metrics(a,neural)};});
const improved=byGroup.filter(g=>g.after.mae<g.before.mae).length;
// Verify feature accumulator add/remove equivalence on every validation row.
// Integer sums are exact; runtime must handle all special moves independently.
let parity=0;
for(const r of val){
 const a=new Int32Array(H),b=new Int32Array(H);for(let h=0;h<H;h++){a[h]=q[B+h];b[h]=q[B+h];}
 for(const f of r.own)for(let h=0;h<H;h++)a[h]+=q[f*H+h];
 for(const f of r.opp)for(let h=0;h<H;h++)b[h]+=q[f*H+h];
 for(const f of r.own)for(let h=0;h<H;h++)a[h]-=q[f*H+h];
 for(const f of r.opp)for(let h=0;h<H;h++)b[h]-=q[f*H+h];
 for(let h=0;h<H;h++){assert.equal(a[h],q[B+h]);assert.equal(b[h],q[B+h]);}parity++;
}
const materialBaseline=metrics(val,mat);
const gate=after.mae<=before.mae*.95&&after.mae<materialBaseline.mae&&after.rmse<=before.rmse&&after.signAgreement>=before.signAgreement-.01&&improved>=Math.ceil(vg.size*.6)&&quantError<5;
const report={type:'summary',generatedGames:data.reduce((s,d)=>s+d.games.length,0),priorGames:[...old,...old2].reduce((s,d)=>s+d.games.length,0),positions:rows.length,train:train.length,validation:val.length,trainGroups:tg.size,validationGroups:vg.size,material:metrics(val,mat),raw:before,neural:after,float,quantError,improvedGroups:improved,accumulatorRoundTrips:parity,gate,note:'Bounded neural residual on frozen CloseProof classical score, fresh independent finite teacher labels. Not a speed, match strength or forced mate result; no runtime integration.'};
fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(report,null,2));
fs.writeFileSync(path.join(out,'network.json'),JSON.stringify({format:'stonefish-neural-residual-pilot-v4',correctionCapCp:150,features:F,hidden:H,scale:S,material,phaseWeight,offsets:{W:0,B,O,E,T},weights:q,gate}));
console.log(JSON.stringify(report));
