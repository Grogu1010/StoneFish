'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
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




const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const prev=require('../../prior/models.json');
fs.mkdirSync('field',{recursive:true});
const models=[];
function change(code,a,b){assert.equal(code.split(a).length,2,a);return code.replace(a,b)}
const src=fs.readFileSync('prior/2.js','utf8'),entry=prev[1];
assert.equal(entry.name,'Margin');assert.equal(hash(src),entry.hash);

// Compare changing the whole natural budget with a single extension for
// unstable moves. Neither policy touches fixed-depth, time or node controls.
const steady=change(src,'const extraEffort=natural ?', 'const extraEffort=natural ? 1.065*');
let focus=change(src,'let lastFullDepth = 0;', 'let lastFullDepth = 0, grant=0, grantedAt=-1, trigger="";');
focus=change(focus,'const disputedChoice=',`
    if(natural && !grant && !recovery && !race && !critical && !largeEdge &&
       lastFullDepth===completedDepth && lastFullDepth>=10 && lastFullDepth<=18 &&
       Math.abs(prevScore)<=240 && elapsed>=fullMaxTimeMs*0.12 && elapsed<maxTimeMs){
      const changed=bestMove!==prevBestMove;
      const drop=prevScore-prevPrevScore<=-30;
      const tight=secondBestGap>=0 && secondBestGap<=18 && completedRootRun<3;
      trigger=drop?'drop':changed?'switch':retried?'retry':tight?'close':'';
      if(trigger){
        grant=Math.min(130,fullMaxTimeMs*(drop||changed?0.23:0.14));
        grantedAt=lastFullDepth;
        fullMaxTimeMs+=grant;
        maxTimeMs+=grant;
        searchDeadline=startTime+maxTimeMs;
        unstableUntil=Math.max(unstableUntil,lastFullDepth+1);
      }
    }
    const disputedChoice=`);
focus=change(focus,'const settled=natural &&','const settled=natural && grantedAt!==lastFullDepth &&');
focus=change(focus,'startingDepth, recovery, refutation, runner,','startingDepth, recovery, refutation, runner, grant, grantedAt, trigger,');
for(const [name,code] of [['MarginFocus',focus],['MarginPlus',steady],['Margin',src]]){
 const id=models.length+1;
 const checks=check(code);
 assert.equal(checks.checksum,-53366);
 models.push({id,name,hash:hash(code),...checks});
 fs.writeFileSync('field/'+id+'.js',code);
 console.log('Verified',name,checks);
}
assert.equal(new Set(models.map(m=>m.hash)).size,3);
fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));

const z=require('node:zlib');
const fens=fs.readdirSync('samples').sort().filter(f=>/^2-.*gz$/.test(f)).flatMap(f=>JSON.parse(z.gunzipSync(fs.readFileSync('samples/'+f))).moves.filter(m=>m.model==='v67'&&m.legalMoves>1&&Math.abs(m.search.score)<=240).map(m=>m.fen));
const init=code=>{
 const c=vm.createContext({atob,Buffer,console,performance});
 for(const script of scripts)script.runInContext(c);
 vm.runInContext(code,c);
 return {Chess:vm.runInContext('Chess',c),e:c.createStonefishV67Engine()};
};
assert(fens.length>=32);
const engines=[focus,steady,src].map(init);
const tally=engines.map(()=>({ms:0,full:0,extras:0,advanced:0}));
for(let i=0;i<32;i++){
 const fen=fens[Math.floor(i*fens.length/32)];
 let fixed;
 for(let j=0;j<3;j++){
  const k=(i+j)%3,{Chess,e}=engines[k],t=tally[k],g=new Chess(fen);
  const m=e.getStonefishV67Move(g,{nodes:65536}),s=e.SF67_LAST_SEARCH;
  const trace=[m.from,m.to,m.promotion,s.nodes,s.depth,s.score];
  if(fixed)assert.deepEqual(trace,fixed);fixed=trace;
  assert(!s.grant);
  e.stonefishV67ResetSearch();
  const chosen=e.getStonefishV67Move(g),r=e.SF67_LAST_SEARCH;
  assert.equal(g.fen(),fen);assert(g.move(chosen));
  t.ms+=r.ms;t.full+=r.fullRootDepth;
  if(r.grant){
   assert.equal(k,0);assert(r.grant<=130);t.extras++;
   if(r.fullRootDepth>r.grantedAt)t.advanced++;
  }
 }
}
console.log('Probe natural search',JSON.stringify(tally));
assert(tally[0].extras>0 && tally[0].extras<32);
fs.writeFileSync('field/probe.json',JSON.stringify(tally));
