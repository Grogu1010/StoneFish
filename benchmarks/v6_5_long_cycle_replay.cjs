'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {fixtures,sourceRun}=require(require('node:path').resolve(process.argv[4]));
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function instance(file){
 const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);return c;
}
const cs=[instance(process.argv[2]),instance(process.argv[3])];
function probe(c,f,warm){
 const g=new c.Chess();
 const move=m=>assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);
 f.opening.split(' ').forEach(move);g.armxObservationStartPly=g.historyStack.length;
 const moves=f.moves?f.moves.split(' '):[];
 c.stonefishV65ResetSearch();
 for(let i=0;i<moves.length;i++){
  if(warm&&i>=Math.max(0,moves.length-8)&&(moves.length-i)%2===0){
   const fen=g.fen(),before=JSON.stringify([...g.positionCounts]);
   assert.ok(c.getStonefishV65Move(g));
   assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),before);
  }
  move(moves[i]);
 }
 const fen=g.fen(),before=JSON.stringify([...g.positionCounts]);

 const start=performance.now(),m=c.getStonefishV65Move(g),ms=performance.now()-start,s=c.SF65_LAST_SEARCH;
 assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),before);assert.ok(m&&g.move(m));assert.ok(s.nodes>0);
 return {fen,ms,move:m.from+m.to+(m.promotion||''),score:s.score,nodes:s.nodes,depth:s.fullRootDepth,cycleRiskCount:s.cycleRiskCount??0,cycleReplyThreats:s.cycleReplyThreats??0,cycleRiskMax:s.cycleRiskMax??0,cycleRiskMs:s.cycleRiskMs??0,cycleLongThreats:s.cycleLongThreats??0};
}
const rows=[],refs=[[],[]];
for(const warm of [false,true])for(let i=0;i<fixtures.length;i++){
 const f=fixtures[i],out=[];
 for(const j of (i%2?[1,0]:[0,1]))out[j]=probe(cs[j],f,warm);
 const row={type:'long-cycle-replay',i,warm,gameId:f.gameId,kind:f.kind,recorded:f.played,control:out[0],candidate:out[1]};rows.push(row);console.log(JSON.stringify(row));
 for(let j=0;j<2;j++)refs[j].push({...f,kind:(warm?'warm':'cold')+'-'+(j?'candidate':'control'),played:out[j].move,selfScore:out[j].score,ms:out[j].ms,depth:out[j].depth});
}
for(let j=0;j<2;j++)fs.writeFileSync('benchmarks/long-cycle-'+(j?'candidate':'control')+'.json',JSON.stringify({sourceRun,fixtures:refs[j]}));
const sum=(key)=>rows.reduce((s,r)=>s+r[key].ms,0);
console.log(JSON.stringify({type:'summary',positions:rows.length,controlMs:sum('control'),candidateMs:sum('candidate'),speedup:sum('control')/sum('candidate'),moveAgreement:rows.filter(r=>r.control.move===r.candidate.move).length,longThreatRoots:rows.filter(r=>r.candidate.cycleLongThreats>0).length,longThreatMoves:rows.reduce((s,r)=>s+r.candidate.cycleLongThreats,0),riskRoots:rows.filter(r=>r.candidate.cycleRiskCount>0).length,replyThreatRoots:rows.filter(r=>r.candidate.cycleReplyThreats>0).length,classificationMs:rows.reduce((s,r)=>s+r.candidate.cycleRiskMs,0),byBand:Object.fromEntries(['ahead','balanced','behind'].map(k=>{const a=rows.filter(r=>r.kind===k);return [k,{count:a.length,changed:a.filter(r=>r.control.move!==r.candidate.move).length,riskRoots:a.filter(r=>r.candidate.cycleRiskCount>0).length}]})),note:'Selected natural-position replay, not a game or independent opening sample.'}));
