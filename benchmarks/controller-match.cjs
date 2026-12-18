const fs=require('node:fs'), vm=require('node:vm');
const c=vm.createContext({atob,Buffer,console,performance,postMessage(){}});
c.self=c;
c.importScripts=()=>vm.runInContext(require('../worker-assets.cjs').buildWorkerBundle('test-worker.js'),c);
vm.runInContext(fs.readFileSync('diagnostic-worker.js','utf8'),c);
if(process.argv[2]!=='report'){
// Both players use Diagonal's identical engine and evaluation in separate
// contexts. Only the 1.6 side loads the new root planner.
const src=fs.readFileSync('v6_7.js','utf8');
const begin=src.indexOf('(function initStonefishV67(');
if(begin<1)throw Error('No embedded engine');
const controls=vm.createContext({atob,Buffer,console,performance});
for(const f of ['ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),controls);
vm.runInContext(src.slice(begin),controls);
vm.runInContext(src,c);
if(controls.ARMX_1_6||!controls.ARMX_1_5_ULTRA||!c.ARMX_1_6)throw Error('Planner isolation failed');
c.createStonefishV66Engine=()=>{
 const e=controls.createStonefishV67Engine();
 return {getStonefishV66Move:(g,o)=>e.getStonefishV67Move(g,o),
  get SF66_LAST_SEARCH(){return e.SF67_LAST_SEARCH},
  stonefishV66ResetSearch:()=>e.stonefishV67ResetSearch()};
};
}
const schedule=JSON.parse(fs.readFileSync('field/schedule.json')).test;
async function run(){
 const shard=Number(process.argv[2]);
 for(let pair=shard;pair<50;pair+=16)for(let i=0;i<2;i++){
  const openingIndex=schedule[pair].openingIndex, jobId=pair*2+i+1;
  const swap=(i+pair)%2;
  const g=await c.diagnose({jobId,openingIndex,whiteModelKey:swap?'v66':'v67',blackModelKey:swap?'v67':'v66',varied:true,maxPlies:1000});
  for(const m of g.moves)if(m.legalMoves>1&&m.search.armxVersion!==(m.model==='v67'?'1.6':'1.5-ultra'))throw Error('Controller mix-up');
  g.players={v66:'Diagonal ARMX 1.5',v67:'Diagonal ARMX 1.6'};
  fs.writeFileSync('game-'+jobId+'.json',JSON.stringify(g));
  const stats=['v66','v67'].map(key=>{
    const moves=g.moves.filter(m=>m.model===key);
    return [moves.length,Math.round(moves.reduce((sum,m)=>sum+m.ms,0))];
  });
  console.log('Game',JSON.stringify([jobId,g.white,g.result,g.reason,stats]));
 }
}
function report(){
 let wins=0,losses=0,draws=0,unfinished=0;
 const pairs=new Map(); let checks=0,verified=0;
 const times={v66:[],v67:[]};
 for(let i=1;i<=100;i++){
  const g=JSON.parse(fs.readFileSync('game-'+i+'.json'));
  const pair=pairs.get(g.openingIndex)||[];
  pair.push(g);
  pairs.set(g.openingIndex,pair);
  if(g.jobId!==i||g.openingIndex!==schedule[(i-1)>>1].openingIndex||g.startFen!==schedule[(i-1)>>1].fen||g.white!==(((i-1)%2+((i-1)>>1))%2?'v66':'v67')||
   !['1-0','0-1','1/2-1/2','*'].includes(g.result)||!['v66','v67'].includes(g.white)||
   !['v66','v67'].includes(g.black)||g.white===g.black)throw Error('Invalid game '+i);
  if(g.result==='*') unfinished++;
  else if(g.result==='1/2-1/2') draws++;
  else if((g.result==='1-0'?g.white:g.black)==='v67') wins++;
  else losses++;
  for(const m of g.moves){
   if(!Number.isFinite(m.ms)||m.ms<0)throw Error('Invalid timing');
   times[m.model].push(m.ms);
   if(m.model==='v67' && m.search?.rootInCheck){checks++;if(m.search.verifiedEvasion)verified++}
  }
 }
 const lines=['## Diagonal ARMX 1.6 against Diagonal ARMX 1.5',wins+' wins, '+draws+' draws, '+losses+' losses, '+unfinished+' unfinished from ARMX 1.6’s perspective.',''];
 for(const [key,t] of Object.entries(times)){
  t.sort((a,b)=>a-b);
  lines.push('- '+(key==='v67'?'ARMX 1.6':'ARMX 1.5')+' over '+t.length+' moves averaged '+(t.reduce((a,b)=>a+b,0)/t.length).toFixed(1)+' ms, median '+t[Math.floor(t.length/2)]+' ms, 95th percentile '+t[Math.floor(t.length*.95)]+' ms.');
 }
 const mean=t=>t.reduce((a,b)=>a+b,0)/t.length;
 const speed=mean(times.v66)/mean(times.v67);
 const groups={close:[0,0,0],uneven:[0,0,0],unknown:[0,0,0]};
 const split={won:0,tied:0,lost:0,incomplete:0};
 if(pairs.size!==50)throw Error('Missing pair');
 for(const pair of pairs.values()){
  if(pair.length!==2||pair[0].white===pair[1].white||pair[0].startFen!==pair[1].startFen)throw Error('Bad pair');
  if(pair.some(g=>g.result==='*')){split.incomplete++;continue}
  const score=pair.reduce((s,g)=>s+(g.result==='1/2-1/2'?0.5:Number((g.result==='1-0')===(g.white==='v67'))),0);
  // Both engines see the same starting board as White. Stratification
  // is descriptive only; the match target always includes every game.
  const scores=pair.map(g=>g.moves[0]?.search?.score);
  const group=scores.some(s=>!Number.isFinite(s))?'unknown':
    scores.every(s=>Math.abs(s)<150)?'close':'uneven';
  for(const g of pair)groups[group][g.result==='1/2-1/2'?1:(g.result==='1-0')===(g.white==='v67')?0:2]++;
  split[score>1?'won':score<1?'lost':'tied']++;
 }
 lines.push('Starting position W/D/L by evaluation group '+JSON.stringify(groups),'Verified evasions '+verified+' of '+checks,'Paired results '+JSON.stringify(split),'Speed '+speed.toFixed(3)+'x',
  'Match points: '+(wins+draws/2)+'/100',
  'At least 50 points: '+(!unfinished && wins>=losses));
 console.log(lines.join('\n'));
 fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
}
if(process.argv[2]==='report') report(); else run().catch(e=>{console.error(e);process.exitCode=1});
