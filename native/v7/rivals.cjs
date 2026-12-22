'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const v7=process.argv[2]==='report'?{}:require('./index.cjs');
const {buildWorkerBundle}=require('../../worker-assets.cjs');
const ctx=vm.createContext({performance,console,atob});
ctx.self=ctx;
vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
const Chess=vm.runInContext('Chess',ctx);
const models=vm.runInContext('workerModels',ctx);
const baseline=process.argv[2]==='report'?{}:require('../../baseline/native/v7/index.cjs');
models.v7=v7.move;
models.baseline=baseline.move;
function position(id){
  const g=new Chess();
  ctx.applyVariedOpening(g,id);
  return g;
}
function openings(){
  const seen=new Set(),ids=[];
  for(let id=701;id<950&&ids.length<50;id++){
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
    const [w,b]=k<50?['v7','baseline']:['baseline','v7'];
    v7.reset(); baseline.reset();
    const moves=[],nodes={v7:0,baseline:0},depth={v7:0,baseline:0};
    let fen;
    ctx.commitChosenMove=(g,m)=>{
      if(!moves.length)fen=g.fen();
      const key=g.side===1?w:b;
      const info=key==='v7'?v7.last:baseline.last;
      assert(info&&Number.isFinite(info.nodes)&&Number.isFinite(info.depth));
      nodes[key]+=info.nodes;
      depth[key]+=info.depth;
      moves.push([m.from+m.to+(m.promotion||''),info.nodes,info.depth,info.score,Math.round(info.ms),info.stopReason,info.rivalFailCount,!!info.armx?.tactical,!!info.armx?.threatened,!!info.armx?.trading]);
      commit(g,m);
    };
    const result=await ctx.playTestGame(w,b,Infinity,id);
    assert.equal(moves.length,result.metrics.v7.moves+result.metrics.baseline.moves);
    const row={k,side,fen,nodes,depth,...result};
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
    challenged:0,exits:{},tactical:0,threatened:0,trading:0};
  for(const key of ['v7','baseline']){
    const moves=sum(rows,x=>x.metrics[key].moves);
    summary[key]={moves,ms:sum(rows,x=>x.metrics[key].thinkMs)/moves,
      nodes:sum(rows,x=>x.nodes[key])/moves,depth:sum(rows,x=>x.depth[key])/moves};
  }
  for(const row of rows)for(let i=row.side==='white'?0:1;i<row.moves.length;i+=2){
    const [, , , , ,exit,count,tactical,threatened,trading]=row.moves[i];
    if(tactical)summary.tactical++;
    if(threatened)summary.threatened++;
    if(trading)summary.trading++;
    summary.exits[exit]=(summary.exits[exit]||0)+1;
    if(count>0)summary.challenged++;
  }
  summary.timeRatio=summary.v7.ms/summary.baseline.ms;
  summary.workRatio=summary.v7.nodes/summary.baseline.nodes;
  console.log('RESULT',JSON.stringify(summary));
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Rival verification vs Dev v7\n\n    '+JSON.stringify(summary,null,2).replaceAll('\n','\n    ')+'\n');
}
if(process.argv[2]==='match')match(Number(process.argv[3])).catch(e=>{console.error(e);process.exitCode=1;});
if(process.argv[2]==='report')report();
