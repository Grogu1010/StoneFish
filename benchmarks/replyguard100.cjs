const fs=require('node:fs'), vm=require('node:vm');
const c=vm.createContext({atob,Buffer,console,performance,postMessage(){}});
c.self=c;
c.importScripts=()=>vm.runInContext(require('../worker-assets.cjs').buildWorkerBundle('test-worker.js'),c);
vm.runInContext(fs.readFileSync('diagnostic-worker.js','utf8'),c);
async function run(){
 const shard=Number(process.argv[2]);
 for(let i=0;i<10;i++){
  const openingIndex=50+shard*5+Math.floor(i/2), jobId=shard*10+i+1;
  const swap=(i+openingIndex)%2;
  const g=await c.diagnose({jobId,openingIndex,whiteModelKey:swap?'v65':'v66',blackModelKey:swap?'v66':'v65',varied:true,maxPlies:1000,reviewNodes:65536});
  fs.writeFileSync('game-'+jobId+'.json',JSON.stringify(g));
  console.log(jobId,g.white,g.result,g.reason,g.moves.length);
 }
}
function report(){
 let wins=0,losses=0,draws=0,unfinished=0;
 const times={v65:[],v66:[]};
 for(let i=1;i<=100;i++){
  const g=JSON.parse(fs.readFileSync('game-'+i+'.json'));
  if(g.result==='*') unfinished++;
  else if(g.result==='1/2-1/2') draws++;
  else if((g.result==='1-0'?g.white:g.black)==='v66') wins++;
  else losses++;
  for(const m of g.moves)times[m.model].push(m.ms);
 }
 const lines=['## v6.6 against v6.5',wins+' wins, '+draws+' draws, '+losses+' losses, '+unfinished+' unfinished from v6.6’s perspective.',''];
 for(const [key,t] of Object.entries(times)){
  t.sort((a,b)=>a-b);
  lines.push('- '+key+' over '+t.length+' moves averaged '+(t.reduce((a,b)=>a+b,0)/t.length).toFixed(1)+' ms, median '+t[Math.floor(t.length/2)]+' ms, 95th percentile '+t[Math.floor(t.length*.95)]+' ms.');
 }
 console.log(lines.join('\n'));
 fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
}
function review(){
 const probes=[{"id":4,"original":"c4c5","line":["g1f3","d7d5","f3g5","c8g4","b1c3","e7e6","d2d3","b8c6","c1f4","e6e5","f4d2","h7h6","g5f3","g8f6","e2e3","f8e7","f1e2","e8g8","e1g1","d8d7","e3e4","d5d4","c3d5","f6d5","e4d5","d7d5","f3e5","g4e2","e5c6","d5c6","d1e2","c6c2","f1c1","c2b2","c1b1","b2a3","b1b3","a3d6","b3b7","d6c6","a1b1","e7c5","b7b3","a8e8","e2d1","e8e6","d2f4","f8e8","b3b8","c5b6","b8e8","e6e8","b1c1","c6d7","h2h4","c7c5","g2g3","b6a5","f4d2","a5b4","d2b4","c5b4","c1c5","d7d6","c5a5","a7a6","d1f3","d6b6","a5d5","a6a5","g1g2","b6a7","d5b5","e8b8","f3c6","b8b5","c6e8","g8h7","e8b5","g7g6","h4h5","a7a8","g2g1","a8d8","b5c5","h7g8","h5g6","f7g6","c5c6","g8g7","c6b7","g7h8","b7a6","h8h7","a6b7","h7h8","b7a6","h8g7","a6b7","g7g8","b7c6","d8g5","c6c4","g8f8","c4d4","h6h5","d4d6","f8f7","d6c7","f7g8","c7c4","g8g7","d3d4","h5h4"]},{"id":38,"original":"a7a5","line":["b1c3","d7d5","d2d4","c8f5","d1d2","d8d7","g1f3","g8f6","d2g5","b8c6","c1f4","f6e4","c3e4","d5e4","f3h4","c6d4","e1c1","e8c8","c1b1","f7f6","g5f5","d4f5","d1d7","d8d7","h4f5","e7e6","f5g3","d7d1","f4c1","e4e3","c2c3","f8c5","b2b4","c5b6","b1c2","d1c1","c2c1","e3f2","e2e4","h8d8","f1c4","e6e5","c1c2"]},{"id":49,"original":"d3f1","line":["e2e4","g8f6","d1f3","b8c6","f1b5","c6d4","f3c3","e7e5","b5d3","f8d6","g1e2","c7c5","e2d4","c5d4","c3b3","e8g8","e1g1","d6c5","c2c3","d7d6","b3c2","c8e6","b2b4","c5b6","c1b2","a8c8","b1a3","f6h5","c2d1","h5f4","d1f3","d4c3","d2c3","d8g5","c3c4","h7h5","g2g3","g5g6","c4c5","d6c5","a3c4","f4h3","g1g2","e6c4","d3c4","c5b4","c4b3","h3g5","f3f5","g6f5","e4f5","b6d4","b2d4","e5d4","f1e1","c8c7","e1e5","f8d8","a1e1","g8f8","b3a4","c7c8","h2h4","f7f6","e5e7","g5f7","e7b7","d4d3","b7b4","a7a6","e1e6","f7d6","a4d1","d3d2","b4b2","d6c4","b2b7","c4d6","b7b2","d6f5","e6a6","c8b8","b2b6","b8b6","a6b6","d8d5","a2a4","f5e7","g2f3","e7f5","f3e4","d5a5","b6b2","f5d6","e4d4","d6f5","d4c3","f5d6","c3d4","f8e7","b2d2","g7g5","d2e2","e7d7","d1c2","g5h4","g3h4","a5a7","d4c3","a7c7","c3b2","c7c4","a4a5","c4h4","a5a6","d6b5","b2c1","h4d4","c2d1","d4c4","c1d2","h5h4","e2e3","c4d4","d2e1","d4b4","d1e2","b4b1","e1d2","b1b2","d2c1","b2b4","e2f1","d7d6","e3d3","d6e6","d3h3","e6d6","h3f3","d6e7","f3d3","f6f5","d3h3","b5a7","f2f3","a7c8","f1d3","e7f6","h3h1","b4a4","c1c2","f6e5","c2b2","c8b6","b2b3","a4f4","d3e2","f4d4","b3c2","d4a4","c2b3","a4d4","b3c2","d4a4","e2b5","a4a5","b5d3","a5a4","c2b3","a4f4","b3c2","f4a4","h1h3","a4b4","c2d2","e5f6","h3h1","f6g5","d2c2","b6d5","h1g1","g5f4","g1g7","h4h3","g7h7","f4g3"]},{"id":86,"original":"e6f5","line":["e2e4","e7e5","d1h5","d8e7","h5h3","g8f6","b1c3","b8c6","f1b5","c6d4","b5a4","c7c6","h3g3","b7b5","a4b3","b5b4","d2d3","d7d5","c3e2","d4b3","a2b3","d5e4","c1g5","e7c5","c2c4","e4d3","g3d3","c8e6","e2g3","f6g4","g3e4","c5d4","d3d4","e5d4","g1f3","h7h6","g5d2","d4d3","h2h3","g4f6","e4f6","g7f6","e1g1","h8g8","g1h1","a7a5","f1d1","a5a4","d2c1"]}];
 const Chess=vm.runInContext('Chess',c);
 const reviewer=c.createStonefishV65Engine();
 for(const {id,original,line} of probes){
  const game=new Chess();
  const play=m=>{if(!game.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]||'q'}))throw Error(m)};
  line.forEach(play);
  game.armxObservationStartPly=10;
  const row={id,original,choices:{},replyScores:{}};
  for(const version of ['65','66']){
   const engine=c['createStonefishV'+version+'Engine']();
   const m=engine['getStonefishV'+version+'Move'](game);
   const {depth,ms,race}=engine['SF'+version+'_LAST_SEARCH'];
   row.choices[version]={move:c.uci(m),depth,ms,race};
  }
  for(const move of new Set([original,row.choices[65].move,row.choices[66].move])){
   play(move);
   reviewer.getStonefishV65Move(game,{nodes:6000000});
   row.replyScores[move]=-reviewer.SF65_LAST_SEARCH.score;
   game.undo();
  }
  console.log('Probe',JSON.stringify(row));
 }
}
if(process.argv[2]==='review') review();
else if(process.argv[2]==='report') report(); else run().catch(e=>{console.error(e);process.exitCode=1});
