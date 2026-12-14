'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('models/v6_6.js','utf8');
function build(code){
 const ctx=vm.createContext({Buffer,console,atob,performance});
 for(const name of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(name+'.js','utf8'),ctx);
 vm.runInContext(code,ctx);
 return {Chess:vm.runInContext('Chess',ctx),e:ctx.createStonefishV66Engine()};
}
const variants=[build(source),build(source.replace('loadFromGame(game, 1,','loadFromGame(game, 0,'))];
const cases=require('../casesH.json');
const runs=[];
for(let pass=-1;pass<4;pass++){
 const ms=[0,0],hits=[0,0],nodes=[0,0];let errors=0;
 for(let i=0;i<cases.length;i++){
  let sig;
  for(let j=0;j<2;j++){
   const k=(pass+i+j+1)%2,{Chess,e}=variants[k],g=new Chess(cases[i].fen);
   e.stonefishV66ResetSearch();
   const start=performance.now(),m=e.getStonefishV66Move(g,{nodes:pass<0?8192:131072});
   ms[k]+=performance.now()-start;
   const s=e.SF66_LAST_SEARCH;
   hits[k]+=s.evalCacheHits||0;nodes[k]+=s.nodes;
   const key=[m.from,m.to,m.promotion,s.depth,s.score,s.nodes].join('/');
   if(sig&&sig!==key)errors++;
   sig=key;
   if(g.fen()!==cases[i].fen)throw Error('Board changed');
  }
 }
 console.log('Parity',JSON.stringify({pass,errors,ms,hits,nodes}));
 runs.push({pass,errors,ms,hits,nodes});
}
fs.writeFileSync('parity.json',JSON.stringify(runs));
