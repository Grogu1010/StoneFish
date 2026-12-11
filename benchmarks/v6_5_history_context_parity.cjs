'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
let src=fs.readFileSync(process.argv[2],'utf8');
function once(a,b){assert.equal(src.split(a).length,2,'anchor '+a);src=src.replace(a,b);}
once('      stonefishV65EvaluateRaw(game) {',`      historyDiagnostic(game,op) {
        loadFromGame(game,1);W.prepareSearch();W.setContempt(0);
        const before=W.debugHistoryContext(),tag=W.historyContextTag();
        if(op==='clear'){W.clearSearchTables();return {before,tag};}
        if(op==='store'){W.debugHistoryStore();return {before,tag,probe:W.debugHistoryProbe()};}
        if(op==='probe')return {before,tag,probe:W.debugHistoryProbe()};
        const rows=[],len=W.prepareSearch();
        const moves=Array.from(memI32.subarray(rootMoveBase,rootMoveBase+len));
        for(const m of moves){
          if(!W.makeMove(m,0,1))throw Error('illegal prepared root');
          const next=W.debugHistoryContext();W.unmakeMove(m,0);
          if(W.debugHistoryContext()!==before)throw Error('unmake context');
          rows.push({m,next});
        }
        return {before,tag,rows,nullRestored:W.debugHistoryNullRoundTrip()};
      },
      stonefishV65EvaluateRaw(game) {`);
once('  scope.getStonefishV65Move = function(game, options = {}) {','  scope.historyDiagnostic=function(game,op){timedEngine||=createEngineInstance();return timedEngine.historyDiagnostic(game,op);};\n  scope.getStonefishV65Move = function(game, options = {}) {');
const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+src+'\n;globalThis.Chess=Chess;',c);
const g=new c.Chess(),play=m=>assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4)}),m);
let checks=0;
for(const m of ['g1f3','g8f6','f3g1','f6g8'])play(m);
c.historyDiagnostic(g,'clear');
const stored=c.historyDiagnostic(g,'store');assert.equal(stored.probe,1);assert.notEqual(stored.before,0);
const noHistory=new c.Chess(g.fen()),cold=c.historyDiagnostic(noHistory,'probe');assert.equal(cold.before,0);assert.notEqual(cold.tag,stored.tag);assert.equal(cold.probe,0);
assert.equal(c.historyDiagnostic(g,'probe').probe,1);
const paths=['b1c3','b8c6','e2e4','e7e5','g1f3','g8f6','f1b5','a7a6','b5c6','d7c6','e1g1'];
for(const step of [...paths,null]){
 const before=g.fen(),hist=JSON.stringify([...g.positionCounts]),test=c.historyDiagnostic(g,'moves');
 assert.equal(test.nullRestored,1);const legal=g.fastMoves();
 for(const a of test.rows){
  const m=legal.find(m=>m.from===(a.m&63)&&m.to===((a.m>>>6)&63)&&(m.promotion||0)===((a.m>>>18)&7));assert.ok(m);
  g._applyRaw(m,true);try{const fresh=c.historyDiagnostic(g,'probe');assert.equal(a.next,fresh.before,JSON.stringify({fen:g.fen(),m}));if(g.halfmove===0)assert.equal(fresh.before,0);checks++;}finally{g._undoRaw();}
 }
 assert.equal(g.fen(),before);assert.equal(JSON.stringify([...g.positionCounts]),hist);
 if(step)play(step);
}
assert.ok(checks>=200);
console.log(JSON.stringify({type:'history-context-parity',checks,distinctHistoryReject:true,sameHistoryAccept:true,nullRestoration:true}));
