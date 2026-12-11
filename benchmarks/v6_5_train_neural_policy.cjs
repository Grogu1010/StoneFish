'use strict';
// Policy-only experiment: learn the ordering adjustment on actual cold native
// root scores, not the value used inside alpha-beta. No live integration.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const [control,netFile,out,fresh,...prior]=process.argv.slice(2);
assert.ok(control&&netFile&&out&&fresh&&prior.length===8);
const hash=s=>createHash('sha256').update(s).digest('hex');
let source=fs.readFileSync(control,'utf8');assert.equal(hash(source),'d441059836c6671f49fbe4b95ca037e009318ad46f244af1491ba8593dd4d60c');
const bytes=fs.readFileSync(netFile);assert.equal(hash(bytes),'94fae5b0be3caed34bf93d56656c5cd8e743e6b610afcb6062b40e75f6966546');
const parent=JSON.parse(bytes);assert.ok(parent.gate);
function inject(a,b){assert.equal(source.split(a).length,2);source=source.replace(a,b);}
inject('      stonefishV65EvaluateRaw(game) {','      rootOrderForTraining(game) {\n        W.clearSearchTables();\n        loadFromGame(game,1,{skipHistory:true});\n        const phase=W.getPhaseInfo()&255,raw=W.evaluate();\n        const n=W.prepareSearch();if(n<2)return [];\n        W.orderRootMoves(phase);\n        const a=[];for(let i=0;i<n;i++){const m=memI32[rootMoveBase+i],s=memI32[(M_ROOT_SCORE_BUF>>>2)+i];if(s>=100000000||((m>>>15)&63)||((m>>>21)&14))continue;\n          a.push({move:game._alg(m&63)+game._alg((m>>>6)&63),s,phase,raw});}\n        return a;\n      },\n      stonefishV65EvaluateRaw(game) {');
inject('  scope.getStonefishV65Move = function(game, options = {}) {','  scope.rootOrderForTraining=function(game){timedEngine||=createEngineInstance();return timedEngine.rootOrderForTraining(game);};\n  scope.getStonefishV65Move = function(game, options = {}) {');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
vm.runInContext(common+'\n;\n'+source+'\n;globalThis.Chess=Chess;',c);
function load(dir){return fs.readdirSync(dir).filter(f=>/^teacher-\d+\.json$/.test(f)).sort().map(f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8')));}
const key=r=>r.fen.split(' ').slice(0,4).join(' '),keys=r=>[key(r),...(r.alternatives||[]).map(key)];
const history=prior.map(load),newData=load(fresh);
assert.equal(newData.length,8);assert.equal(history[6].length,8);assert.equal(history[7].length,8);
const old=history.flatMap(d=>d.flatMap(s=>s.rows)),oldGroups=new Set(old.map(r=>r.group)),oldKeys=new Set(old.flatMap(keys));
const held=[...history.slice(0,6).flatMap(d=>d.flatMap(s=>s.rows)),...history.slice(6).flatMap(d=>d.filter(s=>s.shard>=4).flatMap(s=>s.rows))],heldGroups=new Set(held.map(r=>r.group)),heldKeys=new Set(held.flatMap(keys));
const H=16,F=768,B=F*H,O=B+H,E=O+H,T=E+H,N=T+1,S=256,clip=(x,a,b)=>Math.max(a,Math.min(b,x));
function features(fen){
 const [board,turn]=fen.split(' '),own=[],opp=[];let sq=56;
 for(const p of board){if(p==='/'){sq-=16;continue;}if(/[1-8]/.test(p)){sq+=Number(p);continue;}const k='pnbrqk'.indexOf(p.toLowerCase()),white=p===p.toUpperCase(),us=white===(turn==='w');assert.ok(k>=0&&sq>=0&&sq<64);own.push(((us?0:6)+k)*64+(turn==='w'?sq:sq^56));opp.push(((us?6:0)+k)*64+(turn==='w'?sq^56:sq));sq++;}
 assert.equal(sq,8);return {own,opp};
}
const train=[],val=[],seen=new Set(),trainingKeys=new Set(),trainingGroups=new Set();
function collect(data,split,reused){
 for(const d of data)for(const r of d.rows){
  if(!r.alternatives||r.alternatives.length<2||seen.has(key(r)))continue;
  if(reused?(heldGroups.has(r.group)||keys(r).some(k=>heldKeys.has(k))):(oldGroups.has(r.group)||keys(r).some(k=>oldKeys.has(k))))continue;
  if(split==='val'&&(trainingGroups.has(r.group)||keys(r).some(k=>trainingKeys.has(k))))continue;
  const g=new c.Chess(r.fen),order=c.rootOrderForTraining(g),byMove=new Map(order.map(x=>[x.move,x]));
  if(!order.length||order[0].phase<=6||Math.abs(order[0].raw)>1000)continue;
  const a=r.alternatives.filter(x=>byMove.has(x.move)).map(x=>({...features(x.fen),target:-x.target,base:byMove.get(x.move).s,phase:Math.min(24,byMove.get(x.move).phase)/24}));
  let count=0;
  for(let i=0;i<a.length;i++)for(let j=i+1;j<a.length;j++){const x=a[i],y=a[j];if(Math.abs(x.target-y.target)<20)continue;(split==='train'?train:val).push({x,y,group:r.group});count++;}
  if(count){seen.add(key(r));if(split==='train'){trainingGroups.add(r.group);for(const k of keys(r))trainingKeys.add(k);}}
 }
}
collect(history[6].filter(s=>s.shard<4),'train',true);collect(history[7].filter(s=>s.shard<4),'train',true);
collect(newData.filter(s=>s.shard<4),'train',false);collect(newData.filter(s=>s.shard>=4),'val',false);
assert.ok(train.length>=1000&&val.length>=400,JSON.stringify({train:train.length,val:val.length}));
const p=new Float64Array(N),g=new Float64Array(N),m=new Float64Array(N),v=new Float64Array(N),u=new Float64Array(H),b=new Float64Array(H);let state=0x53fb9471;
function rng(){state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296;}
for(let i=0;i<B;i++)p[i]=(rng()-.5)*.12;for(let h=0;h<H;h++){p[B+h]=.45;p[O+h]=(rng()-.5)*.4;p[E+h]=(rng()-.5)*.4;}
function accum(r,w){for(let h=0;h<H;h++)u[h]=b[h]=w[B+h];for(const f of r.own)for(let h=0;h<H;h++)u[h]+=w[f*H+h];for(const f of r.opp)for(let h=0;h<H;h++)b[h]+=w[f*H+h];}
function pred(r,w){accum(r,w);let z=w[T];for(let h=0;h<H;h++)z+=(clip(u[h],0,2)-clip(b[h],0,2))*(r.phase*w[O+h]+(1-r.phase)*w[E+h]);return z;}
function score(r){return r.base/100-.75*Math.tanh(pred(r,p)/1.5);}
function back(r,d){const z=Math.tanh(pred(r,p)/1.5),e=-.5*d*(1-z*z);g[T]+=e;for(let h=0;h<H;h++){const f=clip(u[h],0,2)-clip(b[h],0,2),k=e*(r.phase*p[O+h]+(1-r.phase)*p[E+h]);g[O+h]+=e*f*r.phase;g[E+h]+=e*f*(1-r.phase);const a=u[h]>0&&u[h]<2?k:0,c=b[h]>0&&b[h]<2?-k:0;g[B+h]+=a+c;if(a)for(const f of r.own)g[f*H+h]+=a;if(c)for(const f of r.opp)g[f*H+h]+=c;}}
const order=Array.from({length:train.length},(_,i)=>i);let step=0;
for(let epoch=0;epoch<24;epoch++){
 for(let i=order.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
 for(let off=0;off<order.length;off+=128){const n=Math.min(128,order.length-off);g.fill(0);for(let i=0;i<n;i++){const {x,y}=train[order[off+i]],truth=x.target-y.target,sg=Math.sign(truth),gap=score(x)-score(y),d=-sg*clip(Math.abs(truth)/40,.5,3)/(1+Math.exp(clip(sg*gap/.3,-20,20)));back(x,d);back(y,-d);}step++;const lr=.003*(1-.65*epoch/24)*Math.sqrt(1-.999**step)/(1-.9**step);for(let i=0;i<N;i++){const d=g[i]/n+.0005*p[i];m[i]=.9*m[i]+.1*d;v[i]=.999*v[i]+.001*d*d;p[i]=clip(p[i]-lr*m[i]/(Math.sqrt(v[i])+1e-8),-4,4);}}
}
const q=Array.from(p,x=>Math.round(x*S));
function quantScore(r,w){accum(r,w);let mg=0,eg=0;for(let h=0;h<H;h++){const d=clip(u[h],0,512)-clip(b[h],0,512);mg+=d*w[O+h];eg+=d*w[E+h];}const phase=Math.round(r.phase*24),z=Math.trunc(Math.trunc((phase*mg+(24-phase)*eg)/24)*100/65536)+Math.trunc(w[T]*100/256);return r.base-Math.trunc(Math.sign(z)*Math.round(150*Math.tanh(Math.min(1200,Math.abs(z))/150))/2);}
function metric(rows,fn){let correct=0,ties=0,regret=0;for(const {x,y} of rows){const p=fn(x)-fn(y),t=x.target-y.target;if(!p){ties++;regret+=Math.abs(t)/2;}else if(Math.sign(p)===Math.sign(t))correct++;else regret+=Math.abs(t);}return {pairs:rows.length,agreement:(correct+.5*ties)/rows.length,regret:regret/rows.length};}
const baseline=metric(val,r=>r.base),v4=metric(val,r=>quantScore(r,parent.weights)),candidate=metric(val,r=>quantScore(r,q));
const gate=candidate.agreement>=Math.max(baseline.agreement,v4.agreement)+.02&&candidate.regret<=Math.min(baseline.regret,v4.regret);
const report={type:'summary',trainPairs:train.length,validationPairs:val.length,trainGroups:trainingGroups.size,validationGroups:new Set(val.map(r=>r.group)).size,baseline,v4,candidate,gate,note:'Cold native root-order scores; no live search or match evidence. Limited to teacher-labelled quiet alternatives.'};
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(report,null,2));fs.writeFileSync(path.join(out,'network.json'),JSON.stringify({format:'stonefish-neural-root-policy-v1',hidden:H,features:F,scale:S,weights:q,gate}));console.log(JSON.stringify(report));
