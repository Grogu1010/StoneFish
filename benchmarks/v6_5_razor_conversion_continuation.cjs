'use strict';
// Counterfactual continuation diagnostics, not part of the opening benchmark.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {fixtures}=require('./v6_5_razor_conversion_roots.json');
const [parent,candidate,idArg]=process.argv.slice(2);
const id=Number(idArg),f=fixtures.find(f=>f.gameId===id);assert.ok(f);
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
function engine(model){
 const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext([...files,model].map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);return c;
}
function run(model,label){
 const c=engine(model),opponent=engine(model),g=new c.Chess();
 const play=u=>assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
 f.opening.split(' ').filter(Boolean).forEach(play);g.armxObservationStartPly=g.historyStack.length;
 f.moves.split(' ').filter(Boolean).forEach(play);
 assert.ok(!g.game_over());
 const side=g.side,startFen=g.fen(),moves=[];let ms=0,own=0,otherMs=0,other=0;
 const snapshot=()=>JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
 while(!g.game_over()){
  const before=snapshot(),isOwn=g.side===side,start=performance.now();
  const m=isOwn?c.getStonefishV65Move(g):opponent.getStonefishV64Move(g);
  const dt=performance.now()-start;assert.equal(snapshot(),before);
  assert.ok(m&&g.move(m));const u=m.from+m.to+(m.promotion||'');moves.push(u);
  if(isOwn){ms+=dt;own++;}else{otherMs+=dt;other++;}
 }
 const outcome=g.in_checkmate()?(g.side===side?'loss':'win'):'draw';
 console.log(JSON.stringify({type:'continuation',gameId:id,kind:f.kind,model:label,startFen,outcome,plies:moves.length,ms,own,otherMs,other,moves,finalFen:g.fen()}));
}
for(const [model,label] of (id%2?[[candidate,'candidate'],[parent,'control']]:[[parent,'control'],[candidate,'candidate']]))run(model,label);
