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




const run=require('node:child_process').execFileSync;
const tempo=fs.readFileSync('prior/12.js','utf8');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const entry=require('../../prior/models.json')[11];
assert.equal(entry.name,'Tempo');assert.equal(entry.hash,hash(tempo));
function edit(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,b)}
function tune(s,mode){
 if(mode==='Base')return s;
 if(mode==='Plus')return edit(s,'const extraEffort=natural ?','const extraEffort=natural ? 1.05*');
 // Preserve all fixed-depth, node and time controls. Only one extension
 // on a completed full sweep, with no stacking on existing recovery.
 const signal=mode==='Close'?'secondBestGap>=0 && secondBestGap<=20 && completedRootRun<=3':'bestMove!==prevBestMove || Math.abs(prevScore-prevPrevScore)>=30 || retried';
 const amount=mode==='Close'?0.12:0.16;
 s=edit(s,'let lastFullDepth = 0;','let lastFullDepth = 0, tempoDepth=-1, tempoMs=0;');
 s=edit(s,'const disputedChoice=', `if(natural && full && tempoDepth<0 && !largeEdge && !recovery && !race && !critical &&
      Math.abs(prevScore)<225 && elapsed<fullMaxTimeMs && depth<=targetDepth && (${signal})){
      tempoDepth=lastFullDepth;
      tempoMs=Math.min(100,fullMaxTimeMs*${amount});
      fullMaxTimeMs+=tempoMs;
      maxTimeMs=Math.min(fullMaxTimeMs,maxTimeMs+tempoMs);
      searchDeadline=startTime+maxTimeMs;
      unstableUntil=Math.max(unstableUntil,lastFullDepth+1);
    }
    const disputedChoice=`);
 s=edit(s,'const settled=natural &&','const settled=natural && tempoDepth!==lastFullDepth &&');
 s=edit(s,'const budget=(disputedChoice ? 1.35 : 1)*','const budget=(tempoDepth===lastFullDepth ? 1.45 : disputedChoice ? 1.35 : 1)*');
 return edit(s,'startingDepth, recovery, refutation, runner,','startingDepth, recovery, refutation, runner, tempoDepth, tempoMs,');
}
const encoded=tempo.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
fs.writeFileSync('tempo.wasm',Buffer.from(encoded,'base64'));
run('wasm2wat',['tempo.wasm','-o','tempo.wat']);
const wat=fs.readFileSync('tempo.wat','utf8'),a=wat.indexOf('  (func (;24;)'),b=wat.indexOf('  (func (;25;)');
assert(a>=0&&b>a);
const anchor=/local\.get 5\s+i32\.const 6000\s+i32\.add/g;
const fn=wat.slice(a,b);
assert.equal(fn.match(anchor).length,1);
// Rank ordinary quiets only. Keep hash, captures, promotions, killer and
// counter moves in their existing priority classes. Flip ranks for Black.
const extra='local.get 5 local.get 6 i32.const 32767 i32.and i32.const 0 i32.const 3640 local.get 10 i32.const 1 i32.eq select i32.xor i32.const 1 i32.shl i32.load16_s offset=12648448 i32.add local.set 5 ';
fs.writeFileSync('ranked.wat',wat.slice(0,a)+fn.replace(anchor,m=>extra+m)+wat.slice(b));
run('wat2wasm',['ranked.wat','-o','ranked.wasm']);
const weights=require('../../weights/weights.json');
assert.equal(weights.table.length,32768);
function ranked(scale){
 const buf=Buffer.alloc(65536);
 weights.table.forEach((v,i)=>buf.writeInt16LE(Math.round(Math.max(-2400,Math.min(2400,v*scale))),i*2));
 let s=edit(tempo,encoded,fs.readFileSync('ranked.wasm').toString('base64'));
 s=edit(s,'W.memory.grow(1)!==192','W.memory.grow(2)!==192');
 return edit(s,'const memBuf=W.memory.buffer;', "const memBuf=W.memory.buffer;new Uint8Array(memBuf,193*65536).set(decodeWasmBase64('"+buf.toString('base64')+"'));");
}
const models=[];
for(const [tag,source] of [['Tempo',tempo],['TempoGuide',ranked(480)],['TempoScout',ranked(1350)]])
 for(const mode of ['Close','Plus','Swing','Base']){
  const code=tune(source,mode),name=tag+mode,id=models.length+1;
  const result=check(code);
  assert.equal(result.checksum,entry.checksum);
  console.log('Verified',id,name,result.checksum);
  fs.writeFileSync('field/'+id+'.js',code);
  models.push({id,name,hash:hash(code),...result});
 }
assert.equal(models[3].hash,entry.hash);
assert.equal(new Set(models.map(m=>m.hash)).size,12);
fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));
