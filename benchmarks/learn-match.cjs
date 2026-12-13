const fs=require('node:fs'), vm=require('node:vm');
const c=vm.createContext({atob,Buffer,console,performance,postMessage(){}});
c.self=c;
c.importScripts=()=>vm.runInContext(require('../worker-assets.cjs').buildWorkerBundle('test-worker.js'),c);
vm.runInContext(fs.readFileSync('diagnostic-worker.js','utf8'),c);
async function run(){
 const shard=Number(process.argv[2]);
 for(let i=0;i<10;i++){
  const openingIndex=150+shard*5+Math.floor(i/2), jobId=shard*10+i+1;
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
if(process.argv[2]==='report') report(); else run().catch(e=>{console.error(e);process.exitCode=1});
