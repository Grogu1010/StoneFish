'use strict';
const fs=require('node:fs'),vm=require('node:vm');
require('./buildBB.cjs');
const src=fs.readFileSync('focus.js','utf8');
const anchor=/const correction = (\[[^\]]+\]);/;
const baseline=JSON.parse(src.match(anchor)[1]);
function engine(source){
 const ctx=vm.createContext({atob,Buffer,console,performance});
 vm.runInContext(fs.readFileSync('StonefishChess.js','utf8'),ctx);
 vm.runInContext(source,ctx);
 const Chess=vm.runInContext('Chess',ctx);
 const e=ctx.createStonefishV67Engine();
 return {Chess,e};
}
const {Chess,e}=engine(src);
function examples(folder){
 const rows=[];
 for(const f of fs.readdirSync(folder).filter(f=>f.endsWith('.json')).sort()){
  const g=JSON.parse(fs.readFileSync(folder+'/'+f));
  for(const m of g.moves){
   if(m.model!=='v66'||m.legalMoves<=1||m.search?.rootInCheck||
      !Number.isFinite(m.playerWhiteScore)||Math.abs(m.playerWhiteScore)>400||
      !Number.isFinite(m.loss)||Math.abs(m.loss)>75)continue;
   const b=new Chess(m.fen),side=b.side;
   const value=side*e.stonefishV67EvaluateRaw(b);
   if(Math.abs(value)>600)continue;
   const pieces=b.boardState;
   let phase=0;
   const x=new Map();
   for(let i=0;i<64;i++){
    const p=pieces[i];if(!p)continue;
    const t=Math.abs(p);
    phase+=[0,0,1,1,2,4,0][t];
    const sq=p>0?i:i^56;
    const j=(t-1)*32+(sq>>3)*4+Math.min(sq&7,7-(sq&7));
    x.set(j,(x.get(j)||0)+Math.sign(p));
   }
   rows.push({fen:m.fen,y:m.playerWhiteScore,value,phase:Math.min(1,phase/24),x,side});
  }
 }
 return rows;
}
const train=[...examples('ay'),...examples('az')],test=examples('ba');
if(train.length<1000||test.length<500)throw Error('Missing replay data');
// Ridge coordinate descent on clipped residuals. A side-to-move
// intercept absorbs tempo and is discarded at export.
const columns=Array.from({length:385},()=>[]);
const errors=train.map(({x,value,y,phase,side},i)=>{
 for(const [j,v] of x)if(v){
   if(phase)columns[j].push([i,v*phase]);
   if(phase<1)columns[j+192].push([i,v*(1-phase)]);
 }
 columns[384].push([i,side]);
 return Math.max(-125,Math.min(125,y-value));
});
const w=new Float64Array(385);
for(let pass=0;pass<30;pass++)for(let j=384;j>=0;j--){
 const reg=j===384?1:300;
 let num=-reg*w[j],den=reg;
 for(const [i,v] of columns[j]){num+=v*errors[i];den+=v*v}
 const step=num/den;
 w[j]+=step;
 for(const [i,v] of columns[j])errors[i]-=step*v;
}
function measure(source){
 const {Chess,e}=engine(source);
 let sum=0,early=0,n=0,closer=0,worse=0;
 for(const {fen,value,y,phase} of test){
  const b=new Chess(fen);
  const loss=Math.abs(y-b.side*e.stonefishV67EvaluateRaw(b));
  if(loss<Math.abs(y-value))closer++;
  if(loss>Math.abs(y-value))worse++;
  sum+=loss;
  if(phase>=0.5){early+=loss;n++}
 }
 return {mae:sum/test.length,middle:early/n,closer,worse};
}
console.log('Baseline',train.length,test.length,JSON.stringify(measure(src)));
for(const scale of [0.5,1]){
 const updated=baseline.map((v,i)=>v+Math.max(-12,Math.min(12,Math.round(scale*w[i]))));
 const code=src.replace(anchor,'const correction = '+JSON.stringify(updated)+';').replaceAll('ultra-v67-bb-focus','ultra-v67-bc-'+scale);
 console.log('Fitted',scale,JSON.stringify(measure(code)));
 fs.writeFileSync('tables-'+scale+'.json',JSON.stringify(updated));
}
