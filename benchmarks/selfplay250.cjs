const fs=require('node:fs'),vm=require('node:vm');
const config={a:'v66',b:'v66',workers:16,count:100,start:250,varied:true,maxPlies:1000,scoreSource:'live-players'};
async function play(slot){
 const ctx=vm.createContext({Buffer,atob,console,performance,postMessage(){}});
 ctx.self=ctx;
 ctx.importScripts=()=>vm.runInContext(require('../worker-assets.cjs').buildWorkerBundle('test-worker.js'),ctx);
 vm.runInContext(fs.readFileSync('diagnostic-worker.js','utf8'),ctx);
 for(let i=slot;i<config.count;i+=config.workers){
  const g=await ctx.diagnose({jobId:i+1,whiteModelKey:config.a,blackModelKey:config.b,openingIndex:config.start+i,varied:true,maxPlies:config.maxPlies});
  fs.writeFileSync('game-'+g.jobId+'.json',JSON.stringify(g));
  console.log(g.jobId,g.openingIndex,g.result,g.reason,g.moves.length);
 }
}
function report(){
 const games=Array.from({length:config.count},(_,i)=>JSON.parse(fs.readFileSync('game-'+(i+1)+'.json')));
 const outcomes={},reasons={},drops=[];
 let total=0,count=0;
 for(const [i,g] of games.entries()){
  if(g.jobId!==i+1||g.openingIndex!==config.start+i||g.white!=='v66'||g.black!=='v66'||g.scoreSource!==config.scoreSource)throw Error('Unexpected game '+g.jobId);
  outcomes[g.result]=(outcomes[g.result]||0)+1;
  reasons[g.reason]=(reasons[g.reason]||0)+1;
  for(const m of g.moves){
   count++;total+=m.ms;
   if(m.loss>=100&&m.nextTurnLoss>=100)drops.push({game:g.jobId,ply:m.ply,move:m.move,fen:m.fen,loss:m.loss,nextTurnLoss:m.nextTurnLoss});
  }
 }
 const summary={outcomes,reasons,moves:count,meanMs:total/count,distinctStarts:new Set(games.map(g=>g.startFen)).size,confirmedByNextEstimate:drops.length};
 fs.writeFileSync('selfplay-v66.json',JSON.stringify({format:'stonefish-diagnostics-v2',config,games,summary,drops}));
 fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## v6.6 self-play\n\n'+JSON.stringify(summary)+'\n');
 console.log(summary);
}
if(process.argv[2]==='report')report();else play(Number(process.argv[2])).catch(e=>{console.error(e);process.exitCode=1});
