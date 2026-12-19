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
const previous=require('../../field/schedule.json');
const seen=new Set(Object.values(previous).flat().map(x=>x.fen.split(' ').slice(0,4).join(' ')));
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

const schedule={screen:make(6200,16),test:make(7400,50),confirm:make(8600,50)};
fs.writeFileSync('field/schedule.json',JSON.stringify(schedule,null,2));
console.log('Verified boards including previous schedule',seen.size);
