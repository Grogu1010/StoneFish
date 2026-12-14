'use strict';
const fs=require('node:fs'),vm=require('node:vm'),{spawn}=require('node:child_process');
const source=fs.readFileSync('models/dev/v6_7_s_exact.js','utf8');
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

fs.writeFileSync('exact.js',source);
const pairs=[],seen=new Set();
function after(fen,m){
 const g=new base.Chess(fen);
 const played=g.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]||'q'});
 if(!played||played.captured||played.promotion||g.in_check()||g.fastMoves().length<2)return null;
 return {x:features(g),score:base.eval(g),fen:g.fen()};
}
for(let i=0;i<raw.length-1;i++){
 const r=raw[i],s=raw[i+1];
 if(r.id!==s.id||s.ply!==r.ply+1||r.repeat>1||s.repeat>1||r.legal<2||r.check||s.check||
    Math.abs(r.score)>325||Math.abs(s.score)>400||r.best===r.move)continue;
 const gap=r.score+s.score;
 const key=r.fen.split(' ').slice(0,4).join(' ');
 if(gap<10||seen.has(key))continue;
 const a=after(r.fen,r.move),b=after(r.fen,r.best);
 if(!a||!b||a.fen!==s.fen||Math.abs(a.score-b.score)>160)continue;
 seen.add(key);
 // Both successors are scored for the opponent. A lower opponent
 // evaluation on the better line gives a positive margin.
 const x=new Float64Array(385);
 for(const [j,v] of a.x)x[j]+=v;
 for(const [j,v] of b.x)x[j]-=v;
 const row=[...x.entries()].filter(([,v])=>v);
 if(!row.length)continue;
 pairs.push({fold:keys.indexOf(r.opening)%5,x:row,gap:Math.min(gap,90),offset:a.score-b.score,a:a.fen,b:b.fen,opening:r.opening});
}
const train=pairs.filter(p=>p.fold<3),tune=pairs.filter(p=>p.fold===3),test=pairs.filter(p=>p.fold===4);
if(train.length<100||test.length<20||tune.length<20)throw Error('Insufficient pairs '+[train.length,tune.length,test.length]);
function learn(lambda){
 const w=new Float64Array(384);
 for(let epoch=0;epoch<180;epoch++){
  const grad=new Float64Array(384);
  for(const p of train){
   const margin=p.offset+p.x.reduce((s,[i,v])=>s+v*w[i],0);
   const err=Math.max(0,Math.min(45,p.gap-margin));
   for(const [i,v] of p.x)grad[i]+=err*v;
  }
  for(let i=0;i<w.length;i++)w[i]=Math.max(-14,Math.min(14,w[i]+(grad[i]-lambda*w[i])/train.length));
 }
 return Array.from(w,Math.round);
}
function apply(delta){
 const t=source.match(/const correction = (\[[^\]]+\]);/)[1];
 return source.replace(t,JSON.stringify(JSON.parse(t).map((v,i)=>v+delta[i])));
}
function metric(engine,rows){
 let loss=0,correct=0;
 for(const p of rows){
  const margin=engine.eval(new engine.Chess(p.a))-engine.eval(new engine.Chess(p.b));
  loss+=Math.max(0,p.gap-margin);
  if(margin>0)correct++;
 }
 return {n:rows.length,correct,loss:loss/rows.length};
}
const trials=[4,15,45,120].map(lambda=>{
 const delta=learn(lambda);
 return {lambda,delta,tune:metric(engine(apply(delta)),tune)};
}).sort((a,b)=>a.tune.loss-b.tune.loss);
const best=trials[0],trained=apply(best.delta);
const result={pairs:pairs.length,train:train.length,lambda:best.lambda,tune:best.tune,controlTune:metric(base,tune),test:metric(engine(trained),test),controlTest:metric(base,test)};
console.log('Pair ranking',JSON.stringify(result));
fs.writeFileSync('ranking.json',JSON.stringify({result,trials}));
for(const [name,threshold] of [['switch',14],['pivot',17],['finish',12]]){
 const delta=best.delta.slice(0,192);
 let code=source;
 function edit(a,b){if(code.split(a).length!==2)throw Error(a);code=code.replace(a,b)}
 // Keep the original evaluator for simplified positions. Switch only
 // between root searches, invalidating evaluations and search bounds.
 edit('function search(game, options = {}) {',`let useLearned=false;
    const delta=${JSON.stringify(delta)};
    const initialMG=memI32.slice(M_MG_PST>>>2,(M_MG_PST>>>2)+448);
    function selectPhase(material){
      const next=material.phase>=${threshold};
      if(next===useLearned)return;
      useLearned=next;
      const mg=M_MG_PST>>>2,eg=M_EG_PST>>>2,packed=0xF800>>>2;
      for(let t=1;t<=6;t++)for(let sq=0;sq<64;sq++){
        const i=t*64+sq;
        const offset=(t-1)*32+(sq>>3)*4+Math.min(sq&7,7-(sq&7));
        const value=initialMG[i]+(next?delta[offset]:0);
        memI32[mg+i]=value;
        memI32[packed+i]=(value&65535)|(memI32[eg+i]<<16);
      }
      W.clearEvalCache();
      W.clearSearchTables();
    }
    function search(game, options = {}) {`);
 edit('const material = inspectMaterial(game);','const material = inspectMaterial(game); selectPhase(material);');
 edit('loadFromGame(game, 0, { skipHistory: true });','selectPhase(inspectMaterial(game)); loadFromGame(game, 0, { skipHistory: true });');
 if(name==='finish'){
  edit('const pace=0.49;', 'const pace=material.phase<=10?0.56:0.46;');
  edit('const settled=natural &&','const settled=natural && (!material.endgame || lastFullDepth>=18) &&');
 }
 code=code.replaceAll('ultra-v67-s-exact','ultra-v67-y-'+name).replace('v6.7 S exact','v6.7 Y '+name);
 fs.writeFileSync(name+'.js',code);
}
