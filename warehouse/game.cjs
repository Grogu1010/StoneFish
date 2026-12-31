// Autonomous strategic tournament. Session checkpoints never determine a move.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {Worker,isMainThread,workerData}=require('node:worker_threads');
const read=p=>fs.readFileSync(p,'utf8');
const [task,arg]=process.argv.slice(2);
const job=JSON.parse(read(arg)), seed=job.seed;
const budget=null;
const opponent=job.opponent, root=job.root, batches=[6];
const trace=[], cuts=[];
let active, resumePrior;
function rules(){
  const ctx=vm.createContext({console,atob,performance});
  const worker=read('test-worker.js');
  const inputs=['StonefishChess.js',...['1','2','3','4','4_5','5','6_7'].map(n=>'models/v'+n+'.js')];
  for(const f of inputs)vm.runInContext(read(f),ctx,{filename:f});
  vm.runInContext('const workerModels={};\n'+worker.slice(worker.indexOf('function seededRandom'),worker.indexOf('self.onmessage')),ctx);
  return {ctx,Chess:vm.runInContext('Chess',ctx)};
}
function engine(dir){
  const native=require(require('node:path').resolve(dir,'native/v7/index.cjs'));
  if(dir!=='.')return native.create(null,()=>({}));
  const {sample,match,policy}=require('../native/v7/rule-policy.cjs');
  const model=require(job.model), review=policy(model);
  return native.create(null,o=>{
    // Only the first resumed decision lacks the previous policy sample.
    if(resumePrior && active.moves.length===resumePrior.ply) o={...o,prior:resumePrior.prior};
    const mark=()=>cuts.push({ply:active.moves.length,prior:o.prior||null,randomCalls:active.randomCalls});
    if(o.depth>=4){
      const m=o.rows.find(r=>r.word===o.best).plan.m;
      const {f}=sample(o.game,m,o.score,o.prior);
      if(f && match(model.rules,f)<0){mark();trace.push(f);}
    }
    const result=review(o);
    if(model.mode==='hard' && result.info?.changed){
      const m=o.rows.find(r=>r.word===result.info.word).plan.m;
      const {f}=sample(o.game,m,result.info.value,o.prior);
      if(f){mark();trace.push(f);}
    }
    return result;
  });
}
function openings(){
  const {ctx,Chess}=rules(),seen=new Set(),ids=[];
  for(let id=seed;id<seed+job.games*10&&ids.length<job.games/2;id++){
    const g=new Chess();ctx.applyVariedOpening(g,id);
    const fen=g.fen().split(' ').slice(0,4).join(' ');
    if(g.game_over()||seen.has(fen))continue;
    ids.push(id);seen.add(fen);
  }
  assert.equal(ids.length,job.games/2);return ids;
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
  return {phase,i,openingIndex,side:i<job.games/2?'white':'black',fen,position:fen,moves:[],randomCalls:0,metrics:Object.fromEntries(['plan','reference'].map(k=>[k,{moves:0,thinkMs:0,nativeKernelAvailable:false,compiledMoves:0,fallbackMoves:0}]))};
}
async function play(shard,ids){
  const {ctx,Chess}=rules(),candidate=engine('.'),other=opponent==='Gravity I'?engine(root):null;
  const state={rows:[]};
  for(const phase of batches){
    for(const i of [shard]){
      if(state.rows.some(x=>x.opponent===opponent&&x.phase===phase&&x.i===i))continue;
      if(state.active)assert(state.active.opponent===opponent&&state.active.phase===phase&&state.active.i===i,'Unexpected active game');
      const a=state.active||{...newActive(ctx,Chess,phase,i,ids[i%(job.games/2)]),opponent};
      const g=restoreGame(ctx,Chess,a);
      active=state.active=a;
      if(job.prefix){
        const p=job.prefix;
        assert(other && p.i===i && p.side===a.side && p.fen===a.fen && p.openingIndex===a.openingIndex);
        assert(p.ply===p.moves.length && p.ply>0 && p.cuts.length===p.trace.length);
        for(const entry of p.moves){
          const u=entry[0], key=(g.side===1)===(a.side==='white')?'plan':'reference';
          assert(!g.game_over());
          assert(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u.slice(4)||'q'}));
          a.metrics[key].moves++;
          a.moves.push(entry);
        }
        assert(!g.game_over() && (g.side===1)===(a.side==='white'));
        a.position=g.fen();a.randomCalls=p.randomCalls;
        trace.push(...p.trace);cuts.push(...p.cuts);resumePrior=p;
      }
      candidate.reset();other?.reset();if(!other)ctx.stonefishV67ResetSearch();
      // Restore the per-game random stream as well as the actual board history.
      ctx.resumeRandom=ctx.seededRandom((0xC550000+a.openingIndex*977)>>>0);
      for(let n=0;n<a.randomCalls;n++)ctx.resumeRandom();
      ctx.countedRandom=()=>{a.randomCalls++;return ctx.resumeRandom();};
      vm.runInContext('Math.random=countedRandom',ctx);
      let outcome;
      while(!outcome){
        if(g.in_checkmate()){outcome=g.side===1?'black':'white';break;}
        if(g.in_draw()){outcome='draw';break;}
        const ourTurn=(g.side===1)===(a.side==='white'),key=ourTurn?'plan':'reference';
        const start=performance.now();
        const m=await (ourTurn?candidate.move(g,{phase}):other?other.move(g,{phase}):ctx.getStonefishV67Move(g));
        const elapsed=performance.now()-start;
        assert(m,'Missing move in nonterminal position '+g.fen());
        const info=ourTurn?candidate.last:other?other.last:ctx.SF67_LAST_SEARCH;
        assert(info&&Number.isFinite(info.nodes));
        if(ourTurn||other){
          checkSearch(info,g,ourTurn);
        }
        assert(g.fastMoves().some(r=>r.from===m._raw.from&&r.to===m._raw.to&&r.promotion===m._raw.promotion));
        a.metrics[key].moves++;a.metrics[key].thinkMs+=elapsed;
        a.moves.push([m.from+m.to+(m.promotion||''),info.nodes,info.depth,info.score,info.extensions||0,info.stopReason||null,Number(!!info.reuse),info.defences||0,Number(!!info.counterplay),info.extraProbes||0,info.probeNodes||0,info.reopened||0,info.helperNodes||0,info.completedWork||0,Number(!!info.suggestion),info.lines?.length||0,info.verified||0,info.dropRetry||0,Number(info.stopReason==="verified-switch"),info.ultra||null]);
        ctx.commitChosenMove(g,m);a.position=g.fen();
        
        if(info.ultra)console.log('GRAVITY ULTRA II',i,a.moves.length,JSON.stringify(info.ultra));
        if(process.send)process.send({ply:a.moves.length});
      }
      assert.equal(a.moves.length,a.metrics.plan.moves+a.metrics.reference.moves);
      const row={phase,opponent,budget,i,side:a.side,fen:a.fen,openingIndex:a.openingIndex,outcome,metrics:a.metrics,plies:g.historyStack.length,moves:a.moves};
      state.rows.push(row);state.active=null;
      console.log('RESULT',phase,i,outcome,a.moves.length,JSON.stringify(score(state.rows.filter(x=>x.opponent===opponent&&x.phase===phase))));
    }
    fs.writeFileSync(arg+'.result',JSON.stringify({...state.rows[0],trace,cuts,skipped:job.prefix?.ply||0}));
  }
}
play(job.i,openings()).catch(e=>{console.error(e);process.exitCode=1});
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
  if (info.ultra) {
    const u=info.ultra;
    assert.equal(u.changed,info.stopReason==='ultra-switch');
    assert(u.nodes>=0 && u.nodes<=info.nodes && u.screened<=u.fresh && u.verified<=u.screened);
    if(u.changed)assert(u.word!==u.original && u.value===info.score && u.verified>0);
  }
  assert(['ultra-switch','forced','mate','verified','consensus','verified-tie','verified-counterplay','verified-root','verified-switch','cycle-exit'].includes(info.stopReason),String(info.stopReason));
}

