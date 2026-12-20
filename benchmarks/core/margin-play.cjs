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
const slot=Number(process.argv[2]);
const phase='test';
const ids=Array.from({length:3},(_,i)=>1+(i+slot)%3);
 const checkpoint=Number(process.argv[4]);
 if(Number.isInteger(checkpoint)){
  if(checkpoint<0||checkpoint>=ids.length)throw Error('Invalid checkpoint');
  ids.splice(0,ids.length,ids[checkpoint]);
 }
 const schedule=require('../../field/schedule.json')[phase];
 const models=require('../../field/models.json');
 if(!Number.isInteger(slot)||slot<0||slot>=16||!schedule)throw Error('Bad job');
 fs.mkdirSync('played',{recursive:true});
 async function play(id,offset){
  const c=context();
  vm.runInContext(fs.readFileSync('field/'+id+'.js','utf8'),c);
  const name=models[id-1].name;
  let half=0,ours=0,theirs=0,om=0,tm=0;
  const start=slot+16*Number(process.argv[3]);
  for(let pair=start;pair<schedule.length && (Number(process.argv[3])===1||pair<16);pair+=16){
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
    if(g.result==='1/2-1/2')half++;
    else if(g.result!=='*' && (g.result==='1-0')===(g.white==='v67'))half+=2;
    ours+=times[1][1];om+=times[1][0];theirs+=times[0][1];tm+=times[0][0];
    const row={id,name,phase,jobId,openingIndex,fen,white:g.white,result:g.result,reason:g.reason,times};
    console.log('Played',JSON.stringify([id,jobId,g.white,g.result,times]));
    fs.appendFileSync('played/slot-'+slot+'-'+id+'-'+start+'.jsonl',JSON.stringify(row)+'\n');
    fs.writeFileSync('played/'+id+'-'+jobId+'.json.gz',zlib.gzipSync(JSON.stringify(g),{level:2}));
   }
  }
  if(Number.isInteger(checkpoint))fs.appendFileSync(process.env.GITHUB_OUTPUT,`tag=${name}-${half/2}pts-${(theirs*om/(ours*tm)).toFixed(3)}x\n`);
 }
 (async()=>{for(const [i,id] of ids.entries())await play(id,i)})().catch(e=>{console.error(e);process.exitCode=1});
