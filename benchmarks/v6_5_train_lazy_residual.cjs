'use strict';
// Fit a small conservative high-cutoff margin tree using only training
// opening groups. No runtime model is installed by this script.
const fs=require('node:fs'),assert=require('node:assert/strict');
const dir=process.argv[2],rows=fs.readdirSync(dir).filter(f=>f.endsWith('.jsonl')).flatMap(f=>fs.readFileSync(dir+'/'+f,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse));
const groups=[...new Set(rows.map(r=>r.group))].sort((a,b)=>a-b);
assert.equal(groups.length,16);
const roots=new Set(rows.map(r=>r.root));
const missing=Array.from({length:96},(_,i)=>i).filter(i=>!roots.has(i));
assert.ok(rows.every(r=>Number.isInteger(r.root)&&r.root>=0&&r.root<96));
assert.deepEqual(missing,[50,83],'Only the two roots verified to produce zero eligible samples may be absent');
console.log(JSON.stringify({type:'coverage',sampledRoots:roots.size,zeroSampleRoots:missing,rows:rows.length}));
const hold=new Set(groups.filter((g,i)=>i%4===3));
const features=['phase','ownPhase','oppPhase','materialAbs','materialSigned','ownKingEdge','oppKingEdge','ownPawns','oppPawns','queens','lazyAbs'];
function feature(v){
 const [ph,side,wp,bp,wm,bm,wk,bk,wpc,bpc,wq,bq,lazy,alpha,beta,full]=v;
 const edge=s=>Math.min(s&7,7-(s&7),s>>>3,7-(s>>>3));
 return {x:[ph,side===1?wp:bp,side===1?bp:wp,Math.abs(wm-bm),(wm-bm)*side,edge(side===1?wk:bk),edge(side===1?bk:wk),side===1?wpc:bpc,side===1?bpc:wpc,wq+bq,Math.abs(lazy)],lazy,alpha,beta,full};
}
const data=rows.map(r=>({...feature(r.values),group:r.group,root:r.root})).filter(r=>Math.abs(r.full)<29000&&Math.abs(r.lazy)<29000&&Math.abs(r.beta)<29000);
const train=data.filter(r=>!hold.has(r.group)),val=data.filter(r=>hold.has(r.group));
assert.ok(train.length>=20000&&val.length>=8000);
const base=r=>r.x[0]<=6?180:250;
const thresholds=[[6,10,14,18,21],[2,4,6,8],[2,4,6,8],[100,300,500,900],[-300,-100,100,300],[0,1,2],[0,1,2],[2,4,6],[2,4,6],[0,1],[80,150,300,600]];
function leaf(rs){
 const worst=rs.reduce((m,r)=>Math.max(m,r.lazy-r.full),0);
 const margin=Math.max(40,Math.min(250,Math.ceil((worst+12)/4)*4));
 const extra=rs.reduce((n,r)=>n+Number(r.lazy-base(r)<r.beta&&r.lazy-Math.min(base(r),margin)>=r.beta),0);
 return {margin,n:rs.length,groups:new Set(rs.map(r=>r.group)).size,extra,worst};
}
function fit(rs,depth){
 const root=leaf(rs);if(depth===0)return root;
 let best=null;
 for(let feature=0;feature<thresholds.length;feature++)for(const cut of thresholds[feature]){
  const left=[],right=[];for(const r of rs)(r.x[feature]<=cut?left:right).push(r);
  if(left.length<2500||right.length<2500)continue;
  const a=leaf(left),b=leaf(right);if(a.groups<6||b.groups<6)continue;
  const gain=a.extra+b.extra-root.extra;
  if(gain>=Math.max(10,rs.length*.0005)&&(!best||gain>best.gain))best={feature,cut,left,right,gain};
 }
 if(!best)return root;
 return {feature:best.feature,name:features[best.feature],cut:best.cut,n:root.n,groups:root.groups,left:fit(best.left,depth-1),right:fit(best.right,depth-1)};
}
const tree=fit(train,3);
function predict(t,r){while(t.margin===undefined)t=r.x[t.feature]<=t.cut?t.left:t.right;return Math.min(base(r),t.margin);}
const phaseLeaves=[train.filter(r=>r.x[0]<=6),train.filter(r=>r.x[0]>6&&r.x[0]<=14),train.filter(r=>r.x[0]>14)].map(rs=>rs.length?leaf(rs):{margin:250});
function metrics(rs,policy){
 let extra=0,wrong=0,marginMiss=0,oldHigh=0;
 const byGroup={};
 for(const r of rs){
  const m=policy(r),old=r.lazy-base(r)>=r.beta,added=!old&&r.lazy-m>=r.beta;
  const g=byGroup[r.group]??={n:0,extra:0,wrong:0};g.n++;
  if(old)oldHigh++;
  if(added){extra++;g.extra++;if(r.full<r.beta){wrong++;g.wrong++;}if(r.full<r.lazy-m)marginMiss++;}
 }
 return {n:rs.length,groups:Object.keys(byGroup).length,oldHigh,extra,extraRate:extra/rs.length,wrong,marginMiss,byGroup};
}
const t=metrics(train,r=>predict(tree,r)),v=metrics(val,r=>predict(tree,r));
const phaseValidation=metrics(val,r=>Math.min(base(r),phaseLeaves[r.x[0]<=6?0:r.x[0]<=14?1:2].margin));
const gate=v.groups>=4&&v.extra>=500&&v.extraRate>=.01&&v.wrong===0&&v.marginMiss===0&&v.extra>=phaseValidation.extra;
const result={format:'stonefish-lazy-residual-tree-v1',features,tree,trainingGroups:groups.filter(g=>!hold.has(g)),validationGroups:[...hold],train:t,validation:v,phaseValidation,gate,
 note:'Finite sampled static-error envelope, not guaranteed minimax bounds, CPU savings or strength. No runtime deployment.'};
fs.writeFileSync('lazy-residual-model.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({type:'summary',...result}));
