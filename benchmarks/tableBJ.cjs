'use strict';
const fs=require('node:fs');
require('./buildBG.cjs');
const harbor=fs.readFileSync('v6_7.js','utf8');
const encoded=harbor.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
function leb(n){
 const out=[];
 do{let b=n&127;n>>>=7;const more=n||b&64;out.push(more?b|128:b);if(!more)return out}while(true);
}
function build(mib){
 if(mib===4)return harbor;
 if(![2,8,16].includes(mib))throw Error('Invalid table size');
 const raw=Buffer.from(encoded,'base64');
 const size=mib*1048576;
 // The 2-way table stores two 16-byte entries per index. Keep the
 // evaluation cache and Harbor geometry fixed. Larger tables occupy
 // fresh pages after Harbor's own page.
 const base=mib>4?193*65536:6291456;
 function patch(from,to,count,skip=()=>false){
  const a=Buffer.from([0x41,...leb(from)]),b=Buffer.from([0x41,...leb(to)]);
  if(a.length!==b.length)throw Error('LEB width changed');
  let hits=0;
  for(let i=raw.indexOf(a);i>=0;i=raw.indexOf(a,i+a.length)){
   if(skip(i+a.length))continue;
   b.copy(raw,i);hits++;
  }
  if(hits!==count)throw Error('Unexpected site count '+from+' '+hits);
 }
 // Three additional masks are for the original evaluation cache.
 patch(131071,size/32-1,5,i=>raw[i]===0x71&&raw[i+1]===0x10&&raw[i+2]===18);
 patch(6291456,base,7);
 patch(4194304,size,1);
 if(!WebAssembly.validate(raw))throw Error('Module invalid');
 const grow='if(W.memory.grow(1)!==192)';
 if(harbor.split(grow).length!==2)throw Error('Memory init changed');
 return harbor.replace(encoded,raw.toString('base64')).replace(grow,
   'if(W.memory.grow('+(mib>4?1+mib*16:1)+')!==192)').replaceAll('ultra-v67-bg-harbor','ultra-v67-bj-tt'+mib);
}
module.exports=build;
