'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const {weights}=require('./buildBG.cjs'),{inputs}=require('./geometryBG.cjs');
function engine(name){
 const ctx=vm.createContext({atob,Buffer,console,performance});
 for(const f of ['StonefishChess',name])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 return {Chess:vm.runInContext('Chess',ctx),e:ctx.createStonefishV67Engine()};
}
const old=engine('sentinel'),next=engine('v6_7');
let n=0,bad=0,loss=[0,0],samples=0;
for(const file of fs.readdirSync('games').filter(f=>f.endsWith('.json')).sort()){
 const g=JSON.parse(fs.readFileSync('games/'+file));
 for(const m of g.moves){
  const b=new old.Chess(m.fen),{x,phase}=inputs(b);
  const expected=x.reduce((s,a,i)=>s+a*Math.round((24-phase)*weights[i]+phase*weights[i+8]),0)/24*b.side;
  const a=old.e.stonefishV67EvaluateRaw(b),z=next.e.stonefishV67EvaluateRaw(new next.Chess(m.fen));
  if(Math.abs(a)<800 && phase>0){
   n++;
   if(Math.abs(z-a-expected)>1.1){
    if(++bad<=4)console.log('Mismatch',m.fen,a,z,expected);
   }
  }
  if(m.model==='v66'&&m.legalMoves>1&&!m.search?.rootInCheck&&Number.isFinite(m.loss)&&Math.abs(m.loss)<=60&&
     Number.isFinite(m.playerWhiteScore)&&Math.abs(m.playerWhiteScore)<=400&&Math.abs(a)<=550){
    loss[0]+=Math.abs(m.playerWhiteScore-b.side*a);loss[1]+=Math.abs(m.playerWhiteScore-b.side*z);samples++;
  }
 }
}
console.log('Verified',JSON.stringify({n,bad,samples,mae:loss.map(x=>x/samples)}));
if(bad||n<5000||loss[1]>=loss[0])throw Error('Evaluation parity or quality regression');
