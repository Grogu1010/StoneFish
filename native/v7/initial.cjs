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
  const old=ctx.createStonefishV67Engine({wasmB64:fs.readFileSync('native/v7/strength.wasm').toString('base64'),forge:true});
  const rows=[];
  for(let id=800;id<806;id++){
    const g=position(id);
    const test=which=>{
      const native=which==='v7';
      if(native)v7.reset();else old.stonefishV67ResetSearch();
      const options={nodes:65000};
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
  console.log('Native parity passed');
}
if(process.argv[2]==='verify')verify();

// No books or generated opening plies. The two engines see only the
// ordinary initial board. Each pair reverses the colours.
const openings=()=>Array.from({length:50},(_,i)=>i);
const initial=new Chess().fen();
async function match(shard){
  assert(Number.isInteger(shard)&&shard>=0&&shard<16);
  const ids=openings(),commit=ctx.commitChosenMove;
  ctx.applyVariedOpening=(g)=>assert.equal(g.fen(),initial);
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
      moves.push([m.from+m.to+(m.promotion||''),info.nodes,info.depth,info.score,Math.round(info.ms)]);
      commit(g,m);
    };
    const result=await ctx.playTestGame(w,b,Infinity,id);
    assert.equal(moves.length,result.metrics.v7.moves+result.metrics.v67.moves);
    assert.equal(fen,initial);
    const row={k,side,fen,nodes,depth,...result,
      firstScore:moves[side==='white'?0:1]?.[3],lastScore:moves.at(-1)[3]};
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
  assert(rows.every(x=>x.fen===initial));
  const unique=new Set();
  for(const row of rows){
    const g=new Chess(),line=[];
    for(const [uci] of row.moves){
      assert(!g.game_over());
      assert(g.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]}),uci);
      line.push(uci);
    }
    assert(g.game_over());
    assert.equal(row.outcome,g.in_checkmate()?(g.side===1?'black':'white'):'draw');
    unique.add(line.join(' '));
  }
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
    uniqueGames:unique.size, uniqueFirstTenPlies:new Set(rows.map(r=>r.moves.slice(0,10).map(m=>m[0]).join(' '))).size};
  for(const key of ['v7','v67']){
    const moves=sum(rows,x=>x.metrics[key].moves);
    summary[key]={moves,ms:sum(rows,x=>x.metrics[key].thinkMs)/moves,
      nodes:sum(rows,x=>x.nodes[key])/moves,depth:sum(rows,x=>x.depth[key])/moves};
  }
  summary.timeRatio=summary.v7.ms/summary.v67.ms;
  summary.workRatio=summary.v7.nodes/summary.v67.nodes;
  summary.sweep=summary.wins===100;
  summary.byColour=['white','black'].map(side=>{
    const games=rows.filter(g=>g.side===side);
    return {side,w:games.filter(g=>points(g)===1).length,d:games.filter(g=>points(g)===0.5).length,l:games.filter(g=>points(g)===0).length};
  });
  console.log('RESULT',JSON.stringify(summary));
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Initial board only, Stonefish v7 vs v6.7\n\n    '+JSON.stringify(summary,null,2).replaceAll('\n','\n    ')+'\n');
}
if(process.argv[2]==='match')match(Number(process.argv[3])).catch(e=>{console.error(e);process.exitCode=1;});
if(process.argv[2]==='report')report();
