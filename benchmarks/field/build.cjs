'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const run=(cmd,args)=>execFileSync(cmd,args,{stdio:'inherit'});
run(process.execPath,['benchmarks/buildBN.cjs','select']);
const base=fs.readFileSync('v6_7.js','utf8').replace('const pace=0.43*riskFactor;','const pace=0.38*riskFactor;');
const token=base.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
fs.writeFileSync('base.wasm',Buffer.from(token,'base64'));
run('wasm2wat',['base.wasm','-o','base.wat']);
const wat=fs.readFileSync('base.wat','utf8');
const registry=[],models=[],hashes=new Set(),dir='field';
fs.mkdirSync(dir,{recursive:true});
const add=(name,description,family,make)=>registry.push({name,description,family,make});
for(const mod of ['native','order','search'])require('./'+mod+'.cjs')(add);
if(registry.length!==50||new Set(registry.map(r=>r.name)).size!==50)throw Error('Expected 50 different entries');
const scripts=['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'].map(f=>new vm.Script(fs.readFileSync(f+'.js','utf8')));
function check(code){
 const c=vm.createContext({atob,Buffer,console,performance});
 for(const script of scripts)script.runInContext(c);
 vm.runInContext(code,c);
 const Chess=vm.runInContext('Chess',c),e=c.createStonefishV67Engine();
 const b=new Chess();
 let checksum=0,seed=937,roots=0;
 for(let i=0;i<90&&!b.game_over();i++){
  const legal=b.fastMoves();
  if(!legal.length)break;
  if(i%5===0)checksum+=e.stonefishV67EvaluateRaw(b)*(i+1);
  if(i===0||i===20||i===45||i===70){
   e.stonefishV67ResetSearch();
   const fen=b.fen(),m=e.getStonefishV67Move(b,{nodes:65536});
   if(b.fen()!==fen||!m||!new Chess(fen).move(m))throw Error('Illegal fixed search');
   roots++;
  }
  seed=(1664525*seed+1013904223)>>>0;
  b._applyRaw(legal[seed%legal.length],true);
 }
 if(roots<2)throw Error('Insufficient checks');
 const fresh=new Chess(),fen=fresh.fen();
 e.stonefishV67ResetSearch();
 const m=e.getStonefishV67Move(fresh);
 if(fresh.fen()!==fen||!m||!fresh.move(m))throw Error('Illegal natural search');
 return {roots,checksum};
}
for(const [i,{name,description,family,make}] of registry.entries()){
 console.log('Checking',i+1,name);
 let src;
 if(family==='search')src=make(base);
 else{
  fs.writeFileSync('trial.wat',make(wat));
  run('wat2wasm',['trial.wat','-o','trial.wasm']);
  const bytes=fs.readFileSync('trial.wasm');
  if(!WebAssembly.validate(bytes))throw Error(name);
  src=base.replace(token,bytes.toString('base64'));
 }
 const hash=crypto.createHash('sha256').update(src).digest('hex');
 if(src===base||hashes.has(hash))throw Error('Duplicate implementation '+name);
 hashes.add(hash);
 src=src.replaceAll('ultra-v67-bn-select','ultra-v67-br-'+name.toLowerCase()).replace('BN Verify select','BR '+name);
 const result=check(src),id=i+1;
 fs.writeFileSync(dir+'/'+id+'.js',src);
 models.push({id,name,description,family,hash,...result});
}
fs.writeFileSync(dir+'/models.json',JSON.stringify(models,null,2));
console.log('Verified',models.length,'models',models.reduce((n,m)=>n+m.roots,0),'fixed searches and 50 natural searches');
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,['# Candidate field','','| ID | Model | Family | Change |','|---|---|---|---|',...models.map(m=>'| '+[m.id,m.name,m.family,m.description].join(' | ')+' |')].join('\n'));
