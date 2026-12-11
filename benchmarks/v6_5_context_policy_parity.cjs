'use strict';
// Compare actual runtime feature vectors and scores to the independently
// implemented trainer feature path on frozen validation positions.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const [control,candidate,netFile,parentFile,dataDir]=process.argv.slice(2);
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function instance(src){const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+src+'\n;globalThis.Chess=Chess;',c);return c;}
let src=fs.readFileSync(candidate,'utf8');
const anchor='        contextGuideCount=guide.count;contextGuideChanged=guide.changed;contextGuideMs=performance.now()-t;';
assert.equal(src.split(anchor).length,2);
src=src.replace(anchor,anchor+'\n        scope.__contextRows=guide.rows; return {move:decodeMoveToPublic(game,memI32[rootMoveBase]),search:null};');
const c=instance(src),ref=instance(fs.readFileSync(control,'utf8'));
const q=JSON.parse(fs.readFileSync(parentFile,'utf8')).weights,w=JSON.parse(fs.readFileSync(netFile,'utf8')).weights.map(x=>x/256);
const clip=(x,a,b)=>Math.max(a,Math.min(b,x));
function neuralResidual(game){
 const aw=new Int32Array(16),ab=new Int32Array(16);let phase=0;
 for(let h=0;h<16;h++)aw[h]=ab[h]=q[12288+h];
 for(let sq=0;sq<64;sq++){const p=game.boardState[sq];if(!p)continue;const k=Math.abs(p)-1,wi=((p>0?0:6)+k)*64+sq,bi=((p>0?6:0)+k)*64+(sq^56);phase+=[0,1,1,2,4,0][k];for(let h=0;h<16;h++){aw[h]+=q[wi*16+h];ab[h]+=q[bi*16+h];}}
 let mg=0,eg=0;for(let h=0;h<16;h++){const d=clip(aw[h],0,512)-clip(ab[h],0,512);mg+=d*q[12304+h];eg+=d*q[12320+h];}
 phase=Math.min(24,phase);const z=game.side*Math.trunc(Math.trunc((phase*mg+(24-phase)*eg)/24)*100/65536)+Math.trunc(q[12336]*100/256);
 return Math.sign(z)*Math.round(150*Math.tanh(Math.min(1200,Math.abs(z))/150));
}
let positions=0,checks=0;
for(const name of fs.readdirSync(dataDir).filter(x=>/^teacher-\d+\.json$/.test(x)).sort()){
 const rows=JSON.parse(fs.readFileSync(path.join(dataDir,name),'utf8')).rows;
 const groups=new Set();for(const r of rows){
  if(groups.size>=16)break;if(groups.has(r.group)||Math.abs(r.raw)>1000)continue;
  const g=new c.Chess(r.fen),before=g.fen(),hist=JSON.stringify([...g.positionCounts]);
  if(g.in_check()||g.game_over())continue;
  c.stonefishV65ResetSearch();c.__contextRows=null;c.getStonefishV65Move(g);
  assert.equal(g.fen(),before);assert.equal(JSON.stringify([...g.positionCounts]),hist);
  if(!c.__contextRows?.length)continue;
  groups.add(r.group);positions++;
  const root=new ref.Chess(r.fen),raw=ref.stonefishV65EvaluateRaw(root),phase=root.boardState.reduce((n,p)=>n+(p?[0,1,1,2,4,0][Math.abs(p)-1]:0),0);
  for(const a of c.__contextRows){
   const from=a.m&63,to=a.m>>>6&63,p=Math.abs(root.boardState[from]);
   const child=new ref.Chess(r.fen);assert.ok(child.move({from:child._alg(from),to:child._alg(to)}));
   assert.ok(!child.in_check());
   const childRaw=ref.stonefishV65EvaluateRaw(child),v4=neuralResidual(child);
   assert.equal(a.childRaw,childRaw);assert.equal(a.v4,v4);
   const rank=s=>(root.side===1?s>>>3:7-(s>>>3))/7,file=s=>(s&7)/7,center=s=>(Math.abs((s&7)-3.5)+Math.abs((s>>>3)-3.5))/7;
   const v=[clip(a.native/100,-4,4),clip((-childRaw-raw)/100,-6,6),clip(-v4/100,-1.5,1.5),phase/24,clip(raw/600,-2,2),rank(from),rank(to),file(from),file(to),center(from)-center(to),Math.abs((from&7)-(to&7))/7,Math.abs((from>>>3)-(to>>>3))/7,...Array.from({length:6},(_,i)=>Number(p===i+1))];
   assert.equal(v.length,a.features.length);for(let j=0;j<v.length;j++)assert.ok(Math.abs(v[j]-a.features[j])<1e-10,'feature '+j+' '+r.fen);
   let z=w[240];for(let h=0;h<12;h++){let x=w[216+h];for(let j=0;j<18;j++)x+=w[h*18+j]*v[j];z+=Math.tanh(x)*w[228+h];}
   assert.equal(a.s,-childRaw+Math.round(100*Math.tanh(z)));checks++;
  }
 }
}
assert.ok(positions>=32&&checks>=300,JSON.stringify({positions,checks}));
console.log(JSON.stringify({type:'context-policy-parity',positions,checks,exactFeaturesAndScores:true}));
