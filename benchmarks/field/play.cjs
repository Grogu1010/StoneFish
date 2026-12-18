'use strict';
const fs=require('node:fs'),vm=require('node:vm'),zlib=require('node:zlib');
const bundle=require('../../worker-assets.cjs').buildWorkerBundle('test-worker.js');
function context(){
 const c=vm.createContext({atob,Buffer,console,performance,postMessage(){}});
 c.self=c;
 c.importScripts=()=>vm.runInContext(bundle,c);
 vm.runInContext(fs.readFileSync('diagnostic-worker.js','utf8'),c);
 return c;
}
const arg=process.argv[2];
if(arg==='schedule'){
 const c=context(),seen=new Set();
 function make(from){
  const schedule=[];
  for(let openingIndex=from;schedule.length<50;openingIndex++){
   if(openingIndex>=from+500)throw Error('Not enough distinct starts');
   c.index=openingIndex;
   const fen=vm.runInContext('(()=>{const b=new Chess();applyVariedOpening(b,index);return b.fen()})()',c);
   const key=fen.split(' ').slice(0,4).join(' ');
   if(seen.has(key))continue;
   seen.add(key);schedule.push({openingIndex,fen});
  }
  return schedule;
 }
 const schedule={test:make(3300),confirm:make(4400)};
 fs.writeFileSync('field/schedule.json',JSON.stringify(schedule,null,2));
 console.log('Verified unique opening boards',seen.size);
}else{
 const slot=Number(process.argv[3]),phase=process.argv[4]||'test';
 const ids=arg.split(',').map(Number);
 const schedule=require('../../field/schedule.json')[phase];
 const models=require('../../field/models.json');
 if(!Number.isInteger(slot)||slot<0||slot>=16||!schedule)throw Error('Bad job');
 fs.mkdirSync('played',{recursive:true});
 async function play(id,offset){
  const c=context();
  vm.runInContext(fs.readFileSync('field/'+id+'.js','utf8'),c);
  const name=models[id-1].name;
  const start=(slot+offset*3)%16;
  for(let pair=start;pair<50;pair+=16){
   const {openingIndex,fen}=schedule[pair];
   for(let i=0;i<2;i++){
    const swap=(i+pair)%2,jobId=pair*2+i+1;
    const g=await c.diagnose({jobId,openingIndex,whiteModelKey:swap?'v66':'v67',blackModelKey:swap?'v67':'v66',varied:true,maxPlies:1000});
    if(g.startFen!==fen||g.white!==(swap?'v66':'v67'))throw Error('Schedule mismatch');
    const times=['v66','v67'].map(key=>{
     const moves=g.moves.filter(m=>m.model===key);
     if(moves.some(m=>!Number.isFinite(m.ms)||m.ms<0))throw Error('Bad time');
     return [moves.length,Math.round(moves.reduce((s,m)=>s+m.ms,0)*100)];
    });
    const row={id,name,phase,jobId,openingIndex,fen,white:g.white,result:g.result,reason:g.reason,times};
    console.log('Played',JSON.stringify([id,jobId,g.white,g.result,times]));
    fs.appendFileSync('played/slot-'+slot+'.jsonl',JSON.stringify(row)+'\n');
    fs.writeFileSync('played/'+id+'-'+jobId+'.json.gz',zlib.gzipSync(JSON.stringify(g),{level:2}));
   }
  }
 }
 (async()=>{for(const [i,id] of ids.entries())await play(id,i)})().catch(e=>{console.error(e);process.exitCode=1});
}
