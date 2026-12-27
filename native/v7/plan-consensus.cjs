'use strict';
// Default play only. A complete root iteration already compared every move.
// Reuse that comparison and reserve a separate probe for a strategic tie.
module.exports=function consensus(src){
  src=src.replace('const leaders = [];','const leaders = []; let pending = null;')
    .replace('stableIterations < 2 && lastFullDepth', '!pending && stableIterations < 2 && lastFullDepth');
  const start=src.indexOf('          // Count only consecutive completed iterations');
  const end=src.indexOf('\n        }\n      }\n\n      if (recoveredMove)',start);
  if(start<0||end<0)throw Error('Changed confidence loop');
  return src.slice(0,start)+`
          if (reducedRoot) continue;
          const focus=plan.rows.find(r=>r.word===bestMove);
          const decisive=Math.abs(prevScore)>=380 && Math.sign(staticScore)===Math.sign(prevScore);
          // Cheap conversions require positive evidence over several depths.
          // Losing positions still need time to search for defensive resources.
          const clear=decisive && prevScore>500 && !rootInCheck && !danger && !race;
          const tactical=sharp||race||focus?.extend||focus?.guard&&secondBestGap<20;
          const ready=clear?13:tactical||material.endgame?16:15;
          const prior=leaders.at(-1);
          stableIterations=prior && prior[0]===bestMove ? stableIterations+1 : 0;
          leaders.push([bestMove,prevScore]);
          if(leaders.length>5)leaders.shift();
          if(verifyLead||depth<ready||leaders.length<4){pending=null;continue;}
          const scores=leaders.map(r=>r[1]);
          const spread=Math.max(...scores)-Math.min(...scores);
          const support=leaders.filter(r=>r[0]===bestMove).length;
          // Challenge the provisional winner with a deeper full-root search.
          // If it flips, require another pass unless the contenders have traded
          // places at nearly identical scores over multiple full searches.
          const challenge=pending;
          pending=[bestMove,prevScore,depth];
          if(!challenge||challenge[2]!==depth-1)continue;
          const delta=prevScore-challenge[1];
          const confirmed=bestMove===challenge[0] && Math.abs(delta)<=32;
          const equivalent=support>=2 && spread<=22;
          const settled=decisive && scores.slice(-3).every(s=>s*Math.sign(prevScore)>380);
          if(!confirmed&&!equivalent&&!settled)continue;
          convergenceExit=true;
          stopReason='consensus';
          if(focus && Math.abs(prevScore)<250 && !rootInCheck && !danger){
            const alt=plan.rows.filter(r=>r.utility>focus.utility+.32&&!r.plan.draw&&leaders.some(l=>l[0]===r.word))
              .sort((a,b)=>b.utility-a.utility)[0];
            if(alt){
              const idx=memI32.subarray(rootMoveBase,rootMoveBase+rootLen).indexOf(alt.word);
              const lower=prevScore-1,upper=prevScore+2;
              if(idx>=0){
                const sc=W.evalCandidate(idx,depth,-upper,-lower,kernelBudget(Infinity));
                if(sc>lower&&sc<upper){bestMove=alt.word;prevScore=sc;stopReason='verified-tie';}
              }
            }
          }
          break;`+src.slice(end);
};
