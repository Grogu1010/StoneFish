'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const fixtures=require('./v6_5_repetition_replay.json');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function context(file){
 const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);
 return c;
}
const uci=m=>m.from+m.to+(m.promotion||'');
const publicMove=m=>({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})});
function profile(g,m){
 const fen=g.fen(),history=JSON.stringify([...g.positionCounts]);
 assert.ok(g.move(m));
 const count=g.positionCounts.get(g.fastPositionKey())||0;
 const terminal=g.game_over();
 let replyDraws=0;
 const replies=terminal?[]:g.fastMoves().map(r=>g._publicMove(r,false));
 for(const r of replies){
  assert.ok(g.move(r));
  if((g.positionCounts.get(g.fastPositionKey())||0)>=3&&!g.in_checkmate())replyDraws++;
  g.undo();
 }
 const result={move:uci(m),count,immediateRepetition:count>=3&&!g.in_checkmate(),replyDraws,replies:replies.length};
 g.undo();assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),history);
 return result;
}
const engines=process.argv.slice(2).map(file=>({file,c:context(file),immediate:0,replyRisk:0,ms:0}));
assert.ok(engines.length>=2);
for(const f of fixtures){
 const row={type:'position',gameId:f.gameId,ply:f.ply,originalMove:f.originalMove,originalScore:f.originalScore,engines:[]};
 for(const e of engines){
  const g=new e.c.Chess();
  for(const m of f.opening.split(' '))assert.ok(g.move(publicMove(m)));
  g.armxObservationStartPly=g.historyStack.length;
  for(const m of f.moves)assert.ok(g.move(publicMove(m)));
  const fen=g.fen(),history=JSON.stringify([...g.positionCounts]);
  const choices=g.fastMoves().map(r=>g._publicMove(r,false)).map(m=>profile(g,m));
  const avoidable=choices.some(x=>!x.immediateRepetition&&!x.replyDraws);
  e.c.stonefishV65ResetSearch();
  const t=performance.now(),m=e.c.getStonefishV65Move(g),ms=performance.now()-t,s=e.c.SF65_LAST_SEARCH;
  assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),history);
  const chosen=choices.find(x=>x.move===uci(m));assert.ok(chosen);
  e.immediate+=Number(chosen.immediateRepetition);e.replyRisk+=Number(chosen.replyDraws>0);e.ms+=ms;
  row.engines.push({file:e.file,ms,score:s.score,depth:s.fullRootDepth,repeatReview:s.repeatReview||0,repeatAlternatives:s.repeatAlternatives||0,repeatChanged:s.repeatChanged||0,repeatReviewDepth:s.repeatReviewDepth||0,chosen,avoidable,choices:choices.length,nonrepeatingChoices:choices.filter(x=>!x.immediateRepetition&&!x.replyDraws).length});
 }
 console.log(JSON.stringify(row));
}
console.log(JSON.stringify({type:'summary',fixtures:fixtures.length,engines:engines.map(({c,...x})=>x),note:'Cold replay, not a game result. Avoiding an available repetition may be strategically unsound. No strength claims from these fixtures.'}));
