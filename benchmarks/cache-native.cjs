'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('models/v6_6.js','utf8');
function build(code){
 const ctx=vm.createContext({Buffer,console,atob,performance});
 for(const name of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(name+'.js','utf8'),ctx);
 vm.runInContext(code,ctx);
 return {Chess:vm.runInContext('Chess',ctx),e:ctx.createStonefishV66Engine()};
}
const encoded=source.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
const bytes=Buffer.from(encoded,'base64');
// No imports in this engine. Resolve prepareSearch using the export
// section instead of assuming a fixed function index across builds.
let pos=8,target=-1;
function uleb(){
 let n=0,shift=0,b;
 do{b=bytes[pos++];n|=(b&127)<<shift;shift+=7}while(b&128);
 return n;
}
let patched=false;
while(pos<bytes.length){
 const section=bytes[pos++],size=uleb(),end=pos+size;
 if(section===2)throw Error('Unexpected imports');
 if(section===7){
  for(let count=uleb();count>0;count--){
   const len=uleb(),name=bytes.toString('utf8',pos,pos+len);pos+=len;
   const kind=bytes[pos++],idx=uleb();
   if(!kind){console.log('Export',idx,name);if(name==='prepareSearch')target=idx}
  }
 }
 if(section===10){
  for(let i=0,n=uleb();i<n;i++){
   const len=uleb(),stop=pos+len;
   if(i===target){
    for(let j=uleb();j>0;j--){uleb();pos++}
    console.log('Startup',bytes.subarray(pos,pos+32).toString('hex'));
    if(bytes[pos]!==65||bytes[pos+1]!==1||bytes[pos+2]!==36)throw Error('Unexpected cache initialiser');
    bytes[pos+1]=0;patched=true;
   }
   pos=stop;
  }
 }
 pos=end;
}
if(!patched)throw Error('Missing search entry');
const changed=source.replace(encoded,bytes.toString('base64')).replace('loadFromGame(game, 1,','loadFromGame(game, 0,');
const variants=[build(source),build(changed)];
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
if(runs.some(r=>r.errors||r.hits[1]!==0||r.hits[0]===0))throw Error('Cache or parity failure');
fs.writeFileSync('uncached.js',changed);
fs.writeFileSync('parity.json',JSON.stringify(runs));
