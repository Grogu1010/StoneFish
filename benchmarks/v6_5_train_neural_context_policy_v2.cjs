'use strict';
// Context-conditioned policy: learn bounded corrections to classical child
// evaluation from root geometry and native ordering. No live integration.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const [control,netFile,contextParent,out,fresh,...prior]=process.argv.slice(2);
assert.ok(control&&netFile&&contextParent&&out&&fresh&&prior.length===10);
const hash=s=>createHash('sha256').update(s).digest('hex');
let source=fs.readFileSync(control,'utf8');assert.equal(hash(source),'d441059836c6671f49fbe4b95ca037e009318ad46f244af1491ba8593dd4d60c');
const bytes=fs.readFileSync(netFile);assert.equal(hash(bytes),'94fae5b0be3caed34bf93d56656c5cd8e743e6b610afcb6062b40e75f6966546');
const parent=JSON.parse(bytes);assert.ok(parent.gate);
const contextBytes=fs.readFileSync(contextParent);assert.equal(hash(contextBytes),'69892eb6b4755ab27dd66470f1b24aae792243f00076a62bce9e8448b94edd13');
const context=JSON.parse(contextBytes);assert.ok(context.gate&&context.hidden===12&&context.features===18&&context.scale===256&&context.weights.length===241);
function inject(a,b){assert.equal(source.split(a).length,2);source=source.replace(a,b);}
inject('      stonefishV65EvaluateRaw(game) {','      rootOrderForTraining(game) {\n        W.clearSearchTables();\n        loadFromGame(game,1,{skipHistory:true});\n        const phase=W.getPhaseInfo()&255,raw=W.evaluate();\n        const n=W.prepareSearch();if(n<2)return [];\n        W.orderRootMoves(phase);\n        const a=[];for(let i=0;i<n;i++){const m=memI32[rootMoveBase+i],s=memI32[(M_ROOT_SCORE_BUF>>>2)+i];if(s>=100000000||((m>>>15)&63)||((m>>>21)&14))continue;\n          a.push({move:game._alg(m&63)+game._alg((m>>>6)&63),s,phase,raw});}\n        return a;\n      },\n      stonefishV65EvaluateRaw(game) {');
inject('  scope.getStonefishV65Move = function(game, options = {}) {','  scope.rootOrderForTraining=function(game){timedEngine||=createEngineInstance();return timedEngine.rootOrderForTraining(game);};\n  scope.getStonefishV65Move = function(game, options = {}) {');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
vm.runInContext(common+'\n;\n'+source+'\n;globalThis.Chess=Chess;',c);
function load(dir){return fs.readdirSync(dir).filter(f=>/^teacher-\d+\.json$/.test(f)).sort().map(f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8')));}
const key=r=>r.fen.split(' ').slice(0,4).join(' '),keys=r=>[key(r),...(r.alternatives||[]).map(key)];
const history=prior.map(load),newData=load(fresh);
assert.equal(newData.length,8);assert.deepEqual(newData.map(s=>s.shard),[0,1,2,3,4,5,6,7]);for(const j of [6,7,8])assert.equal(history[j].length,8);assert.equal(history[9].length,4);
const old=history.flatMap(d=>d.flatMap(s=>s.rows)),oldGroups=new Set(old.map(r=>r.group)),oldKeys=new Set(old.flatMap(keys));
const held=[...history.slice(0,6).flatMap(d=>d.flatMap(s=>s.rows)),...history.slice(6,9).flatMap(d=>d.filter(s=>s.shard>=4).flatMap(s=>s.rows)),...history[9].flatMap(s=>s.rows),...newData.filter(s=>s.shard>=4).flatMap(s=>s.rows)],heldGroups=new Set(held.map(r=>r.group)),heldKeys=new Set(held.flatMap(keys));
const H=16,S=256,clip=(x,a,b)=>Math.max(a,Math.min(b,x)),q=parent.weights;
function neuralResidual(game){
 const aw=new Int32Array(16),ab=new Int32Array(16);let phase=0;
 for(let h=0;h<16;h++)aw[h]=ab[h]=q[12288+h];
 for(let sq=0;sq<64;sq++){const p=game.boardState[sq];if(!p)continue;const k=Math.abs(p)-1,w=((p>0?0:6)+k)*64+sq,b=((p>0?6:0)+k)*64+(sq^56);phase+=[0,1,1,2,4,0][k];for(let h=0;h<16;h++){aw[h]+=q[w*16+h];ab[h]+=q[b*16+h];}}
 let mg=0,eg=0;for(let h=0;h<16;h++){const d=clip(aw[h],0,512)-clip(ab[h],0,512);mg+=d*q[12304+h];eg+=d*q[12320+h];}
 phase=Math.min(24,phase);const z=game.side*Math.trunc(Math.trunc((phase*mg+(24-phase)*eg)/24)*100/65536)+Math.trunc(q[12336]*100/256);
 return Math.sign(z)*Math.round(150*Math.tanh(Math.min(1200,Math.abs(z))/150));
}
function features(g,r,x,order){
 const child=new c.Chess(x.fen),raw=c.stonefishV65EvaluateRaw(child),v4=neuralResidual(child);
 assert.ok(Number.isFinite(raw)&&Number.isFinite(v4));
 const from=x.move.charCodeAt(0)-97+(Number(x.move[1])-1)*8,to=x.move.charCodeAt(2)-97+(Number(x.move[3])-1)*8;
 const p=Math.abs(g.boardState[from]);assert.ok(p>=1&&p<=6&&g.boardState[to]===0);
 const rank=s=>(g.side===1?s>>>3:7-(s>>>3))/7,file=s=>(s&7)/7,center=s=>(Math.abs((s&7)-3.5)+Math.abs((s>>>3)-3.5))/7;
 const native=clip(order.s/100,-4,4),delta=clip((-raw-r.raw)/100,-6,6);
 const v=[native,delta,clip(-v4/100,-1.5,1.5),order.phase/24,clip(r.raw/600,-2,2),rank(from),rank(to),file(from),file(to),center(from)-center(to),Math.abs((from&7)-(to&7))/7,Math.abs((from>>>3)-(to>>>3))/7,...Array.from({length:6},(_,i)=>Number(p===i+1))];
 const us=g.side,dist=(a,b)=>Math.max(Math.abs((a&7)-(b&7)),Math.abs((a>>>3)-(b>>>3)));
 v.push(Number(g._isAttacked(from,-us)),Number(g._isAttacked(from,us)),Number(child._isAttacked(to,-us)),Number(child._isAttacked(to,us)),(dist(from,g.kingSq[-us])-dist(to,g.kingSq[-us]))/7,(dist(from,g.kingSq[us])-dist(to,g.kingSq[us]))/7);
 return {v,base:-raw,guide:-raw-v4,native:order.s,nativeGuide:order.s-Math.trunc(v4/2),target:-x.target};
}
const train=[],val=[],seen=new Set(),trainKeys=new Set(),trainGroups=new Set();
function collect(data,split,freshTrain=false){
 for(const d of data)for(const r of d.rows){
  if(!r.alternatives||r.alternatives.length<2||seen.has(key(r)))continue;
  const ks=keys(r);
  if(split==='train'?(heldGroups.has(r.group)||ks.some(k=>heldKeys.has(k))||(freshTrain&&(oldGroups.has(r.group)||ks.some(k=>oldKeys.has(k))))):(oldGroups.has(r.group)||trainGroups.has(r.group)||ks.some(k=>oldKeys.has(k)||trainKeys.has(k))))continue;
  const g=new c.Chess(r.fen),order=c.rootOrderForTraining(g),byMove=new Map(order.map(x=>[x.move,x]));
  if(g.in_check()||!order.length||order[0].phase<=6||Math.abs(order[0].raw)>1000)continue;
  const a=r.alternatives.filter(x=>byMove.has(x.move)&&Number.isFinite(x.raw)&&Math.abs(x.raw)<=1200&&!new c.Chess(x.fen).in_check()).map(x=>features(g,r,x,byMove.get(x.move)));
  let count=0;for(let i=0;i<a.length;i++)for(let j=i+1;j<a.length;j++){const x=a[i],y=a[j];if(Math.abs(x.target-y.target)<20)continue;(split==='train'?train:val).push({x,y,group:r.group});count++;}
  if(count){seen.add(key(r));if(split==='train'){trainGroups.add(r.group);for(const k of ks)trainKeys.add(k);}}
 }
}
for(const j of [6,7,8])collect(history[j].filter(s=>s.shard<4),'train');
collect(newData.filter(s=>s.shard<4),'train',true);
collect(newData.filter(s=>s.shard>=4),'val');
assert.ok(train.length>=1000&&val.length>=400,JSON.stringify({train:train.length,val:val.length}));
const F=train[0].x.v.length,B=H*F,O=B+H,T=O+H,N=T+1;
const p=new Float64Array(N),grad=new Float64Array(N),m=new Float64Array(N),v=new Float64Array(N);
let state=0x68a67d2f;function rng(){state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296;}
for(let i=0;i<B;i++)p[i]=(rng()-.5)*.2;for(let h=0;h<H;h++)p[O+h]=(rng()-.5)*.2;
function pred(r,w,save){let z=w[T];for(let h=0;h<H;h++){let a=w[B+h];for(let j=0;j<F;j++)a+=w[h*F+j]*r.v[j];const u=Math.tanh(a);if(save)save[h]=u;z+=u*w[O+h];}return Math.tanh(z);}
const score=(r,w)=>r.base/100+pred(r,w);
const hidden=new Float64Array(H);
function back(r,d){const z=pred(r,p,hidden),e=d*(1-z*z);grad[T]+=e;for(let h=0;h<H;h++){grad[O+h]+=e*hidden[h];const u=e*p[O+h]*(1-hidden[h]*hidden[h]);grad[B+h]+=u;for(let j=0;j<F;j++)grad[h*F+j]+=u*r.v[j];}}
const ids=Array.from({length:train.length},(_,i)=>i);let step=0;
for(let epoch=0;epoch<20;epoch++){
 for(let i=ids.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];}
 for(let off=0;off<ids.length;off+=128){const n=Math.min(128,ids.length-off);grad.fill(0);for(let i=0;i<n;i++){const {x,y}=train[ids[off+i]],truth=x.target-y.target,sign=Math.sign(truth),gap=score(x,p)-score(y,p),d=-sign*clip(Math.abs(truth)/40,.5,3)/(1+Math.exp(clip(sign*gap/.35,-20,20)))/.35;back(x,d);back(y,-d);}step++;const lr=.002*(1-.65*epoch/20)*Math.sqrt(1-.999**step)/(1-.9**step);for(let i=0;i<N;i++){const d=grad[i]/n+.003*p[i];m[i]=.9*m[i]+.1*d;v[i]=.999*v[i]+.001*d*d;p[i]=clip(p[i]-lr*m[i]/(Math.sqrt(v[i])+1e-8),-3,3);}}
}
const quant=Array.from(p,x=>Math.round(x*S)),w=Float64Array.from(quant,x=>x/S);
function metric(rows,fn){let correct=0,ties=0,regret=0;for(const {x,y} of rows){const a=fn(x)-fn(y),b=x.target-y.target;if(!a){ties++;regret+=Math.abs(b)/2;}else if(Math.sign(a)===Math.sign(b))correct++;else regret+=Math.abs(b);}return {pairs:rows.length,agreement:(correct+.5*ties)/rows.length,regret:regret/rows.length};}
function v1(r){const q=context.weights;let z=q[240]/256;for(let h=0;h<12;h++){let a=q[216+h]/256;for(let j=0;j<18;j++)a+=q[h*18+j]*r.v[j]/256;z+=Math.tanh(a)*q[228+h]/256;}return r.base+Math.round(100*Math.tanh(z));}
const baselines={contextV1:metric(val,v1),native:metric(val,r=>r.native),nativeV4:metric(val,r=>r.nativeGuide),classicalChild:metric(val,r=>r.base),v4Child:metric(val,r=>r.guide)};
const candidate=metric(val,r=>r.base+Math.round(100*pred(r,w))),quantError=Math.max(...val.flatMap(({x,y})=>[x,y]).map(r=>100*Math.abs(pred(r,w)-pred(r,p))));
const gate=candidate.agreement>=Math.max(...Object.values(baselines).map(m=>m.agreement))+.02&&candidate.regret<=Math.min(...Object.values(baselines).map(m=>m.regret))&&quantError<=5;
const report={type:'summary',trainPairs:train.length,validationPairs:val.length,trainGroups:trainGroups.size,validationGroups:new Set(val.map(r=>r.group)).size,baselines,candidate,quantError,gate,note:'Independent tactical-context quiet sibling ordering; V1 is frozen; no live strength or speed claim.'};
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(report,null,2));fs.writeFileSync(path.join(out,'network.json'),JSON.stringify({format:'stonefish-context-policy-v2',hidden:H,features:F,scale:S,weights:quant,correctionCapCp:100,gate}));console.log(JSON.stringify(report));
