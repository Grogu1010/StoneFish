'use strict';
const fs=require('node:fs'),vm=require('node:vm'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const base=fs.readFileSync('field/1.js','utf8');
const c=vm.createContext({atob,Buffer,console,performance});
for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),c);
vm.runInContext(base,c);
const Chess=vm.runInContext('Chess',c),e=c.createStonefishV67Engine();
const train=[],valid=[],seen=new Set();
const clip=(x,b)=>Math.min(b,Math.max(-b,x));
for(const dir of fs.readdirSync('logs').sort()){
 for(const f of fs.readdirSync('logs/'+dir).sort().filter(f=>f.endsWith('.gz'))){
  const g=JSON.parse(zlib.gunzipSync(fs.readFileSync('logs/'+dir+'/'+f)));
  if(g.result==='*')continue;
  const outcome=g.result==='1-0'?1:g.result==='0-1'?-1:0;
  for(const m of g.moves){
   if(m.model!=='v66'||m.legalMoves<3||m.ply<15||m.search.depth<11||m.search.rootInCheck||Math.abs(m.search.score)>460)continue;
   const key=m.fen.split(' ').slice(0,3).join(' ');
   if(seen.has(key))continue;
   seen.add(key);
   const game=new Chess(m.fen),side=game.side,score=m.search.score;
   const raw=e.stonefishV67EvaluateRaw(game);
   if(Math.abs(raw)>460||Math.abs(score-raw)>200)continue;
   const x=new Map();let phase=0;
   for(let i=0;i<64;i++){
    const p=game.boardState[i];if(!p)continue;
    const sq=p>0?i:i^56,t=Math.abs(p);
    phase+=[0,0,1,1,2,4,0][t];
    const k=(t-1)*32+4*(sq>>3)+Math.min(sq&7,7-(sq&7));
    x.set(k,(x.get(k)||0)+Math.sign(p)*side);
   }
   const a=Math.min(24,phase)/24;
   const ids=[],values=[];
   for(const [k,v] of x)if(v){
    if(a){ids.push(k);values.push(v*a)}
    if(a<1){ids.push(k+192);values.push(v*(1-a))}
   }
   // Fit the residual of a searched evaluation. Subtract the average
   // tempo bias via an intercept, which is never exported.
   ids.push(384);values.push(1);
   const row={ids,values,raw,score,outcome:outcome*side};
   (Math.floor((g.jobId-1)/2)%5===0?valid:train).push(row);
  }
 }
}
console.log('Probe split',train.length,valid.length);
assert(train.length>3000&&valid.length>500);
const n=385,A=Array.from({length:n},()=>new Float64Array(n)),b=new Float64Array(n);
for(const {ids,values,raw,score} of train){
 for(let i=0;i<ids.length;i++){
  const r=A[ids[i]],v=values[i];
  b[ids[i]]+=v*clip(score-raw,115);
  for(let j=0;j<ids.length;j++)r[ids[j]]+=v*values[j];
 }
}
const w=new Float64Array(n);
for(let iter=0;iter<100;iter++)for(let i=0;i<n;i++){
 let y=b[i];for(let j=0;j<n;j++)if(j!==i)y-=A[i][j]*w[j];
 w[i]=y/(A[i][i]+(i===384?0:train.length*0.004));
}
function assess(scale){
 const table=Array.from(w.slice(0,384),v=>Math.round(clip(v*scale,25)));
 let loss=0,brier=0;
 for(const {ids,values,raw,score,outcome} of valid){
  let v=raw;for(let i=0;i<ids.length-1;i++)v+=table[ids[i]]*values[i];
  loss+=Math.abs(v+w[384]-score);
  brier+=(Math.tanh(v/275)-outcome)**2;
 }
 const stats={scale,mae:loss/valid.length,brier:brier/valid.length};
 console.log('Probe validation',JSON.stringify(stats));
 return {...stats,table};
}
const [ref,...options]=[0,0.35,0.65,1].map(assess);
const fit=options.sort((a,b)=>a.mae-b.mae)[0];
if(fit.mae>=ref.mae)throw Error('No gain on held out openings');
const marker='// Packed signed middlegame/endgame PST entries';
assert.equal(base.split(marker).length,2);
const code=base.replace(marker,`const learned=${JSON.stringify(fit.table)};
      for(let t=1;t<=6;t++)for(let sq=0;sq<64;sq++){
        const j=(t-1)*32+(sq>>3)*4+Math.min(sq&7,7-(sq&7));
        memI32[mgBase+64*t+sq]+=learned[j];
        memI32[egBase+64*t+sq]+=learned[j+192];
      }
      `+marker);
fs.writeFileSync('field/learned.js',code);
fs.writeFileSync('field/fit.json',JSON.stringify({training:train.length,validation:valid.length,ref,fit}));
