'use strict';
const fs=require('node:fs'),vm=require('node:vm'),z=require('node:zlib'),assert=require('node:assert/strict');
const code=fs.readFileSync('field/2.js','utf8');
const ctx=vm.createContext({atob,Buffer,console,performance});
for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
vm.runInContext(code,ctx);
const Chess=vm.runInContext('Chess',ctx),engine=ctx.createStonefishV67Engine();
const positions=fs.readdirSync('samples').filter(f=>/^2-.*gz$/.test(f)).flatMap(f=>JSON.parse(z.gunzipSync(fs.readFileSync('samples/'+f))).moves.filter(m=>m.model==='v67'&&m.legalMoves>4&&Math.abs(m.search.score)<350).map(m=>m.fen));
const session=new (require('node:inspector').Session)();
session.connect();
const post=(method,params={})=>new Promise((res,rej)=>session.post(method,params,(err,v)=>err?rej(err):res(v)));
(async()=>{
 await post('Profiler.enable');await post('Profiler.setSamplingInterval',{interval:250});await post('Profiler.start');
 for(let i=0;i<24;i++){
  const game=new Chess(positions[Math.floor(i*positions.length/24)]);
  engine.getStonefishV67Move(game,{nodes:524288});
 }
 const {profile}=await post('Profiler.stop');
 const freq={};
 for(const n of profile.nodes){
  const f=n.callFrame.functionName;freq[f]=(freq[f]||0)+n.hitCount;
 }
 console.log('Probe',JSON.stringify(Object.entries(freq).sort((a,b)=>b[1]-a[1]).slice(0,18)));
 session.disconnect();
 const bytes=Buffer.from(code.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1],'base64');
 fs.writeFileSync('core.wasm',bytes);
 require('node:child_process').execFileSync('wasm2wat',['core.wasm','-o','core.wat']);
 const w=fs.readFileSync('core.wat','utf8');
 for(const part of w.split('  (func (;').slice(1)){
  const fn=part.split('  (memory')[0],n=parseInt(fn);
  console.log('Native',n,fn.length,Array.from(fn.matchAll(/call (\d+)/g),m=>m[1]).join(','));
 }
})().catch(e=>{console.error(e);process.exitCode=1});
