'use strict';
const fs=require('node:fs'),vm=require('node:vm'),{execFileSync}=require('node:child_process');
const modes=['anchor','I1','I2','I3'];
const src=fs.readFileSync('models/dev/v6_7_ah_anchor.js','utf8');
const arg=process.argv[2];
if(arg==='build'){
 const raw=src.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
 fs.writeFileSync('anchor.wasm',Buffer.from(raw,'base64'));
 const wasm=require('node:child_process').execFileSync('node',['node_modules/binaryen/bin/wasm-dis','anchor.wasm'],{encoding:'utf8',maxBuffer:8000000});
 const parts=wasm.split(/\n \(func /).slice(1);
 for(const [i,p] of parts.entries()){
 const calls=[...p.matchAll(/\(call (\$[\w.]+)/g)].map(x=>x[1]);
 console.log('Fn',i,p.split('\n')[0],p.length,[...new Set(calls)].join(','));
 if([17,32,34].includes(i))console.log('Start',i,p.slice(0,750).replace(/\s+/g,' '));
 }
 for(const m of modes.slice(1)){
  const size={I1:48,I2:128,I3:320}[m];
  execFileSync('node',['node_modules/binaryen/bin/wasm-opt','anchor.wasm','--all-features','--inlining-optimizing','--always-inline-max-function-size='+size,'--flexible-inline-max-function-size='+size,'--inline-functions-with-loops','-O3','-o',m+'.wasm'],{stdio:'inherit'});
  const b=fs.readFileSync(m+'.wasm');
  if(!WebAssembly.validate(b))throw Error(m);
  fs.writeFileSync(m+'.js',src.replace(raw,b.toString('base64')).replaceAll('ah-anchor','ak-'+m).replace('AH anchor','AK '+m));
 }
}else if(arg==='report'){
 const rows=Array.from({length:16},(_,i)=>JSON.parse(fs.readFileSync('kernel-'+i+'.json'))).flat();
 if(rows.length!==160||new Set(rows.map(x=>x.i+'-'+x.pass)).size!==160)throw Error('Missing data');
 const results=modes.map(m=>{
  const sum=k=>rows.reduce((a,x)=>a+x[k].ms,0);
  const ratios=rows.map(x=>x.anchor.ms/x[m].ms).sort((a,b)=>a-b);
  const errors=rows.filter(x=>x.anchor.signature!==x[m].signature).length;
  return {m,errors,speed:sum('anchor')/sum(m),median:ratios[80],faster:ratios.filter(x=>x>1).length};
 });
 console.log('Kernel',JSON.stringify(results));
 fs.writeFileSync('kernel.json',JSON.stringify({results,rows}));
 const best=results.filter(x=>!x.errors&&x.speed>=1.03&&x.median>=1.02).sort((a,b)=>b.speed-a.speed)[0];
 if(best)fs.copyFileSync(best.m+'.js','v6_7.js');
 fs.appendFileSync(process.env.GITHUB_OUTPUT,'play='+!!best+'\n');
}else if(arg==='profile'){
 const {nodes}=JSON.parse(fs.readFileSync('anchor.cpuprofile'));
 const hit={};for(const n of nodes)hit[n.callFrame.functionName]=(hit[n.callFrame.functionName]||0)+n.hitCount;
 console.log('Hot',JSON.stringify(Object.entries(hit).sort((a,b)=>b[1]-a[1]).slice(0,20)));
}else{
 const data=JSON.parse(fs.readFileSync('casesH.json'));
 const seen=new Set();
 const cases=data.filter(x=>x.line.length>=14&&!seen.has(x.fen)&&seen.add(x.fen));
 if(cases.length<80)throw Error('Insufficient replay data');
 const engines={};
 for(const m of arg==='trace'?['anchor']:modes){
  const c=vm.createContext({atob,Buffer,console,performance});
  for(const file of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(file+'.js','utf8'),c);
  vm.runInContext(m==='anchor'?src:fs.readFileSync(m+'.js','utf8'),c);
  const Chess=vm.runInContext('Chess',c),e=c.createStonefishV67Engine();
  engines[m]=(x,nodes)=>{
   const g=new Chess();
   for(const u of x.line)if(!g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]||'q'}))throw Error(u);
   if(g.fen()!==x.fen)throw Error('Replay mismatch');
   g.armxObservationStartPly=10;
   e.stonefishV67ResetSearch();
   const start=performance.now(),move=e.getStonefishV67Move(g,{nodes}),ms=performance.now()-start;
   const s=e.SF67_LAST_SEARCH;
   if(g.fen()!==x.fen||!g.move(move))throw Error('Invalid move');
   return {ms,signature:[move.from,move.to,move.promotion,s.score,s.depth,s.nodes].join('/')};
  };
  engines[m](cases[0],524288);
 }
 if(arg==='trace'){
  for(const x of cases.slice(0,16))engines.anchor(x,1048576);
 }else{
  const rows=[];
  for(let pass=0;pass<2;pass++)for(let i=+arg;i<80;i+=16){
   const x=cases[i%cases.length],row={i,pass,id:x.id};
   for(let j=0;j<4;j++){
    const m=modes[(i+Math.floor(i/16)+(pass?3-j:j))%4];
    row[m]=engines[m](x,pass?1048576:524288);
   }
   rows.push(row);
  }
  fs.writeFileSync('kernel-'+arg+'.json',JSON.stringify(rows));
 }
}
