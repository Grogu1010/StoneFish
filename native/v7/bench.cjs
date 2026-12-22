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
  const old=ctx.createStonefishV67Engine();
  const rows=[];
  for(let id=800;id<816;id++){
    const g=position(id);
    const test=which=>{
      const native=which==='v7';
      if(native)v7.reset();else old.stonefishV67ResetSearch();
      const options={nodes:300000};
      const start=performance.now();
      const m=native?v7.move(g,options):old.getStonefishV67Move(g,options);
      const ms=performance.now()-start;
      const {score,depth,nodes}=native?v7.last:old.SF67_LAST_SEARCH;
      return {ms,info:[m.from,m.to,m.promotion,score,depth,nodes]};
    };
    const [a,b]=id%2?[test('v7'),test('v67')]:[test('v67'),test('v7')];
    assert.deepEqual(a.info,b.info);
    assert(a.info[5]>0);
    const result={id,v7:id%2?a.ms:b.ms,v67:id%2?b.ms:a.ms,info:a.info};
    console.log(JSON.stringify(result));
    if(id>=804)rows.push(result);
  }
  const total=k=>rows.reduce((s,r)=>s+r[k],0);
  fs.writeFileSync('speed-'+process.argv[3]+'.json',JSON.stringify(rows));
  console.log('Fixed work',JSON.stringify({speed:total('v67')/total('v7'),ms7:total('v7'),ms67:total('v67')}));
}
if(process.argv[2]==='verify')verify();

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
      moves.push([m.from+m.to+(m.promotion||''),info.nodes,info.depth,info.score,Math.round(info.ms),key==='v7'?info.stopReason:null]);
      commit(g,m);
    };
    const result=await ctx.playTestGame(w,b,Infinity,id);
    assert.equal(moves.length,result.metrics.v7.moves+result.metrics.v67.moves);
    const row={k,side,fen,nodes,depth,...result};
    console.log('Game',JSON.stringify(row));
    fs.appendFileSync(file,JSON.stringify({...row,moves})+'\n');
  }
}
function report(){
  const shards=Array.from({length:16},(_,i)=>i);
  const rows=shards.flatMap(i=>fs.readFileSync('games-'+i+'.jsonl','utf8').trim().split('\n').map(x=>JSON.parse(x)));
  const timings=shards.map(i=>JSON.parse(fs.readFileSync('speed-'+i+'.json','utf8')));
  const sum=(xs,f)=>xs.reduce((s,x)=>s+f(x),0);
  const speed=xs=>sum(xs,x=>x.v67)/sum(xs,x=>x.v7);
  for(const t of timings)assert.equal(t.length,12);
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
    speed:speed(timings.flat()),runnerSpeeds:timings.map(speed)};
  for(const key of ['v7','v67']){
    const moves=sum(rows,x=>x.metrics[key].moves);
    summary[key]={moves,ms:sum(rows,x=>x.metrics[key].thinkMs)/moves,
      nodes:sum(rows,x=>x.nodes[key])/moves,depth:sum(rows,x=>x.depth[key])/moves};
  }
  summary.timeRatio=summary.v7.ms/summary.v67.ms;
  summary.workRatio=summary.v7.nodes/summary.v67.nodes;
  summary.exits={};
  for(const row of rows)for(const move of row.moves)if(move[5])
    summary.exits[move[5]]=(summary.exits[move[5]]||0)+1;
  assert.equal(Object.values(summary.exits).reduce((a,b)=>a+b,0),summary.v7.moves);
  console.log('RESULT',JSON.stringify(summary));
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Stonefish v7 vs v6.7\n\n    '+JSON.stringify(summary,null,2).replaceAll('\n','\n    ')+'\n');
}
if(process.argv[2]==='match')match(Number(process.argv[3])).catch(e=>{console.error(e);process.exitCode=1;});
if(process.argv[2]==='report')report();
