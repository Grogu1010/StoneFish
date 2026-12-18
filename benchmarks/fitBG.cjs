'use strict';
const {inputs}=require('./geometryBG.cjs');
const fs=require('node:fs'),vm=require('node:vm');
require('./buildBE.cjs');
const ctx=vm.createContext({atob,Buffer,console,performance});
for(const f of ['StonefishChess','v6_7'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
const Chess=vm.runInContext('Chess',ctx),e=ctx.createStonefishV67Engine();
function dataset(dir){
 const rows=[];
 for(const f of fs.readdirSync(dir).filter(x=>x.endsWith('.json')).sort()){
  const g=JSON.parse(fs.readFileSync(dir+'/'+f));
  for(const m of g.moves){
   if(m.model!=='v66'||m.legalMoves<=1||m.search?.rootInCheck||!Number.isFinite(m.loss)||Math.abs(m.loss)>60||
     !Number.isFinite(m.playerWhiteScore)||Math.abs(m.playerWhiteScore)>400)continue;
   const b=new Chess(m.fen),v=b.side*e.stonefishV67EvaluateRaw(b);
   if(Math.abs(v)>550)continue;
   const {x,phase}=inputs(b);
   rows.push({x:[...x.map(a=>a*(24-phase)/24),...x.map(a=>a*phase/24),b.side],y:m.playerWhiteScore-v});
  }
 }
 return rows;
}
const train=['ay','az','ba','bb'].flatMap(dataset),test=dataset('be');
const w=new Array(17).fill(0);
const dot=(x,n=17)=>x.slice(0,n).reduce((a,v,i)=>a+v*w[i],0);
for(let k=0;k<55;k++){
 for(let j=0;j<17;j++){
  let a=0,b=350;
  for(const {x,y} of train){
   const err=y-dot(x),weight=Math.min(1,80/Math.max(1,Math.abs(err)));
   a+=weight*x[j]*(err+w[j]*x[j]); b+=weight*x[j]**2;
  }
  w[j]=a/b;
 }
}
console.log('Geometry',JSON.stringify({train:train.length,test:test.length,w:w.map(v=>+v.toFixed(3)),mae:[0,.5,1].map(s=>test.reduce((sum,r)=>sum+Math.abs(r.y-s*dot(r.x,16)),0)/test.length)}));
