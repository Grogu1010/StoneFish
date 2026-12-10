'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const fixtures=require('./v6_5_deep_replay.json');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const original=fs.readFileSync(process.argv[2],'utf8');
function instrument(src){
 function patch(from,to){assert.equal(src.split(from).length,2,'Anchor mismatch '+from);src=src.replace(from,to);}
 patch('let allRivalAttempts = 0;', 'let allRivalAttempts = 0;\n      const proofBlocks = Object.create(null);');
 const gate=src.includes('const evasionProof =')?'(!rootInCheck || evasionProof)':'!rootInCheck';
 const from='if (adaptive && rootGuard && '+gate+' && proofStable && (allRivalAttempts === 0 || retryCloseProof)';
 patch(from,`if (adaptive && lastFullDepth >= 10) {
          const checks={check:${gate},stable:proofStable,retry:allRivalAttempts===0||retryCloseProof,
            full:completedDepth===lastFullDepth,leader:bestMove===prevBestMove,run:completedRootRun>=3,
            score:prevScore<MATE_BOUND,drift:Math.abs(prevScore-prevPrevScore)<=18,
            evidence:dominance||closeProof||tightClose,window:elapsed>=120&&elapsed<fullMaxTimeMs*0.65,
            remaining:searchDeadline-now>=100,root:memI32[rootMoveBase]===bestMove,count:rootLen<=48};
          for(const [k,v] of Object.entries(checks))if(!v)proofBlocks[k]=(proofBlocks[k]||0)+1;
          const failing=Object.keys(checks).filter(k=>!checks[k]);
          if(failing.length===1){const k='sole_'+failing[0];proofBlocks[k]=(proofBlocks[k]||0)+1;}
          proofBlocks.iterations=(proofBlocks.iterations||0)+1;
        }
        `+from);
 patch('        allRivalAttempts,','        allRivalAttempts,\n        proofBlocks,');
 return src;
}
function context(source){
 const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext(common+'\n;\n'+source+'\n;globalThis.Chess=Chess;',c);return c;
}
const c=context(instrument(original)), totals={};
let coldMs=0,warmMs=0,coldConverged=0,warmConverged=0;
for(const f of fixtures){
 for(const warm of [false,true]){
 const g=new c.Chess();
 const move=m=>assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);
 f.opening.split(' ').forEach(move);g.armxObservationStartPly=g.historyStack.length;c.stonefishV65ResetSearch();
 const warmStart=Math.max(0,f.moves.length-8);
 for(let i=0;i<f.moves.length;i++){
   if(warm&&i>=warmStart&&(f.moves.length-i)%2===0){
     const before=g.fen(),counts=JSON.stringify([...g.positionCounts]);
     const suggestion=c.getStonefishV65Move(g);
     assert.ok(suggestion);
     assert.equal(g.fen(),before);
     assert.equal(JSON.stringify([...g.positionCounts]),counts);
   }
   move(f.moves[i]);
 }
 const fen=g.fen(),history=JSON.stringify([...g.positionCounts]),t=performance.now();
 const m=c.getStonefishV65Move(g),ms=performance.now()-t,s=c.SF65_LAST_SEARCH;
 assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),history);assert.ok(m&&g.move(m));
 if(warm){warmMs+=ms;warmConverged+=Number(!!s.convergenceExit);}else{coldMs+=ms;coldConverged+=Number(!!s.convergenceExit);}
 for(const [k,v] of Object.entries(s.proofBlocks||{})){const key=(warm?'warm_':'cold_')+k;totals[key]=(totals[key]||0)+v;}
 console.log(JSON.stringify({type:'replay',warm,gameId:f.gameId,ply:f.ply,observed:f.observed,ms,score:s.score,depth:s.fullRootDepth,sharp:s.sharpContext,converged:s.convergenceExit,attempts:s.allRivalAttempts,blocks:s.proofBlocks}));
 }
}
console.log(JSON.stringify({type:'summary',fixtures:fixtures.length,coldMs,warmMs,coldConverged,warmConverged,totals,note:'Warm replay primes four earlier same-side searches along actual recorded history, not exact original live cache. Development diagnostics only.'}));
