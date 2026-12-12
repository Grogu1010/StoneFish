'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const [parent,candidate]=process.argv.slice(2);
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
function context(model){
 const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext([...files,model].map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);
 return c;
}
const engines=[context(parent),context(candidate)];
function setup(c,f,warm){
 const g=new c.Chess();
 const play=u=>assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
 f.opening.split(' ').filter(Boolean).forEach(play);g.armxObservationStartPly=g.historyStack.length;
 const moves=f.moves.split(' ').filter(Boolean);
 c.stonefishV65ResetSearch();
 for(let i=0;i<moves.length;i++){
  if(warm&&i>=moves.length-8&&(moves.length-i)%2===0){
   const before=JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
   assert.ok(c.getStonefishV65Move(g));
   assert.equal(JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]),before);
  }
  play(moves[i]);
 }
 return g;
}
function replay(c,f,warm){
 const g=setup(c,f,warm);
 const snapshot=()=>JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
 const before=snapshot();
 const start=performance.now(),m=c.getStonefishV65Move(g),ms=performance.now()-start,s=c.SF65_LAST_SEARCH;
 assert.ok(m);assert.equal(snapshot(),before);
 assert.ok(g.move(m));g.undo();assert.equal(snapshot(),before);
 return {move:m.from+m.to+(m.promotion||''),score:s.score,depth:s.fullRootDepth,nodes:s.nodes,guard:s.queenLeadGuardIterations||0,ms};
}
const fixtures=require('./v6_5_capture_conversion_trajectory.json').fixtures;
const selected=[];
for(let i=0;i<fixtures.length;i++){
 const f=fixtures[i],g=setup(engines[0],f,false);
 const phase=Array.from(g.boardState).reduce((n,p)=>n+([0,0,1,1,2,4,0][Math.abs(p)]||0),0);
 if(f.gameId===94&&phase>=8&&phase<=12&&g.boardState.includes(5)&&g.boardState.includes(-5)&&
    !g.game_over()&&g.fastMoves().length>1&&
    (['conversion-ply-107','conversion-ply-177','conversion-ply-189'].includes(f.kind)||i%4===0))
    selected.push({...f,index:i,phase});
}
assert.ok(selected.length>=6,'need representative historical queen roots');
const totals={parent:0,candidate:0,agree:0,n:0};
const oracle={parent:[],candidate:[]};
for(const f of selected)for(const warm of [false,true]){
 const r=[];
 for(const j of f.index%2?[1,0]:[0,1])r[j]=replay(engines[j],f,warm);
 const [a,b]=r;
 totals.parent+=a.ms;totals.candidate+=b.ms;totals.agree+=Number(a.move===b.move);totals.n++;
 console.log(JSON.stringify({type:'queen-replay',id:f.gameId,index:f.index,phase:f.phase,warm,parent:a,candidate:b}));
 for(const [kind,v] of [['parent',a],['candidate',b]])oracle[kind].push({...f,kind:warm?'warm-'+f.kind:'cold-'+f.kind,played:v.move,selfScore:v.score,ms:v.ms});
}
console.log(JSON.stringify({type:'summary',...totals,speed:totals.parent/totals.candidate}));
for(const kind of ['parent','candidate'])fs.writeFileSync('queen-oracle-'+kind+'.json',JSON.stringify({sourceRun:48911627312,fixtures:oracle[kind]}));
