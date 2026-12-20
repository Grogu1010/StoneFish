'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const scripts=['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'].map(f=>new vm.Script(fs.readFileSync(f+'.js','utf8')));
function check(code){
 const c=vm.createContext({atob,Buffer,console,performance});
 for(const script of scripts)script.runInContext(c);
 vm.runInContext(code,c);
 const Chess=vm.runInContext('Chess',c),e=c.createStonefishV67Engine();
 const b=new Chess();
 const trace=[];let checksum=0,seed=937,roots=0;
 for(let i=0;i<90&&!b.game_over();i++){
  const legal=b.fastMoves();
  if(!legal.length)break;
  if(i%5===0)checksum+=e.stonefishV67EvaluateRaw(b)*(i+1);
  if(i===0||i===20||i===45||i===70){
   e.stonefishV67ResetSearch();
   const fen=b.fen(),m=e.getStonefishV67Move(b,{nodes:65536});
   if(b.fen()!==fen||!m||!new Chess(fen).move(m))throw Error('Illegal fixed search');
   const r=e.SF67_LAST_SEARCH;trace.push([m.from,m.to,m.promotion,r.score,r.nodes,r.fullRootDepth]);roots++;
  }
  seed=(1664525*seed+1013904223)>>>0;
  b._applyRaw(legal[seed%legal.length],true);
 }
 if(roots<2)throw Error('Insufficient checks');
 const fresh=new Chess(),fen=fresh.fen();
 e.stonefishV67ResetSearch();
 const m=e.getStonefishV67Move(fresh);
 if(fresh.fen()!==fen||!m||!fresh.move(m))throw Error('Illegal natural search');
 const mate=new Chess('7k/5Q2/6K1/8/8/8/3P4/2B5 w - - 0 1');
 assert(mate.move(e.getStonefishV67Move(mate,{nodes:131072})));assert(mate.in_checkmate());
 return {roots,checksum,trace};
}




const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const prev=require('../../prior/models.json');
fs.mkdirSync('field',{recursive:true});
const models=[];
function change(code,a,b){assert.equal(code.split(a).length,2,a);return code.replace(a,b)}
const src=fs.readFileSync('prior/1.js','utf8');
assert.equal(prev[0].name,'Window');
assert.equal(hash(src),prev[0].hash);
assert.equal(hash(src),'27dd56290e299805611f6ea394ce97fbaed04f8d24efc2de2bfc2912b8ca9ba9');
const effort='const extraEffort=natural ?';
const windowBounds='alpha=centre-delta; beta=centre+delta;';
const boost=expr=>change(src,effort,effort+' ('+expr+')*');
const adjust=expr=>change(src,windowBounds,windowBounds+'\n          if(natural && !race && !rootInCheck && depth>=9){'+expr+'}');
const tighten=expr=>change(src,'const reducedRoot = natural && rootGuard','const reducedRoot = natural && ('+expr+') && rootGuard');
function extend(condition,rate){
 let s=change(src,'let lastFullDepth = 0;','let lastFullDepth = 0, windowGrant=0, grantDepth=-1;');
 s=change(s,'const disputedChoice=',`if(natural && full && !windowGrant && !race && !critical && !largeEdge && !recovery &&
      lastFullDepth<=18 && Math.abs(prevScore)<=240 && elapsed<maxTimeMs &&
      elapsed>=fullMaxTimeMs*0.12 && (${condition})){
    windowGrant=Math.min(130,fullMaxTimeMs*${rate});
    grantDepth=lastFullDepth;
    maxTimeMs+=windowGrant;fullMaxTimeMs+=windowGrant;
    searchDeadline=startTime+maxTimeMs;
    unstableUntil=Math.max(unstableUntil,lastFullDepth+1);
   }
   const disputedChoice=`);
 s=change(s,'const settled=natural &&','const settled=natural && grantDepth!==lastFullDepth &&');
 return change(s,'startingDepth, recovery, refutation, runner,','startingDepth, recovery, refutation, runner, windowGrant, grantDepth,');
}
const cases=[
 ['Window','Archived control',src],
 ['WindowDeep','Increase natural search allowance by 6%',boost('1.06')],
 ['WindowClose','Extend close alternatives before the leader stabilises',extend('secondBestGap>=0 && secondBestGap<=18 && completedRootRun<3',0.18)],
 ['WindowSwitch','Extend after a change of leading move',extend('bestMove!==prevBestMove',0.22)],
 ['WindowDefence','Extend after a score drop or retry while behind',extend('prevScore<=prevPrevScore-30 || (retried && prevScore<0)',0.23)],
 ['WindowEnding','Give balanced endgames 15% more time',boost('material.endgame && !race && Math.abs(staticScore)<200 ? 1.15 : 1')],
 ['WindowPressure','Give positions under king pressure or in check more time',boost('!race && (rootInCheck || exposed) && Math.abs(staticScore)<300 ? 1.14 : 1')],
 ['WindowFloor','Widen the lower bound when the score deteriorates',adjust('if(prevScore<prevPrevScore-12)alpha=Math.max(-INF,alpha-Math.min(80,osc));')],
 ['WindowEven','Remove directional bias in unsettled positions',adjust('if(unsettled || retried || completedRootRun<2){alpha=prevScore-delta;beta=prevScore+delta;}')],
 ['WindowNarrow','Tighten the bounds only after four stable iterations',adjust('if(!sharp && !retried && !unsettled && completedRootRun>=4 && osc<=8){delta=Math.min(delta,18+osc);alpha=centre-delta;beta=centre+delta;}')],
 ['WindowReset','Reopen both bounds after a failed narrow search',adjust('if(retried){alpha=-INF;beta=INF;}')],
 ['WindowReview','Keep all root alternatives until the leader holds for four iterations',tighten('completedRootRun>=4 && aspirationResearches===retriesAtLastDepth')]
];
let reference;
for(const [name,description,code] of cases){
 const id=models.length+1,checks=check(code);
 if(!reference)reference=checks;
 assert.deepEqual(checks,reference,name);
 assert.equal(checks.checksum,prev[0].checksum);
 const digest=hash(code);
 models.push({id,name,description,hash:digest,roots:checks.roots,checksum:checks.checksum});
 fs.writeFileSync('field/'+id+'.js',code);
 console.log('Verified',id,name,digest);
}
assert.equal(new Set(models.map(m=>m.hash)).size,12);
fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,['# Window trials','',...models.map(m=>m.id+'. **'+m.name+'** — '+m.description)].join('\n'));
