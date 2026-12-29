// Autonomous strategic tournament. Session checkpoints never determine a move.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {Worker,isMainThread,workerData}=require('node:worker_threads');
const read=p=>fs.readFileSync(p,'utf8');
const [task,arg]=process.argv.slice(2);
const seed=Number(process.env.OPENING_START||90001);
const budget=null;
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
  return {ctx,Chess:vm.runInContext('Chess',ctx)};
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
function save(path,state){
  fs.writeFileSync(path+'.tmp',JSON.stringify(state)+'\n');
  fs.renameSync(path+'.tmp',path);
}
function restoreGame(ctx,Chess,active){
  const g=new Chess();ctx.applyVariedOpening(g,active.openingIndex);
  assert.equal(g.fen(),active.fen,'Opening mismatch');
  for(const [m] of active.moves)assert(g.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m.slice(4)||'q'}),'Invalid saved move '+m);
  assert.equal(g.fen(),active.position,'Checkpoint position mismatch');
  return g;
}
function score(rows){
  const wins=rows.filter(g=>g.side===g.outcome).length,draws=rows.filter(g=>g.outcome==='draw').length;
  const losses=rows.length-wins-draws;
  return {games:rows.length,wins,draws,losses,score:rows.length?100*(wins+draws*.5)/rows.length:null};
}
function newActive(ctx,Chess,phase,i,openingIndex){
  const g=new Chess();ctx.applyVariedOpening(g,openingIndex);
  const fen=g.fen();
  return {phase,i,openingIndex,side:i<50?'white':'black',fen,position:fen,moves:[],randomCalls:0,metrics:Object.fromEntries(['plan','reference'].map(k=>[k,{moves:0,thinkMs:0,nativeKernelAvailable:false,compiledMoves:0,fallbackMoves:0}]))};
}
async function play(shard,ids){
  const {ctx,Chess}=rules(),candidate=engine('.'),other=opponent==='checkpoint'?engine(root):null;
  const path=process.env.PLAN_STATE||'plan-state-'+opponent+'-'+shard+'.json';
  const state=fs.existsSync(path)?JSON.parse(read(path)):{version:1,seed,shard,rows:[],active:null};
  assert(state.version===1&&state.seed===seed&&state.shard===shard);
  save(path,state);
  for(const phase of batches){
    for(let i=shard;i<100;i+=16){
      if(state.rows.some(x=>x.opponent===opponent&&x.phase===phase&&x.i===i))continue;
      if(state.active)assert(state.active.opponent===opponent&&state.active.phase===phase&&state.active.i===i,'Unexpected active game');
      const a=state.active||{...newActive(ctx,Chess,phase,i,ids[i%50]),opponent};
      const g=restoreGame(ctx,Chess,a);
      state.active=a;save(path,state);
      candidate.reset();other?.reset();if(!other)ctx.stonefishV67ResetSearch();
      // Restore the per-game random stream as well as the actual board history.
      ctx.resumeRandom=ctx.seededRandom((0xC550000+a.openingIndex*977)>>>0);
      for(let n=0;n<a.randomCalls;n++)ctx.resumeRandom();
      ctx.countedRandom=()=>{a.randomCalls++;return ctx.resumeRandom();};
      vm.runInContext('Math.random=countedRandom',ctx);
      let outcome;
      while(!outcome){
        if(g.in_checkmate()){outcome=g.side===1?'black':'white';break;}
        if(ctx.cheapDrawReached(g)){outcome='draw';break;}
        const ourTurn=(g.side===1)===(a.side==='white'),key=ourTurn?'plan':'reference';
        console.log('SEARCH',opponent,phase,i,'ply',a.moves.length+1,key,'fen',g.fen());
        const start=performance.now();
        const m=await (ourTurn?candidate.move(g,{phase}):other?other.move(g):ctx.getStonefishV67Move(g));
        const elapsed=performance.now()-start;
        if(!m){outcome=g.in_check()?(g.turn()==='w'?'black':'white'):'draw';break;}
        const info=ourTurn?candidate.last:other?other.last:ctx.SF67_LAST_SEARCH;
        assert(info&&Number.isFinite(info.nodes));
        if(ourTurn||other){
          checkSearch(info,g,ourTurn);
        }
        assert(g.fastMoves().some(r=>r.from===m._raw.from&&r.to===m._raw.to&&r.promotion===m._raw.promotion));
        a.metrics[key].moves++;a.metrics[key].thinkMs+=elapsed;
        a.moves.push([m.from+m.to+(m.promotion||''),info.nodes,info.depth,info.score,info.extensions||0,info.stopReason||null,Number(!!info.reuse),info.defences||0,Number(!!info.counterplay),info.extraProbes||0,info.probeNodes||0,info.reopened||0,info.helperNodes||0,info.completedWork||0,Number(!!info.suggestion),info.lines?.length||0,info.verified||0,info.dropRetry||0,Number(info.stopReason==="verified-switch"),info.activityTests||0,Number(!!info.activitySwitch),info.activityNodes||0,info.originalChoice||null]);
        ctx.commitChosenMove(g,m);a.position=g.fen();
        save(path,state);
        console.log('MOVE',opponent,phase,i,a.moves.length,key,m.from+m.to,JSON.stringify({nodes:info.nodes,depth:info.depth,reason:info.stopReason,probeNodes:info.probeNodes,reopened:info.reopened,helperNodes:info.helperNodes,alternatives:info.lines?.length,verified:info.verified,suggestion:info.suggestion,ms:Math.round(elapsed)}));
      }
      assert.equal(a.moves.length,a.metrics.plan.moves+a.metrics.reference.moves);
      const row={phase,opponent,budget,i,side:a.side,fen:a.fen,openingIndex:a.openingIndex,outcome,metrics:a.metrics,plies:g.historyStack.length,moves:a.moves};
      state.rows.push(row);state.active=null;save(path,state);
      console.log('RESULT',phase,i,outcome,a.moves.length,JSON.stringify(score(state.rows.filter(x=>x.opponent===opponent&&x.phase===phase))));
    }
    const rows=state.rows.filter(x=>x.opponent===opponent&&x.phase===phase);
    fs.writeFileSync(filename(phase,shard),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
  }
}
function report(){
  const ids=openings(),summary=[],starts=new Map();
  for(const phase of batches){
    const games=Array.from({length:16},(_,i)=>{
      const p=filename(phase,i);
      return fs.existsSync(p)?read(p).trim().split('\n').filter(Boolean).map(JSON.parse):[];
    }).flat();
    assert.equal(new Set(games.map(g=>g.i)).size,games.length,'Duplicate result');
    for(const g of games){
      assert(g.phase===phase&&g.opponent===opponent&&g.budget===budget);
      assert(['white','black','draw'].includes(g.outcome));
      assert.equal(g.openingIndex,ids[g.i%50]);assert.equal(g.side,g.i<50?'white':'black');
      if(!starts.has(g.openingIndex))starts.set(g.openingIndex,g.fen);
      assert.equal(starts.get(g.openingIndex),g.fen);
    }
    const pairs=ids.map(id=>games.filter(x=>x.openingIndex===id)).filter(p=>p.length===2);
    for(const pair of pairs)assert.deepEqual(pair.map(x=>x.side).sort(),['black','white']);
    const points=pairs.map(pair=>pair.reduce((n,g)=>n+(g.side===g.outcome?1:g.outcome==='draw'?.5:0),0));
    const total=points.reduce((a,b)=>a+b,0);
    const margin95=games.length===100?2.01*50*Math.sqrt(points.reduce((s,x)=>s+(x-total/50)**2,0)/(50*49)):null;
    const perMove=key=>games.length?games.reduce((n,g)=>n+g.metrics[key].thinkMs,0)/games.reduce((n,g)=>n+g.metrics[key].moves,0):null;
    const planMs=perMove('plan'),referenceMs=perMove('reference');
    const early=games.flatMap(g=>g.moves.slice(0,40).filter((_,i)=>i%2===Number(g.side==='black')));
    const median=i=>early.map(m=>m[i]).sort((a,b)=>a-b)[early.length>>1];
    const own=games.flatMap(g=>g.moves.filter((_,i)=>i%2===Number(g.side==='black')));
    const columnSum=k=>own.reduce((s,r)=>s+(r[k]||0),0);
    summary.push({activityTests:columnSum(19),activitySwitches:columnSum(20),activityNodes:columnSum(21),phase,opponent,budget,reused:columnSum(6),defences:columnSum(7),counterplay:columnSum(8),extraProbes:columnSum(9),probeNodes:columnSum(10),reopened:columnSum(11),helperNodes:columnSum(12),completedHelperNodes:columnSum(13),suggestions:columnSum(14),alternatives:columnSum(15),verified:columnSum(16),dropRetries:columnSum(17),switches:columnSum(18),nodesPerSec:Math.round(1000*columnSum(1)/games.reduce((n,g)=>n+g.metrics.plan.thinkMs,0)),earlyMedianDepth:median(2),earlyMedianNodes:median(1),planMs,referenceMs,timeRatio:referenceMs?planMs/referenceMs:null,...score(games),pairedOpenings:pairs.length,recovered:games.filter(g=>g.recoveredFrom).length,complete:games.length===100,margin95});
  }
  for(const x of summary){
    const complete=x.opponent==='v67' && x.games===100 && x.pairedOpenings===50;
    x.accepted=complete && x.wins>=82 && x.referenceMs>0 && x.planMs>0 && x.timeRatio<=6;
    if(complete){
      const base=JSON.parse(read('native/v7/gravity-results.json'));
      const rows=Array.from({length:16},(_,i)=>read(filename(x.phase,i)).trim().split('\n').map(JSON.parse)).flat();
      x.gained=[];x.dropped=[];
      for(const g of rows){
        const b=base[g.i];
        assert(b && b.fen===g.fen && b.side===g.side);
        if(g.outcome===g.side && !b.won)x.gained.push(g.i);
        if(g.outcome!==g.side && b.won)x.dropped.push(g.i);
      }
      x.accepted=x.accepted && !x.dropped.length && x.gained.length>=8;
    }
    console.log('GRAVITY B',JSON.stringify(x));
  }
  console.table(summary);
  fs.writeFileSync('summary-'+opponent+'.json',JSON.stringify(summary,null,2));
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\n### '+opponent+'\n\n'+summary.map(x=>'- Phase '+x.phase+': '+x.games+'/100, '+x.wins+'W '+x.draws+'D '+x.losses+'L, '+(x.score===null?'no score':x.score.toFixed(2)+'%')+' ('+x.recovered+' recovered) '+(x.timeRatio?.toFixed(2)??'unknown')+'x time, targets (82 wins, preserve 74, gain 8, at most 6x time) '+(x.accepted?'met':'unmet')).join('\n')+'\n');
}
if(require.main===module){
  if(!isMainThread)play(workerData.i,workerData.ids).catch(e=>{console.error(e);process.exitCode=1;});
  else if(task==='local'){
    const ids=openings();for(let i=0;i<16;i++)new Worker(__filename,{workerData:{i,ids}});
  }else if(task==='report')report();
  else if(task==='play'){
    const i=Number(arg);assert(Number.isInteger(i)&&i>=0&&i<16);
    play(i,openings()).catch(e=>{console.error(e);process.exitCode=1;});
  }else throw Error('use local, play <shard>, or report');
}
function checkSearch(info,g,ourTurn){
  assert(!('nodeLimit' in info));
  if(ourTurn&&['consensus','verified-tie','verified-counterplay','verified-root','verified-switch'].includes(info.stopReason)){
    assert(info.depth>=14 && info.fullRootDepth===info.depth);
  }
  if(ourTurn && ['verified-root','verified-switch'].includes(info.stopReason)){
    assert.equal(info.lines.length,g.fastMoves().length-1);
    assert.equal(info.completedWork,info.helperNodes);
    assert.equal(info.verified,info.lines.filter(l=>l.lower).length);
    assert.equal(!!info.switched,info.stopReason==='verified-switch');
  }
  assert(['forced','mate','verified','consensus','verified-tie','verified-counterplay','verified-root','verified-switch','cycle-exit'].includes(info.stopReason),String(info.stopReason));
}
module.exports={checkSearch,rules,openings,newActive,restoreGame,save,score};
