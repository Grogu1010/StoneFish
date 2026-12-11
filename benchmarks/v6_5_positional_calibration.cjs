'use strict';
// Offline, bounded piece-square calibration. No reference engine is
// present in the candidate at runtime and no position/move lookup is embedded.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {fixtures}=require('./v6_5_positional_calibration_fixtures.json');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const original=fs.readFileSync(process.argv[2],'utf8'),out=process.argv[3];
assert.ok(out);fs.mkdirSync(out,{recursive:true});
function instance(src){const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+src+'\n;globalThis.Chess=Chess;',c);return c;}
const base=instance(original);
function game(c,f){const g=new c.Chess();for(const m of [f.opening,f.moves].filter(Boolean).join(' ').split(' '))assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);return g;}
const N=24,phaseWeights=[0,0,1,1,2,4,0];
function features(g){
 let phase=0;for(const p of g.boardState)phase+=phaseWeights[Math.abs(p)];
 phase=Math.min(24,phase);
 const x=Array(N).fill(0);
 for(let s=0;s<64;s++){
  const p=g.boardState[s];if(!p)continue;
  const t=Math.abs(p),sq=p>0?s:s^56,f=sq&7,r=sq>>3,sgn=(p>0?1:-1)*g.side;
  const center=.5-(Math.abs(2*f-7)+Math.abs(2*r-7))/14,rank=r/7-.5;
  for(let ph=0;ph<2;ph++){
   const z=(ph===0?phase:24-phase)/24*sgn,k=ph*12+(t-1)*2;
   x[k]+=z*center;x[k+1]+=z*rank;
  }
 }
 return {x,phase};
}
const child=spawn(process.env.STONEFISH_REFERENCE_ENGINE||'/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
const rl=createInterface({input:child.stdout});let pending=null;
rl.on('line',l=>{if(!pending)return;pending.lines.push(l);if(pending.done(l)){const p=pending;pending=null;clearTimeout(p.timer);p.resolve(p.lines);}});
child.on('error',e=>{if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(e);}});
function req(cmd,done){assert.equal(pending,null);return new Promise((resolve,reject)=>{const p={lines:[],done,resolve,reject,timer:null};p.timer=setTimeout(()=>{if(pending===p)pending=null;reject(Error('UCI timeout '+cmd));},60000);pending=p;child.stdin.write(cmd+'\n');});}
const send=l=>child.stdin.write(l+'\n'),ready=()=>req('isready',l=>l==='readyok');
async function reference(f){
 send('ucinewgame');send('setoption name Clear Hash');await ready();
 send('position startpos moves '+[f.opening,f.moves].filter(Boolean).join(' '));
 const lines=await req('go nodes 40000',l=>l.startsWith('bestmove '));
 const scores=lines.flatMap(l=>{const m=l.match(/\bscore (cp|mate) (-?\d+)(?: (lowerbound|upperbound))?/),d=l.match(/\bdepth (\d+)/);return m&&d?[{kind:m[1],value:Number(m[2]),bound:m[3]||null,depth:Number(d[1])}]:[]});
 const best=[...scores].reverse().find(s=>!s.bound);
 return best&&best.kind==='cp'&&best.depth>=10&&Math.abs(best.value)<=500?best:null;
}
const dot=(a,b)=>a.reduce((t,v,i)=>t+v*b[i],0),clip=(v,a,b)=>Math.max(a,Math.min(b,v));
function solve(A,b){
 A=A.map((row,i)=>[...row,b[i]]);
 for(let i=0;i<N;i++){
  let j=i;for(let k=i+1;k<N;k++)if(Math.abs(A[k][i])>Math.abs(A[j][i]))j=k;
  [A[i],A[j]]=[A[j],A[i]];
  const v=A[i][i];assert.ok(Math.abs(v)>1e-8);
  for(let k=i;k<=N;k++)A[i][k]/=v;
  for(let j=0;j<N;j++){if(j===i)continue;const w=A[j][i];for(let k=i;k<=N;k++)A[j][k]-=w*A[i][k];}
 }
 return A.map(r=>r[N]);
}
function fit(rows,scale){
 let w=Array(N).fill(0);
 for(let iter=0;iter<5;iter++){
  const A=Array.from({length:N},(_,i)=>Array.from({length:N},(_,j)=>i===j?12:0)),b=Array(N).fill(0);
  for(const r of rows){
   const y=clip(r.ref/scale-r.raw,-240,240),e=y-dot(r.x,w),weight=Math.min(1,100/Math.max(1,Math.abs(e)));
   for(let i=0;i<N;i++){b[i]+=weight*r.x[i]*y;for(let j=0;j<N;j++)A[i][j]+=weight*r.x[i]*r.x[j];}
  }
  w=solve(A,b);
 }
 return w.map(v=>Math.round(clip(v*.6,-24,24)));
}
function patch(src,w){
 const key="      // Packed signed middlegame/endgame PST entries for native quiet moves.";
 assert.equal(src.split(key).length,2);
 const addition=`      // Offline learned bounded positional terms. Initialization only.
      const calibrationWeights=${JSON.stringify(w)};
      for(let p=1;p<=6;p++)for(let sq=0;sq<64;sq++){
        const f=sq&7,r=sq>>3,center=.5-(Math.abs(2*f-7)+Math.abs(2*r-7))/14,rank=r/7-.5;
        const k=(p-1)*2;
        memI32[mgBase+p*64+sq]+=Math.round(calibrationWeights[k]*center+calibrationWeights[k+1]*rank);
        memI32[egBase+p*64+sq]+=Math.round(calibrationWeights[k+12]*center+calibrationWeights[k+13]*rank);
      }

`;
 return src.replace(key,addition+key);
}
function metrics(rows,key,scale){const errors=rows.map(r=>scale*r[key]-r.ref);return {n:rows.length,mae:errors.reduce((s,e)=>s+Math.abs(e),0)/rows.length,rmse:Math.sqrt(errors.reduce((s,e)=>s+e*e,0)/rows.length)};}
async function main(){
 const uci=await req('uci',l=>l==='uciok');send('setoption name Threads value 1');send('setoption name Hash value 32');await ready();
 console.log(JSON.stringify({type:'reference',name:uci.find(l=>l.startsWith('id name ')),nodes:40000}));
 const rows=[],seen=new Set();
 for(const f of [...fixtures].sort((a,b)=>Number(a.split==='validation')-Number(b.split==='validation'))){
  const g=game(base,f),fen=g.fen(),key=fen.split(' ').slice(0,4).join(' '),{x,phase}=features(g);
  // Exclude check, repeated, near-terminal and mop-up positions: they
  // are poor labels for quiet static positional preferences.
  if(seen.has(key)||phase<3||g.in_check()||g.game_over()||g.halfmove>50||(g.positionCounts.get(g.fastPositionKey())||0)>1)continue;
  const raw=base.stonefishV65EvaluateRaw(g);if(Math.abs(raw)>650)continue;
  const ref=await reference(f);if(!ref)continue;seen.add(key);
  const row={...f,fen,x,phase,raw,ref:ref.value,depth:ref.depth};rows.push(row);
  console.log(JSON.stringify({type:'label',group:f.group,split:f.split,ply:f.ply,phase,raw,ref:ref.value,depth:ref.depth}));
 }
 const train=rows.filter(r=>r.split==='train'),validation=rows.filter(r=>r.split==='validation');
 assert.ok(train.length>=80&&validation.length>=24,{train:train.length,validation:validation.length});
 assert.ok(!validation.some(r=>train.some(t=>t.group===r.group||t.fen.split(' ').slice(0,4).join(' ')===r.fen.split(' ').slice(0,4).join(' '))));
 const scale=clip(train.reduce((s,r)=>s+r.raw*r.ref,0)/Math.max(1,train.reduce((s,r)=>s+r.raw*r.raw,0)),.4,1.8);
 const weights=fit(train,scale),candidate=patch(original,weights),c=instance(candidate);
 for(const r of rows){const g=new c.Chess(r.fen);r.adjusted=c.stonefishV65EvaluateRaw(g);assert.ok(Number.isFinite(r.adjusted)&&Math.abs(r.adjusted)<25000);}
 const before=metrics(validation,'raw',scale),after=metrics(validation,'adjusted',scale);
 const groupMetrics=[...new Set(validation.map(r=>r.group))].map(group=>{const q=validation.filter(r=>r.group===group);return {group,before:metrics(q,'raw',scale),after:metrics(q,'adjusted',scale)}});
 const report={type:'summary',trainBefore:metrics(train,'raw',scale),trainAfter:metrics(train,'adjusted',scale),validationBefore:before,validationAfter:after,groupMetrics,scale,weights,gate:after.mae<before.mae*.98&&after.rmse<=before.rmse&&groupMetrics.filter(g=>g.after.mae<g.before.mae).length>=Math.ceil(groupMetrics.length*.75),note:'Offline finite-search static score proxy, not match strength. No final holdout or runtime reference engine.'};
 fs.writeFileSync(out+'/labels.json',JSON.stringify(rows));
 fs.writeFileSync(out+'/summary.json',JSON.stringify(report,null,2));
 fs.writeFileSync(out+'/candidate.js',candidate);
 console.log(JSON.stringify(report));
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(child.exitCode===null){send('quit');child.stdin.end();}rl.close();});
