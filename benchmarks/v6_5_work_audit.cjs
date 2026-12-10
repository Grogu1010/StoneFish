'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const fixtures=require('./v6_5_deep_replay.json');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const original=fs.readFileSync(process.argv[2],'utf8');
function instrument(src){
 function patch(from,to){assert.equal(src.split(from).length,2,'Anchor mismatch '+from);src=src.replace(from,to);}
 patch('let aspirationResearches = 0;', 'let aspirationResearches = 0;\n      const workAudit={completed:0,failedWindow:0,aborted:0,steps:0,failedSteps:0,abortedSteps:0};');
 patch('const dn = W.getNodeCount() - nodesBefore;', `const dn = W.getNodeCount() - nodesBefore;
          const returnedScore=memI32[outBase+1];
          workAudit.steps++;
          if(aborted){workAudit.aborted+=dn;workAudit.abortedSteps++;}
          else if((returnedScore<=alpha&&alpha>-INF)||(returnedScore>=beta&&beta<INF)){
            workAudit.failedWindow+=dn;workAudit.failedSteps++;
          }else workAudit.completed+=dn;`);
 patch('        aspirationResearches,','        aspirationResearches,\n        workAudit,');
 return src;
}
function context(source){
 const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext(common+'\n;\n'+source+'\n;globalThis.Chess=Chess;',c);return c;
}
const c=context(instrument(original)), totals={};
let totalNodes=0,proofNodes=0;
for(const f of fixtures){
 const g=new c.Chess();
 const move=m=>assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);
 f.opening.split(' ').forEach(move);g.armxObservationStartPly=g.historyStack.length;f.moves.forEach(move);
 c.stonefishV65ResetSearch();
 const fen=g.fen(),history=JSON.stringify([...g.positionCounts]),t=performance.now();
 const m=c.getStonefishV65Move(g),ms=performance.now()-t,s=c.SF65_LAST_SEARCH;
 assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),history);assert.ok(m&&g.move(m));
 assert.ok(s.workAudit);
 totalNodes+=s.nodes;proofNodes+=s.allRivalNodes;
 for(const [k,v] of Object.entries(s.workAudit))totals[k]=(totals[k]||0)+v;
 assert.ok(s.workAudit.completed+s.workAudit.failedWindow+s.workAudit.aborted+s.allRivalNodes<=s.nodes);
 console.log(JSON.stringify({type:'replay',gameId:f.gameId,ply:f.ply,observed:f.observed,ms,score:s.score,depth:s.fullRootDepth,sharp:s.sharpContext,converged:s.convergenceExit,attempts:s.allRivalAttempts,nodes:s.nodes,proofNodes:s.allRivalNodes,work:s.workAudit}));
}
console.log(JSON.stringify({type:'summary',fixtures:fixtures.length,totalNodes,proofNodes,totals,otherNodes:totalNodes-proofNodes-totals.completed-totals.failedWindow-totals.aborted,note:'Cold diagnostic. Failed/aborted search may still provide reusable TT entries or useful partial information; these counts are not guaranteed savings.'}));
