'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const entry=require('../../archive/models.json').find(m=>m.name==='Development');
assert(entry);
const base=fs.readFileSync('archive/'+entry.id+'.js','utf8');
assert.equal(crypto.createHash('sha256').update(base).digest('hex'),'45ec3846b5cdcdb275bd5159f5a003941ff78487dd52de255c73f3aca11dad14');
assert(base.includes('ARMX_1_5_ULTRA')&&base.includes('const pace=0.38*riskFactor;')&&!base.includes('ARMX_1_6'));
function uncertainty(gap,changed,swing){
 // Require a numeric runner-up score for a close contest.
 const close=Number.isFinite(gap)&&gap>=0&&gap<=22;
 return changed || swing>=35 ? 0.24 : close ? 0.14 : 0;
}
assert.equal(uncertainty(65,false,4),0);
assert.equal(uncertainty(Infinity,false,4),0);
assert.equal(uncertainty(10,false,4),0.14);
assert.equal(uncertainty(55,true,5),0.24);
assert.equal(uncertainty(75,false,42),0.24);
let tuned=base;
function edit(a,b){assert.equal(tuned.split(a).length,2,a);tuned=tuned.replace(a,b)}
edit('let lastFullDepth = 0;', 'let lastFullDepth = 0, decisionExtraMs=0, decisionDepth=0;\\n'+uncertainty.toString());
edit('const budget=extraEffort*',`// Only spend extra after a completed, unrestricted root iteration.
    if(natural && full && !decisionExtraMs && !recovery && !race && !critical &&
       !largeEdge && !recurring && game.halfmove<90 && Math.abs(prevScore)<300 &&
       elapsed>=fullMaxTimeMs*0.24 && elapsed<fullMaxTimeMs && depth<=targetDepth){
      const fraction=uncertainty(secondBestGap,bestMove!==prevBestMove,Math.abs(prevScore-prevPrevScore));
      if(fraction){
        decisionExtraMs=Math.min(140,fullMaxTimeMs*fraction);
        decisionDepth=lastFullDepth;
        fullMaxTimeMs+=decisionExtraMs;
        maxTimeMs=fullMaxTimeMs;
        searchDeadline=startTime+maxTimeMs;
        unstableUntil=Math.max(unstableUntil,lastFullDepth+1);
      }
    }
    const budget=(decisionDepth===lastFullDepth && decisionExtraMs>0?1.24:1)*extraEffort*`);
edit('const settled=natural &&','const settled=natural && !(decisionExtraMs && decisionDepth===lastFullDepth) &&');
edit('startingDepth, recovery, refutation, runner,','startingDepth, recovery, refutation, runner, decisionExtraMs, decisionDepth,');
fs.mkdirSync('field',{recursive:true});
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

const models=[base,tuned].map((code,i)=>{
 const id=i+1,name=i?'DevelopmentFocus':'Development';
 const result=check(code);
 const hash=crypto.createHash('sha256').update(code).digest('hex');
 console.log('Verified',name,hash,result);
 fs.writeFileSync('field/'+id+'.js',code);
 return {...entry,id,name,hash,...result,pace:0.38,selective:!!i,originalId:entry.id};
});
assert.equal(models[0].checksum,models[1].checksum);
assert.equal(models[0].checksum,entry.checksum);
const zlib=require('node:zlib');
const positions=fs.readdirSync('samples').filter(f=>f.endsWith('.gz')).flatMap(f=>JSON.parse(zlib.gunzipSync(fs.readFileSync('samples/'+f))).moves.filter(m=>m.model==='v67'&&m.legalMoves>1));
const c=vm.createContext({atob,Buffer,console,performance});
for(const script of scripts)script.runInContext(c);
vm.runInContext(tuned,c);
const Chess=vm.runInContext('Chess',c),engine=c.createStonefishV67Engine();
let extended=0;
for(let i=0;i<32;i++){
 const game=new Chess(positions[Math.floor(i*positions.length/32)].fen);
 const before=game.fen(),move=engine.getStonefishV67Move(game);
 assert.equal(game.fen(),before);assert(game.move(move));
 const s=engine.SF67_LAST_SEARCH;
 assert(s.decisionExtraMs>=0&&s.decisionExtraMs<=140);
 if(s.decisionExtraMs>0){extended++;assert(s.decisionDepth>=12)}
}
console.log('Verified selective extensions',extended,'out of 32');
assert(extended>0&&extended<32);
fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));
