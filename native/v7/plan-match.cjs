// Keep both v7 engines in separate instances. Native builds need separate
// .node files because the kernel owns one memory per Node environment.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {Worker,isMainThread,workerData}=require('node:worker_threads');
const read=p=>fs.readFileSync(p,'utf8');
const [task,arg]=process.argv.slice(2);
const seed=Number(process.env.OPENING_START||90001);
const budget=null; // The worker always lets v7 decide when to stop.
const opponent=process.env.PLAN_REFERENCE||'checkpoint';
const root=process.env.PLAN_BASE||'reference';
const batches=opponent==='v67'?[6]:[1,2,3,4,5,6];
const filename=(phase,shard)=>'plan-'+opponent+'-'+phase+'-'+shard+'.jsonl';
function rules(){
  const ctx=vm.createContext({console,atob,performance});
  const worker=read('test-worker.js');
  const inputs=['StonefishChess.js',...['1','2','3','4','4_5','5','6_7'].map(n=>'models/v'+n+'.js')];
  for(const f of inputs)vm.runInContext(read(f),ctx,{filename:f});
  vm.runInContext('const workerModels={};\n'+worker.slice(worker.indexOf('function seededRandom'),worker.indexOf('self.onmessage')),ctx);
  return {ctx,models:vm.runInContext('workerModels',ctx),Chess:vm.runInContext('Chess',ctx)};
}
function engine(dir){
  if(process.env.PLAN_WASM!=='1')return require(require('node:path').resolve(dir,'native/v7/index.cjs'));
  const ctx={performance,atob,StonefishV7Kernel:fs.readFileSync('native/v7/king.wasm').toString('base64')};
  vm.runInNewContext(read(dir+'/models/dev/v7.js'),ctx);
  const e=ctx.createStonefishV7Engine();
  return {move:e.getStonefishV7Move,reset:e.stonefishV7ResetSearch,get last(){return e.SF7_LAST_SEARCH;}};
}
function openings(){
  const {ctx,Chess}=rules(),seen=new Set(),ids=[];
  for(let id=seed;id<seed+250&&ids.length<50;id++){
    const g=new Chess();ctx.applyVariedOpening(g,id);
    const fen=g.fen().split(' ').slice(0,4).join(' ');
    if(g.game_over()||seen.has(fen))continue;
    ids.push(id);seen.add(fen);
  }
  assert.equal(ids.length,50);return ids;
}
async function play(shard,ids){
  const {ctx,models}=rules(),candidate=engine('.'),other=opponent==='checkpoint'?engine(root):null;
  const commit=ctx.commitChosenMove;

  for(const phase of batches){
    const path=filename(phase,shard);
    fs.writeFileSync(path,'');
    for(let i=shard;i<100;i+=16){
      const opening=ids[i%50],side=i<50?'white':'black',moves=[];
      let fen;
      candidate.reset();other?.reset();
      if(!other)ctx.stonefishV67ResetSearch();
      models.plan=g=>candidate.move(g,{phase});
      models.reference=g=>other?other.move(g):ctx.getStonefishV67Move(g);
      ctx.commitChosenMove=(g,m)=>{
        if(!moves.length)fen=g.fen();
        const ourTurn=(g.side===1)===(side==='white');
        const info=ourTurn?candidate.last:other?other.last:ctx.SF67_LAST_SEARCH;
        assert(info&&Number.isFinite(info.nodes));
        if(ourTurn||other){
          assert(!('nodeLimit' in info));
          assert(['forced','mate','verified','verified-tie','cycle-exit'].includes(info.stopReason),String(info.stopReason));
        }
        assert(g.fastMoves().some(r=>r.from===m._raw.from&&r.to===m._raw.to&&r.promotion===m._raw.promotion));
        moves.push([m.from+m.to+(m.promotion||''),info.nodes,info.depth,info.score,info.extensions||0,info.stopReason||null]);
        commit(g,m);
      };
      const keys=i<50?['plan','reference']:['reference','plan'];
      const result=await ctx.playTestGame(...keys,Infinity,opening);
      assert.equal(moves.length,result.metrics.plan.moves+result.metrics.reference.moves);
      const row={phase,opponent,budget,i,side,fen,...result,moves};
      fs.appendFileSync(path,JSON.stringify(row)+'\n');
      console.log(phase,i,result.outcome,moves.length);
    }
  }
}
function report(){
  const ids=openings(),summary=[],starts=new Map();
  for(const phase of batches){
    const games=Array.from({length:16},(_,i)=>read(filename(phase,i)).trim().split('\n').map(x=>JSON.parse(x))).flat();
    assert.equal(games.length,100);
    for(const g of games){
      assert(g.phase===phase&&g.opponent===opponent&&g.budget===budget);
      assert(['white','black','draw'].includes(g.outcome));
      if(!starts.has(g.openingIndex))starts.set(g.openingIndex,g.fen);
      assert.equal(starts.get(g.openingIndex),g.fen);
    }
    const pairs=ids.map(id=>{
      const pair=games.filter(x=>x.openingIndex===id);
      assert.deepEqual(pair.map(x=>x.side).sort(),['black','white']);
      return pair.reduce((n,g)=>n+(g.side===g.outcome?1:g.outcome==='draw'?.5:0),0);
    });
    const score=pairs.reduce((a,b)=>a+b);
    const wins=games.filter(x=>x.side===x.outcome).length,draws=games.filter(x=>x.outcome==='draw').length;
    const margin95=2.01*50*Math.sqrt(pairs.reduce((s,x)=>s+(x-score/50)**2,0)/(50*49));
    summary.push({phase,opponent,budget,wins,draws,losses:100-wins-draws,score,margin95});
  }
  console.table(summary);
  fs.writeFileSync('summary-'+opponent+'.json',JSON.stringify(summary,null,2));
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'    '+JSON.stringify(summary)+'\n');
}
if(!isMainThread)play(workerData.i,workerData.ids).catch(e=>{console.error(e);process.exitCode=1;});
else if(task==='local'){
  const ids=openings();
  for(let i=0;i<16;i++)new Worker(__filename,{workerData:{i,ids}});
}else if(task==='report')report();
else if(task==='play'){
  const i=Number(arg);assert(Number.isInteger(i)&&i>=0&&i<16);
  play(i,openings()).catch(e=>{console.error(e);process.exitCode=1;});
}else throw Error('use local, play <shard>, or report');
