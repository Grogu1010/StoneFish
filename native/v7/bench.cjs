'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const v7=process.argv[2]==='report'?{}:require('./index.cjs');
const {buildWorkerBundle}=require('../../worker-assets.cjs');
const ctx=vm.createContext({performance,console,atob});
ctx.self=ctx;
vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
const Chess=vm.runInContext('Chess',ctx);
const models=vm.runInContext('workerModels',ctx);
models.v7=v7.move;
function position(id){
  const g=new Chess();
  ctx.applyVariedOpening(g,id);
  return g;
}
function verify(){
  if(process.argv[3]!==undefined) ctx.StonefishV7Kernel=fs.readFileSync('native/v7/king.wasm').toString('base64');
  const web=ctx.createStonefishV7Engine();
  for(let id=800;id<808;id++){
    const g=position(id),opts={nodes:65536};
    const a=v7.move(g,opts),b=web.getStonefishV7Move(g,opts);
    const signature=(m,s)=>[m.from,m.to,m.promotion,s.score,s.depth,s.nodes];
    assert.deepEqual(signature(a,v7.last),signature(b,web.SF7_LAST_SEARCH));
  }
}
if(process.argv[2]==='verify')verify();

function openings(){
  const seen=new Set(),ids=[];
  const start=Number(process.env.OPENING_START||701);
  assert(Number.isSafeInteger(start)&&start>0&&start<1000000);
  for(let id=start;id<start+250&&ids.length<50;id++){
    const g=position(id),key=g.fen().split(' ').slice(0,4).join(' ');
    if(!seen.has(key)&&!g.game_over()){seen.add(key);ids.push(id);}
  }
  assert.equal(ids.length,50);
  return ids;
}
async function match(shard){
  assert(Number.isInteger(shard)&&shard>=0&&shard<16);
  const ids=openings(),commit=ctx.commitChosenMove;
  const file='games-'+shard+'.jsonl';
  fs.writeFileSync(file,'');
  for(let k=shard;k<100;k+=16){
    const id=ids[k%50],side=k<50?'white':'black';
    const [w,b]=k<50?['v7','v67']:['v67','v7'];
    v7.reset();
    const moves=[],nodes={v7:0,v67:0},depth={v7:0,v67:0};
    let fen;
    ctx.commitChosenMove=(g,m)=>{
      if(!moves.length)fen=g.fen();
      const key=g.side===1?w:b;
      const info=key==='v7'?v7.last:ctx.SF67_LAST_SEARCH;
      assert(info&&Number.isFinite(info.nodes)&&Number.isFinite(info.depth));
      nodes[key]+=info.nodes;
      depth[key]+=info.depth;
      moves.push([m.from+m.to+(m.promotion||''),info.nodes,info.depth,info.score,Math.round(info.ms),info.stopReason,info.rivalFailCount||0,info.replyChecks||0,info.tacticalRoots||0,info.wdl||null,info.armx?.bias||0]);
      if(info.wdl)assert(info.wdl.length===3&&Math.abs(info.wdl.reduce((s,x)=>s+x)-1)<1e-6);
      commit(g,m);
    };
    const result=await ctx.playTestGame(w,b,Infinity,id);
    assert.equal(moves.length,result.metrics.v7.moves+result.metrics.v67.moves);
    const played=moves.filter((_,index)=>index%2===(side==='white'?0:1));
    const row={k,side,fen,nodes,depth,...result,
      tieChoices:played.filter(m=>m[5]==='verified-tie').length,
      tacticalPositions:played.filter(m=>m[8]>0).length,
      learnedPositions:played.filter(m=>m[9]).length,
      adaptivePositions:played.filter(m=>m[10]!==0).length,
      changedLeaders:played.reduce((s,m)=>s+m[6],0),checks:played.reduce((s,m)=>s+m[7],0),
      escapes:played.filter(m=>m[5]==='cycle-exit').length,first:played[0][3],peak:Math.max(...played.map(m=>m[3])),
      last:played.at(-1)[3],capped:played.filter(m=>m[5]==='node-limit').length};
    console.log('Game',JSON.stringify(row));
    fs.appendFileSync(file,JSON.stringify({...row,moves})+'\n');
  }
}
function report(){
  const shards=Array.from({length:16},(_,i)=>i);
  const rows=shards.flatMap(i=>fs.readFileSync('games-'+i+'.jsonl','utf8').trim().split('\n').map(x=>JSON.parse(x)));
  const sum=(xs,f)=>xs.reduce((s,x)=>s+f(x),0);
  assert.equal(rows.length,100);
  assert.equal(new Set(rows.map(x=>x.k)).size,100);
  assert.equal(new Set(rows.map(x=>x.fen.split(' ').slice(0,4).join(' '))).size,50);
  assert(rows.every(x=>['white','black','draw'].includes(x.outcome)));
  const points=x=>x.side===x.outcome?1:x.outcome==='draw'?0.5:0;
  const pairs=openings().map(id=>{
    const pair=rows.filter(x=>x.openingIndex===id);
    assert.deepEqual(pair.map(x=>x.side).sort(),['black','white']);
    assert.equal(pair[0].fen,pair[1].fen);
    return sum(pair,points);
  });
  const score=sum(rows,points);
  const summary={wins:rows.filter(x=>points(x)===1).length,draws:rows.filter(x=>points(x)===0.5).length,
    losses:rows.filter(x=>points(x)===0).length,score,
    margin95:2.01*50*Math.sqrt(sum(pairs,x=>(x-score/50)**2)/(50*49)),
    capped:sum(rows,r=>r.capped)};
  for(const key of ['v7','v67']){
    const moves=sum(rows,x=>x.metrics[key].moves);
    summary[key]={moves,ms:sum(rows,x=>x.metrics[key].thinkMs)/moves,
      nodes:sum(rows,x=>x.nodes[key])/moves,depth:sum(rows,x=>x.depth[key])/moves};
  }
  for(const key of ['tieChoices','tacticalPositions','learnedPositions','adaptivePositions'])summary[key]=sum(rows,r=>r[key]);
  assert(summary.learnedPositions>0&&summary.tacticalPositions>0&&summary.adaptivePositions>0);
  summary.timeRatio=summary.v7.ms/summary.v67.ms;
  summary.workRatio=summary.v7.nodes/summary.v67.nodes;
  summary.changedLeaders=sum(rows,r=>r.changedLeaders);
  summary.checks=sum(rows,r=>r.checks);
  summary.escapes=sum(rows,r=>r.escapes);
  if(process.env.BASELINE_DIR){
    const old=shards.flatMap(i=>fs.readFileSync(process.env.BASELINE_DIR+'/games-'+i+'.jsonl','utf8').trim().split('\n').map(s=>JSON.parse(s)));
    assert.equal(old.length,100);
    const changes=rows.map(row=>{
      const before=old.find(g=>g.openingIndex===row.openingIndex&&g.side===row.side);
      assert.equal(before.fen,row.fen);
      return {id:row.openingIndex,points:points(row)-points(before),wins:Number(points(row)===1)-Number(points(before)===1)};
    });
    const paired=key=>{
      const differences=openings().map(id=>sum(changes.filter(c=>c.id===id),c=>c[key]));
      const delta=sum(differences,x=>x);
      return {delta,margin95:2.01*50*Math.sqrt(sum(differences,x=>(x-delta/50)**2)/(50*49))};
    };
    summary.paired={wins:paired('wins'),score:paired('points'),improved:changes.filter(c=>c.points>0).length,worse:changes.filter(c=>c.points<0).length};
  }
  for(const side of ['white','black']){
    const games=rows.filter(r=>r.side===side);
    summary[side]={wins:games.filter(r=>points(r)===1).length,draws:games.filter(r=>points(r)===0.5).length,losses:games.filter(r=>points(r)===0).length};
  }
  if(process.env.ROUND)fs.writeFileSync('score.json',JSON.stringify({round:Number(process.env.ROUND),seed:Number(process.env.OPENING_START),...summary},null,2));
  console.log('RESULT',JSON.stringify(summary));
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Stonefish v7 vs v6.7\n\n    '+JSON.stringify(summary,null,2).replaceAll('\n','\n    ')+'\n');
}
if(process.argv[2]==='match')match(Number(process.argv[3])).catch(e=>{console.error(e);process.exitCode=1;});
if(process.argv[2]==='report')report();
