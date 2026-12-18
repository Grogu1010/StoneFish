'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync('StonefishChess.js','utf8'),ctx);
const Chess=vm.runInContext('Chess',ctx);
// The external self-play summary supplies a smoothed move frequency.
// We fit its weight jointly with piece and geometry features so common
// moves do not receive credit just because they are often legal.
const counts=require('./frequencyBF.json');
function vector(p,a,b,phase){
 if((a&7)>3){a^=7;b^=7}
 const df=(b&7)-(a&7),dr=(b>>3)-(a>>3),k=p*64;
 return [k+a,512+k+b,1024+p*225+15*(dr+7)+df+7,
   2800+phase*512+k+b,3900+phase*512+k+a,5100+Math.round(3*Math.log1p(counts[a*64+b]))];
}
function read(dir){
 const rows=[];
 for(const file of fs.readdirSync(dir).filter(x=>x.endsWith('.json')).sort()){
  const g=JSON.parse(fs.readFileSync(dir+'/'+file));
  for(const m of g.moves){
   if(m.model!=='v66'||m.legalMoves<2||!Number.isFinite(m.loss)||m.loss>=50||Math.abs(m.search.score)>500)continue;
   const b=new Chess(m.fen),flip=b.side===1?0:56;
   const phase=+(b.boardState.filter(x=>x!==0).length>14);
   const moves=b.fastMoves().filter(x=>!x.captured&&!x.promotion);
   const target=moves.findIndex(x=>{
     const u=b._publicMove(x,false);return u.from+u.to===m.move;
   });
   if(target<0||moves.length<2)continue;
   rows.push({target,x:moves.map(x=>vector(Math.abs(b.boardState[x.from]),x.from^flip,x.to^flip,phase))});
  }
 }
 return rows;
}
const train=['ay','az','ba','bb'].flatMap(read),test=read('be');
const w=new Float64Array(5200),acc=w.slice();
function pass(rows,step){
 let loss=0,top=0,rank=0;
 const grad=w.map(v=>-3*v);
 for(const {target,x} of rows){
  const scores=x.map(f=>f.reduce((s,k)=>s+w[k],0));
  const ex=scores.map(v=>Math.exp(v)),sum=ex.reduce((a,b)=>a+b,0);
  loss+=Math.log(sum)-scores[target];
  const r=scores.filter(v=>v>scores[target]).length+0.5*(scores.filter(v=>v===scores[target]).length-1);
  rank+=r+1;top+=Number(r===0);
  if(step)for(let i=0;i<x.length;i++){
   const d=Number(i===target)-ex[i]/sum;
   for(const k of x[i])grad[k]+=d;
  }
 }
 if(step)for(let i=0;i<w.length;i++){acc[i]+=grad[i]**2;w[i]+=step*grad[i]/Math.sqrt(1+acc[i])}
 return {n:rows.length,nll:loss/rows.length,top,rank:rank/rows.length};
}
console.log('Uniform',JSON.stringify(pass(test,0)));
for(let i=0;i<50;i++)pass(train,.22);
console.log('Learned',train.length,JSON.stringify(pass(test,0)));
const model=Array.from(w,v=>Math.round(v*100));
console.log('Coefficients',JSON.stringify(model));
fs.writeFileSync('policyBF.json',JSON.stringify(model));
