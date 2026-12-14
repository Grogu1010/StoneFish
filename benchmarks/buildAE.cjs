'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('models/dev/v6_7_s_exact.js','utf8');

const encoded=source.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
for(const [name,qEnd,qMid,end,mid] of [['tactical',180,200,180,250]]){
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

const tactical=fs.readFileSync('tactical.js','utf8');
for(const name of ['renew','resolve','audit']){
 let code=tactical;
 function edit(a,b){if(code.split(a).length!==2)throw Error(a);code=code.replace(a,b)}
 // Modest advantages can mask a tactical reply. Avoid accepting the
 // leader from a shallow bound or a cheap stable sweep in that range.
 edit('const danger = natural && enemyQueen && prevScore > -400 && prevScore < 100;',`const protect=natural && !race && prevScore>=55 && prevScore<=195;
        const danger=natural && enemyQueen && prevScore>-400 && prevScore<195;`);
 edit('const verifyLead = (contested', 'const verifyLead = (protect && lastFullDepth<17) || (contested');
 edit('const defendReady=!defending || (elapsed>=240 && lastFullDepth>=18);',
      'const defendReady=protect ? elapsed>=260 && lastFullDepth>=17 : !defending || (elapsed>=240 && lastFullDepth>=18);');
 edit('if ((danger || vulnerable || contested ||','if ((protect || danger || vulnerable || contested ||');
 edit('const floor=prevScore-(contested?10:15);','const floor=prevScore-((contested || protect)?10:15);');
 {
  // Require a verified response before accepting the leader when a
  // cut would otherwise skip the reply probe.
  edit('curAfterProbe-startTime>=budget && defendReady', 'curAfterProbe-startTime>=budget && (!protect || verifiedLeaderDepth>lastFullDepth) && defendReady');
  edit('const decisive = Math.abs(prevScore)', 'const decisive = !protect && Math.abs(prevScore)');
  edit('const pace=0.49;', 'const pace=material.endgame?0.44:0.49;');
 }
 if(name!=='resolve'){
  edit('natural && !race && !rootInCheck ? 9 : 6','6');
  if(name==='audit'){
   edit('const curAfterProbe = performance.now();',`const curAfterProbe = performance.now();
        if(protect && !recovery && lastFullDepth>=10 && lastFullDepth<15 &&
           elapsed>=fullMaxTimeMs*0.4 && !rootInCheck){
          recovery=true;
          fullMaxTimeMs*=1.45;
          maxTimeMs=fullMaxTimeMs;
          searchDeadline=startTime+maxTimeMs;
        }`);
  }
  edit('const settled=natural &&', 'const settled=natural && (!protect || lastFullDepth>=18) &&');
 }
 if(name!=='resolve')code=code.replaceAll('ultra-v67-ac-tactical','ultra-v67-ae-'+name).replace('v6.7 AC tactical','v6.7 AE '+name);else code=code.replaceAll('ultra-v67-ac-tactical','ultra-v67-ad-resolve').replace('v6.7 AC tactical','v6.7 AD resolve');
 fs.writeFileSync(name+'.js',code);
}
