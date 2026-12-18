'use strict';
const fs=require('node:fs');
const load=(dir,i)=>JSON.parse(fs.readFileSync(dir+'/game-'+i+'.json'));
const score=(r,w)=>{
 if(r==='1/2-1/2')return .5;
 if(!['1-0','0-1'].includes(r))throw Error('Unfinished');
 return Number((r==='1-0')===(w==='v67'));
};
const dev=new Map();
for(const f of fs.readdirSync('development').filter(x=>x.endsWith('.jsonl'))){
 for(const line of fs.readFileSync('development/'+f,'utf8').trim().split('\n')){
  const r=JSON.parse(line);
  if(r.name==='Development')dev.set(r.jobId,r);
 }
}
if(dev.size!==100)throw Error('Development reference incomplete');
const games=[];
for(let i=1;i<=100;i++){
 const a=load('original',i),b=load('.',i),d=dev.get(i);
 if(a.startFen!==b.startFen||d.fen!==b.startFen||a.white!==b.white||d.white!==b.white)throw Error('Schedule mismatch');
 games.push({fen:b.startFen,diagonal:score(a.result,a.white),development:score(d.result,d.white),combined:score(b.result,b.white)});
}
for(const name of ['diagonal','development']){
 const pairs=new Map();
 for(const g of games)pairs.set(g.fen,(pairs.get(g.fen)||0)+g.combined-g[name]);
 if(pairs.size!==50)throw Error('Bad pairs');
 const a=[...pairs.values()];
 console.log('Matched',name,JSON.stringify({better:a.filter(v=>v>0).length,same:a.filter(v=>!v).length,worse:a.filter(v=>v<0).length,gain:a.reduce((x,y)=>x+y,0)}));
}
