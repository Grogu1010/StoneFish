'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('models/dev/v6_7_s_exact.js','utf8');
fs.writeFileSync('exact.js',source);
const encoded=source.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
for(const [name,qEnd,qMid,end,mid] of [['mainline',180,250,180,200],['tactical',180,200,180,250],['pair',180,200,180,200]]){
 const bytes=Buffer.from(encoded,'base64');
 // The release has two lazily evaluated score windows. Keep their
 // signed LEB lengths unchanged and fail closed if either site moves.
 const margin=Buffer.from('41b40141fa01230841064c1b','hex');
 const first=bytes.indexOf(margin),second=bytes.indexOf(margin,first+1);
 if(first!==36493||second!==38661||bytes.indexOf(margin,second+1)!==-1)throw Error('Kernel changed');
 function write(at,value){
  if(value<64||value>=8192)throw Error('Expected two-byte signed constant');
  bytes[at]=128|(value&127);bytes[at+1]=value>>>7;
 }
 write(first+1,qEnd);write(first+4,qMid);
 write(second+1,end);write(second+4,mid);
 if(!WebAssembly.validate(bytes))throw Error('Invalid module');
 const rename=s=>s.replaceAll('ultra-v67-s-exact','ultra-v67-ac-'+name).replace('v6.7 S exact','v6.7 AC '+name);
 let code=source.split(encoded).map(rename).join(bytes.toString('base64'));

 const ctx=vm.createContext({atob,Buffer,console,performance});
 for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 vm.runInContext(code,ctx);
 const e=ctx.createStonefishV67Engine(),Chess=vm.runInContext('Chess',ctx);
 const g=new Chess(),fen=g.fen();
 const move=e.getStonefishV67Move(g,{nodes:131072});
 const stats=e.stonefishV67EvalCacheStats();
 if(!stats.size || !stats.hits || g.fen()!==fen || !g.move(move))throw Error(JSON.stringify(stats));
 console.log(name,stats);
 fs.writeFileSync(name+'.js',code);
}
