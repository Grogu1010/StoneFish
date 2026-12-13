'use strict';
const fs=require('node:fs'),vm=require('node:vm'),{spawn}=require('node:child_process');
const source=fs.readFileSync('models/dev/v6_7_c.js','utf8');
function engine(code){
  const c=vm.createContext({atob,Buffer,console,performance});
  vm.runInContext(fs.readFileSync('StonefishChess.js','utf8'),c);
  vm.runInContext(code,c);
  const Chess=vm.runInContext('Chess',c);
  return {Chess,eval:g=>c.stonefishV67EvaluateRaw(g)};
}
const base=engine(source);
// White-relative squares, mirrored files. Fit a correction to each existing
// table without adding any feature extraction to the engine search loop.
function features(g){
 const phase=[0,0,1,1,2,4,0];
 const mix=Math.min(24,g.boardState.reduce((n,p)=>n+phase[Math.abs(p)],0))/24;
 const x=new Float64Array(385);
 x[384]=1;
 g.boardState.forEach((p,sq)=>{
  if(!p)return;
  const i=(Math.abs(p)-1)*32+(p>0?sq>>3:7-(sq>>3))*4+Math.min(sq&7,7-(sq&7));
  const sign=Math.sign(p)*g.side;
  x[i]+=sign*mix;
  x[i+192]+=sign*(1-mix);
 });
 return [...x.entries()].filter(([,v])=>v);
}


const raw=Array.from({length:16},(_,i)=>JSON.parse(fs.readFileSync('labels-'+i+'.json'))).flat();
if(raw.length!==27229||new Set(raw.map(r=>r.id)).size!==178)throw Error('Incomplete run');
const keys=[...new Set(raw.map(r=>r.opening))].sort((a,b)=>hash(a)-hash(b));
function hash(s){return [...require('crypto').createHash('sha256').update(s).digest().subarray(0,4)].reduce((a,b)=>256*a+b,0)}
const games=require('./recordsH.json');
const byId=new Map(games.map(g=>[g.id,g.moves.split(' ')]));
const groups={},pool=[],seen=new Set();
for(let i=0;i<raw.length;i++){
 const r=raw[i],next=raw[i+1];
 r.fold=keys.indexOf(r.opening)%5;
 const phase=r.ply<=20?'early':r.ply<=60?'middle':'late';
 const pieces=r.fen.split(' ')[0];
 const group=r.check?'evasion':r.repeat>1?'repeat':!/[nbrq]/i.test(pieces)?'pawns':!/[q]/i.test(pieces)?'queenless':'queens';
 const drop=next?.id===r.id && r.legal>1 && r.best!==r.move && r.score>=-150 && r.score<=350 ? Math.min(400,Math.max(0,r.score+next.score)):0;
 for(const key of [phase,group,r.id.slice(0,2)+'-'+phase]){
  const s=groups[key]??={n:0,ms:0,slow:0,drops:0,major:0};
  s.n++;s.ms+=r.ms;s.slow+=Number(r.ms>=2400);s.drops+=Number(drop>=50);s.major+=Number(drop>=100);
 }
 const key=r.fen.split(' ').slice(0,4).join(' ')+(r.repeat>1?' repeated':'');
 if(seen.has(key))continue;
 seen.add(key);
 pool.push({...r,phase,group,drop});
}
console.log('Coverage',raw.length,keys.length,JSON.stringify(groups));
const samples=[];
for(const phase of ['early','middle','late']){
 const phaseRows=pool.filter(r=>r.phase===phase&&r.fold===4&&r.legal>1&&Math.abs(r.score)<400);
 const chosen=new Set();
 for(const [label,n,rank] of [
  ['drop',20,r=>r.drop],['slow',10,r=>r.ms],['repeat',5,r=>r.repeat>1?r.ms:-1],['evasion',5,r=>r.check?r.ms:-1]
 ]){
  let count=0;
  const used=new Set();
  for(const r of phaseRows.sort((a,b)=>rank(b)-rank(a))){
   if(rank(r)<=0||count>=n)break;
   if(chosen.has(r.fen)||used.has(r.opening))continue;
   chosen.add(r.fen);used.add(r.opening);
   samples.push({id:[phase,label,r.id,r.ply].join('-'),fen:r.fen,move:r.move,best:r.best,ply:r.ply,line:byId.get(r.id).slice(0,r.ply-1),drop:r.drop});
   count++;
  }
 }
}
fs.writeFileSync('casesH.json',JSON.stringify(samples));
const counts=new Map();
const rows=pool.filter(r=>r.legal>1&&!r.check&&r.repeat===1&&Math.abs(r.score)<400).map(r=>{
 const g=new base.Chess(r.fen),y=r.score-base.eval(g);
 const bucket=r.opening+' '+r.phase;
 counts.set(bucket,(counts.get(bucket)||0)+1);
 return {...r,bucket,x:features(g),y};
});
for(const r of rows)r.weight=Math.min(1,30/counts.get(r.bucket))*(1+Math.min(1,r.drop/100))/(1+Math.abs(r.score)/300);
function learn(rows,penalty){
 const w=new Float64Array(385);
 for(let step=0;step<160;step++){
  const grad=new Float64Array(385);
  for(const {x,y,weight} of rows){
   const err=weight*Math.max(-60,Math.min(60,y-x.reduce((s,[j,v])=>s+w[j]*v,0)));
   for(const [j,v] of x)grad[j]+=err*v;
  }
  for(let j=0;j<w.length;j++)w[j]+=.65*(grad[j]-(j===384?0:penalty*w[j]))/rows.length;
 }
 return Array.from(w.slice(0,384),v=>Math.round(Math.max(-12,Math.min(12,v))));
}
function apply(delta){
 const original=source.match(/const correction = (\[[^\]]+\]);/)[1];
 const values=JSON.parse(original).map((v,i)=>v+delta[i]);
 return source.replace(original,JSON.stringify(values));
}
function metrics(rows,code){
 const model=engine(code);
 let before=0,after=0;
 const groups=new Map();
 for(const r of rows){
  const e0=Math.abs(r.y),e1=Math.abs(model.eval(new model.Chess(r.fen))-r.score);
  before+=e0;after+=e1;
  const t=groups.get(r.opening)||[0,0];
  t[0]+=e1-e0;t[1]++;groups.set(r.opening,t);
 }
 return {n:rows.length,opens:groups.size,before:before/rows.length,after:after/rows.length,
  perOpening:[...groups.values()].reduce((v,[d,n])=>v+d/n,0)/groups.size};
}

const train=rows.filter(r=>r.fold<3),tune=rows.filter(r=>r.fold===3),test=rows.filter(r=>r.fold===4);
const trials=[35,120,400].map(penalty=>{
 const delta=learn(train,penalty);
 return {penalty,delta,validation:metrics(tune,apply(delta))};
}).sort((a,b)=>a.validation.perOpening-b.validation.perOpening);
const best=trials[0],result=metrics(test,apply(best.delta));
const summary={train:train.length,penalty:best.penalty,validation:best.validation,test:result,cases:samples.length};
console.log('Fit',JSON.stringify(summary));
fs.writeFileSync('fit.json',JSON.stringify({groups,summary,trials}));
fs.writeFileSync('trained.js',apply(best.delta));
