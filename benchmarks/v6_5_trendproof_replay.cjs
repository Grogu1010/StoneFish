'use strict';
// Record the natural root-search trajectory without stopping early.
// This is a diagnostic, not evidence that an earlier decision is safe.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {fixtures}=require('./v6_5_oracle_fixtures.json');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
let src=fs.readFileSync(process.argv[2],'utf8');
function patch(from,to){assert.equal(src.split(from).length,2,'Trajectory anchor mismatch '+from);src=src.replace(from,to);}
patch('let aspirationResearches = 0;', 'let aspirationResearches = 0;\n      const trajectory=[];');
const update='secondBestGap = iterSecondScore > -INF ? Math.max(0, iterBestScore - iterSecondScore) : 0;';
patch(update,update+`
        trajectory.push({depth,full:lastFullDepth,run:completedRootRun,score:prevScore,
          gap:secondBestGap,drift:Math.abs(prevScore-prevPrevScore),ms:performance.now()-started,
          nodes:W.getNodeCount(),reduced:reducedRoot,move:bestMove});
`);
patch('        aspirationResearches,',`        aspirationResearches,
        trajectory:trajectory.map(t=>({...t,move:game._alg(t.move&63)+game._alg((t.move>>>6)&63)+(((t.move>>>18)&7)?game._typeChar((t.move>>>18)&7):'')})),`);
const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
vm.runInContext(common+'\n;\n'+src+'\n;globalThis.Chess=Chess;',c);
const rows=[];
for(let i=0;i<fixtures.length;i++){
 const f=fixtures[i],g=new c.Chess();
 const history=[f.opening,f.moves].filter(Boolean).join(' ').split(' ');
 const move=m=>assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);
 f.opening.split(' ').forEach(move);g.armxObservationStartPly=g.historyStack.length;
 if(f.moves)f.moves.split(' ').forEach(move);
 c.stonefishV65ResetSearch();
 const fen=g.fen(),counts=JSON.stringify([...g.positionCounts]),t=performance.now();
 const m=c.getStonefishV65Move(g),ms=performance.now()-t,s=c.SF65_LAST_SEARCH;
 assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),counts);assert.ok(m&&g.move(m));
 const chosen=m.from+m.to+(m.promotion||''),path=s.trajectory||[];
 let stableSuffix=null;
 for(let j=path.length-1;j>=0&&path[j].move===chosen;j--)stableSuffix=path[j];
 const row={type:'trajectory',i,gameId:f.gameId,kind:f.kind,recorded:f.played,chosen,ms,nodes:s.nodes,score:s.score,sharp:s.sharpContext,check:s.rootInCheck,converged:s.convergenceExit,trendAttempts:s.trendProofAttempts||0,trendConfirmed:s.trendProofConfirmed||0,stableSuffixMs:stableSuffix?.ms??null,stableSuffixDepth:stableSuffix?.full??null,path};
 rows.push(row);console.log(JSON.stringify(row));
}
const eligible=rows.filter(r=>r.stableSuffixMs!==null),sum=(rs,k)=>rs.reduce((s,r)=>s+r[k],0);
console.log(JSON.stringify({type:'summary',positions:rows.length,trendAttempts:sum(rows,'trendAttempts'),trendConfirmed:sum(rows,'trendConfirmed'),eligible:eligible.length,totalMs:sum(rows,'ms'),eligibleTotalMs:sum(eligible,'ms'),hindsightStableSuffixMs:sum(eligible,'stableSuffixMs'),hindsightAgreement:rows.filter(r=>r.chosen===r.recorded).length,note:'Stable suffix is hindsight; cannot be used as a live early-stop rule. Cold replay, not exact match state.'}));
