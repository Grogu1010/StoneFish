'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('models/dev/v6_7_s_exact.js','utf8');
fs.writeFileSync('exact.js',source);
const encoded=source.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
for(const [name,size] of [['small',8192],['medium',32768],['direct',0]]){
 const bytes=Buffer.from(encoded,'base64');
 // Restrict edits to the three evaluation lookups calling helper 18.
 // The transposition table also uses 0x1ffff but uses a 32-byte stride.
 function patch(hex,offset,value,expected){
  const sig=Buffer.from(hex,'hex');let count=0;
  for(let i=bytes.indexOf(sig);i>=0;i=bytes.indexOf(sig,i+sig.length)){
   Buffer.from(value).copy(bytes,i+offset);count++;
  }
  if(count!==expected)throw Error('Unexpected kernel layout '+hex+' '+count);
 }
 if(size){
  const leb=n=>[128|(n&127),128|((n>>>7)&127),n>>>14];
  patch('2328232842208885a741ffff07711012',10,leb(size-1),3);
  patch('0600418080080b04002314',3,leb(size),1);
 }else{
  patch('41012411230024164100240d',1,[0],1);
 }
 if(!WebAssembly.validate(bytes))throw Error('Invalid module');
 const rename=s=>s.replaceAll('ultra-v67-s-exact','ultra-v67-cache-'+name).replace('v6.7 S exact','v6.7 cache '+name);
 let code=source.split(encoded).map(rename).join(bytes.toString('base64'));
 if(!size)code=code.replace('loadFromGame(game, 1,','loadFromGame(game, 0,').replace('W.getEvalCacheSize?.() ?? EVAL_CACHE_SIZE','0');
 const ctx=vm.createContext({atob,Buffer,console,performance});
 for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 vm.runInContext(code,ctx);
 const e=ctx.createStonefishV67Engine(),Chess=vm.runInContext('Chess',ctx);
 const g=new Chess(),fen=g.fen();
 const move=e.getStonefishV67Move(g,{nodes:131072});
 const stats=e.stonefishV67EvalCacheStats();
 if(stats.size!==size || (!!stats.hits)!==!!size || g.fen()!==fen || !g.move(move))throw Error(JSON.stringify(stats));
 console.log(name,stats);
 fs.writeFileSync(name+'.js',code);
}
