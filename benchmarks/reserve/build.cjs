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
const base=fs.readFileSync('prior/3.js','utf8'),entry=prev[2];
assert.equal(entry.name,'TempoBaseDeep');assert.equal(hash(base),entry.hash);
let code=change(base,'const normalLMR=memU8.slice','const timeBank=new WeakMap();const normalLMR=memU8.slice');
code=change(code,'let lastFullDepth = 0;',`let lastFullDepth = 0;
      const bankPly=game.historyStack.length, priorBank=natural?timeBank.get(game):null;
      const bank=priorBank && priorBank.side===game.side && priorBank.ply+2===bankPly ?
        priorBank.remaining:0;
      let reserveMs=0, reserveDepth=-1, reserveReason='';`);
code=change(code,'const disputedChoice=',`// Use elapsed time from previous searches only. Charge the full grant
    // even if search stops early. Never increase explicit search limits.
    const shallowChoice=bestMove!==prevBestMove || Math.abs(prevScore-prevPrevScore)>=30;
    if(natural && bank>=16 && !reserveMs && !race && !critical && !largeEdge &&
       completedDepth===lastFullDepth && lastFullDepth>=9 && lastFullDepth<=17 &&
       Math.abs(prevScore)<=225 && elapsed<maxTimeMs && elapsed>=fullMaxTimeMs*0.08 &&
       (retried || (aspirationResearches>0 && completedRootRun<3) || (lastFullDepth<15 && shallowChoice))){
      reserveMs=Math.min(bank,110,fullMaxTimeMs*0.20);
      reserveDepth=lastFullDepth;
      reserveReason=(retried || aspirationResearches>0)?'retry':'unsettled';
      fullMaxTimeMs+=reserveMs;
      maxTimeMs+=reserveMs;
      searchDeadline=startTime+maxTimeMs;
      unstableUntil=Math.max(unstableUntil,lastFullDepth+1);
    }
    const disputedChoice=`);
code=change(code,'const settled=natural &&','const settled=natural && reserveDepth!==lastFullDepth &&');
code=change(code,'const search = {',`if(natural)timeBank.set(game,{side:game.side,ply:bankPly,
        remaining:Math.min(140,bank-reserveMs+0.02*Math.max(0,performance.now()-startTime-reserveMs))});
      const search = {reserveMs,reserveDepth,reserveReason,bank,`);
for(const [id,name,source] of [[1,'BaseReserve',code],[2,entry.name,base]]){
 const checks=check(source);
 assert.equal(checks.checksum,entry.checksum);
 fs.writeFileSync('field/'+id+'.js',source);
 models.push({id,name,hash:hash(source),...checks});
 console.log('Verified',name,checks);
}
fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));
const z=require('node:zlib');
const ctx=vm.createContext({atob,Buffer,console,performance});
for(const script of scripts)script.runInContext(ctx);
vm.runInContext(code,ctx);
const Chess=vm.runInContext('Chess',ctx),e=ctx.createStonefishV67Engine();
let n=0,extended=0,granted=0,time=0;
for(const f of fs.readdirSync('samples').filter(x=>/^3-.*gz$/.test(x)).sort()){
 const record=JSON.parse(z.gunzipSync(fs.readFileSync('samples/'+f)));
 const game=new Chess(record.startFen);
 e.stonefishV67ResetSearch();
 for(const m of record.moves){
  if(m.model==='v67'&&m.legalMoves>1){
   const fen=game.fen(),move=e.getStonefishV67Move(game),s=e.SF67_LAST_SEARCH;
   assert.equal(fen,game.fen());assert(new Chess(fen).move(move));
   assert(s.reserveMs>=0&&s.reserveMs<=110&&s.reserveMs<=s.bank);
   if(n<12)console.log("Probe detail",n,s.bank,s.reserveMs,s.fullRootDepth,s.aspirationResearches,s.score);
   if(s.reserveMs){extended++;granted+=s.reserveMs}
   time+=s.ms;n++;
   assert(granted<=time*0.02+0.001);
  }
  const move=m.move;
  assert(game.move({from:move.slice(0,2),to:move.slice(2,4),promotion:move[4]}));
  if(n>=36&&extended || n>=120)break;
 }
 if(n>=36&&extended || n>=120)break;
}
console.log('Probe',JSON.stringify({n,extended,granted,time}));
assert(extended>0);
