'use strict';
// Offline, bounded pairwise piece-square preference learning. No reference engine is
// present in the candidate at runtime and no position/move lookup is embedded.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {fixtures}=require('./v6_5_move_preference_fixtures.json');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const original=fs.readFileSync(process.argv[2],'utf8'),out=process.argv[3];
assert.ok(out);fs.mkdirSync(out,{recursive:true});
function instance(src){const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+src+'\n;globalThis.Chess=Chess;',c);return c;}
const base=instance(original);
function game(c,f){const g=new c.Chess();for(const m of [f.opening,f.moves].filter(Boolean).join(' ').split(' '))assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);return g;}
const N=48,phaseWeights=[0,0,1,1,2,4,0];
function features(g){
 let phase=0;for(const p of g.boardState)phase+=phaseWeights[Math.abs(p)];
 phase=Math.min(24,phase);
 const x=Array(N).fill(0);
 for(let s=0;s<64;s++){
  const p=g.boardState[s];if(!p)continue;
  const t=Math.abs(p),sq=p>0?s:s^56,f=sq&7,r=sq>>3,sgn=(p>0?1:-1)*g.side;
  const center=.5-(Math.abs(2*f-7)+Math.abs(2*r-7))/14,rank=r/7-.5,curve=rank*rank-.1,edge=(f===0||f===7)?1:0;
  for(let ph=0;ph<2;ph++){
   const z=(ph===0?phase:24-phase)/24*sgn,k=ph*24+(t-1)*4;
   x[k]+=z*center;x[k+1]+=z*rank;x[k+2]+=z*curve;x[k+3]+=z*edge;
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
async function reference(f,restricted){
 send('ucinewgame');send('setoption name Clear Hash');await ready();
 send('position startpos moves '+[f.opening,f.moves].filter(Boolean).join(' '));
 const lines=await req('go nodes 30000'+(restricted?' searchmoves '+restricted:''),l=>l.startsWith('bestmove '));
 const best=lines.find(l=>l.startsWith('bestmove '))?.split(' ')[1];
 const scores=lines.flatMap(l=>{const m=l.match(/\bscore (cp|mate) (-?\d+)(?: (lowerbound|upperbound))?/),d=l.match(/\bdepth (\d+)/),p=l.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)/);return m&&d&&p?[{kind:m[1],value:Number(m[2]),bound:m[3]||null,depth:Number(d[1]),move:p[1]}]:[]});
 const score=[...scores].reverse().find(s=>!s.bound&&s.move===(restricted||best));
 return score&&score.kind==='cp'&&score.depth>=9&&Math.abs(score.value)<=450?score:null;
}
const dot=(a,b)=>a.reduce((t,v,i)=>t+v*b[i],0),clip=(v,a,b)=>Math.max(a,Math.min(b,v));
function rawMove(g,m){return g.fastMoves().find(r=>g._alg(r.from)+g._alg(r.to)+(r.promotion?g._typeChar(r.promotion):'')===m);}
function childScore(c,g,move){
 const r=rawMove(g,move);if(!r||r.captured||r.promotion||g.fastGivesCheck(r))return null;
 const before=g.fen(),counts=JSON.stringify([...g.positionCounts]);g._applyRaw(r,true);
 try{
  if(g.game_over()||g.in_check())return null;
  const {x}=features(g);const raw=-c.stonefishV65EvaluateRaw(g);
  if(Math.abs(raw)>650)return null;
  return {fen:g.fen(),raw,x:x.map(v=>-v)};
 }finally{g._undoRaw();assert.equal(g.fen(),before);assert.equal(JSON.stringify([...g.positionCounts]),counts);}
}
function fit(rows){
 const w=Array(N).fill(0),T=60;
 for(let iter=0;iter<240;iter++){
  const grad=Array(N).fill(0);
  for(const r of rows){
   const z=clip((r.raw+dot(r.x,w))/T,-30,30),weight=clip(r.gap/60,.5,2);
   const v=weight/(1+Math.exp(z))/T;
   for(let k=0;k<N;k++)grad[k]-=v*r.x[k];
  }
  for(let k=0;k<N;k++)w[k]=clip(w[k]-500*(grad[k]/rows.length+.00003*w[k]),-40,40);
 }
 return w.map(v=>Math.round(v*.75));
}
function patch(src,w){
 const key="      // Packed signed middlegame/endgame PST entries for native quiet moves.";
 assert.equal(src.split(key).length,2);
 const addition=`      // Bounded offline pairwise positional weights; initialization only.
      const preferenceWeights=${JSON.stringify(w)};
      for(let p=1;p<=6;p++)for(let sq=0;sq<64;sq++){
        const f=sq&7,r=sq>>3,center=.5-(Math.abs(2*f-7)+Math.abs(2*r-7))/14,rank=r/7-.5,curve=rank*rank-.1,edge=(f===0||f===7)?1:0;
        const k=(p-1)*4;
        for(let ph=0;ph<2;ph++){
          const i=k+ph*24,base=ph?egBase:mgBase;
          memI32[base+p*64+sq]+=Math.round(preferenceWeights[i]*center+preferenceWeights[i+1]*rank+preferenceWeights[i+2]*curve+preferenceWeights[i+3]*edge);
        }
      }

`;
 return src.replace(key,addition+key);
}
function metrics(rows,key){
 const values=rows.map(r=>r[key]);
 return {n:rows.length,agreement:values.reduce((s,v)=>s+(v>0?1:v===0?.5:0),0)/rows.length,
  logLoss:rows.reduce((s,r)=>s+Math.log1p(Math.exp(clip(-r[key]/60,-30,30))),0)/rows.length,
  meanMargin:values.reduce((s,v)=>s+v,0)/rows.length};
}
async function main(){
 const uci=await req('uci',l=>l==='uciok');send('setoption name Threads value 1');send('setoption name Hash value 32');await ready();
 console.log(JSON.stringify({type:'reference',name:uci.find(l=>l.startsWith('id name ')),nodes:30000}));
 const rows=[],seen=new Set();
 for(const f of [...fixtures].sort((a,b)=>Number(a.split==='validation')-Number(b.split==='validation'))){
  const g=game(base,f),fen=g.fen(),key=fen.split(' ').slice(0,4).join(' '),{phase}=features(g);
  if(seen.has(key)||phase<3||g.in_check()||g.game_over()||g.halfmove>50||(g.positionCounts.get(g.fastPositionKey())||0)>1)continue;
  const played=childScore(base,g,f.played);if(!played)continue;
  const best=await reference(f,null);if(!best||best.move===f.played)continue;
  const preferred=childScore(base,g,best.move);if(!preferred)continue;
  const a=await reference(f,best.move),b=await reference(f,f.played);
  if(!a||!b)continue;
  const gap=a.value-b.value;
  if(Math.abs(gap)<15||Math.abs(gap)>250)continue;
  // Restricted searches independently estimate the two choices. Orient
  // the pair by the higher restricted score, not the unrestricted move name.
  const hi=gap>0?preferred:played,lo=gap>0?played:preferred;
  const row={...f,fen,highMove:gap>0?best.move:f.played,lowMove:gap>0?f.played:best.move,highFen:hi.fen,lowFen:lo.fen,gap:Math.abs(gap),x:hi.x.map((v,i)=>v-lo.x[i]),raw:hi.raw-lo.raw};
  seen.add(key);rows.push(row);
  console.log(JSON.stringify({type:'label',group:f.group,split:f.split,ply:f.ply,phase,gap:row.gap,raw:row.raw}));
 }
 const train=rows.filter(r=>r.split==='train'),validation=rows.filter(r=>r.split==='validation');
 assert.ok(train.length>=60&&validation.length>=20,JSON.stringify({train:train.length,validation:validation.length}));
 assert.ok(!validation.some(r=>train.some(t=>t.group===r.group||t.fen.split(' ').slice(0,4).join(' ')===r.fen.split(' ').slice(0,4).join(' '))));
 const weights=fit(train),candidate=patch(original,weights),c=instance(candidate);
 for(const r of rows){
  const a=-c.stonefishV65EvaluateRaw(new c.Chess(r.highFen)),b=-c.stonefishV65EvaluateRaw(new c.Chess(r.lowFen));
  assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<25000&&Math.abs(b)<25000);r.adjusted=a-b;
 }
 const before=metrics(validation,'raw'),after=metrics(validation,'adjusted');
 const groupMetrics=[...new Set(validation.map(r=>r.group))].map(group=>{const q=validation.filter(r=>r.group===group);return {group,before:metrics(q,'raw'),after:metrics(q,'adjusted')};});
 const report={type:'summary',trainBefore:metrics(train,'raw'),trainAfter:metrics(train,'adjusted'),validationBefore:before,validationAfter:after,groupMetrics,weights,gate:after.agreement>=before.agreement+.03&&after.logLoss<before.logLoss&&groupMetrics.filter(g=>g.after.logLoss<g.before.logLoss).length>=Math.ceil(groupMetrics.length*.75),note:'Finite-search pair preferences, grouped exploratory validation, not natural match strength. No teacher moves in candidate.'};
 fs.writeFileSync(out+'/labels.json',JSON.stringify(rows));fs.writeFileSync(out+'/summary.json',JSON.stringify(report,null,2));fs.writeFileSync(out+'/candidate.js',candidate);console.log(JSON.stringify(report));
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(child.exitCode===null){send('quit');child.stdin.end();}rl.close();});
