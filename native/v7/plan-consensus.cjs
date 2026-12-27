'use strict';
// Default play only. A complete root iteration already compared every move.
// Reuse that comparison and verify the selected move against deeper replies.
module.exports=function consensus(src){
  src=src.replace('const leaders = [];','const leaders = []; let pending = null;')
    .replace('stableIterations < 2 && lastFullDepth', '!pending && stableIterations < 2 && lastFullDepth');
  // Permit a small concession to avoid repeating with a durable advantage.
  src=src.replace('const gain = risk === 3 ? score : 65;',
    'const gain = risk === 3 ? (score>=150 ? Math.max(125,score-25) : score) : 65;');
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
          const defending=prevScore<=-70 && prevScore>=-450;
          const converting=material.endgame && prevScore>=80 && game.halfmove>=6;
          const ready=converting?17:clear?13:defending||tactical||material.endgame?16:15;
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
          const settled=decisive && (clear || prevScore < -450 && bestMove===challenge[0]) && scores.slice(-3).every(s=>s*Math.sign(prevScore)>380);
          if(!confirmed&&!equivalent&&!settled)continue;
          // Probe the leader only. A fail-low invalidates consensus and
          // requires a new full-root iteration. Never return the probe score.
          const contested=secondBestGap<55 || !confirmed || tactical || defending || converting;
          if(contested && Math.abs(prevScore)<550 && !replyChecks){
            const idx=memI32.subarray(rootMoveBase,rootMoveBase+rootLen).indexOf(bestMove);
            if(idx<0)throw Error('Missing root leader');
            const floor=prevScore-(material.endgame?16:24);
            replyChecks++;
            const bound=W.evalCandidate(idx,depth+1,-floor,1-floor,kernelBudget(Infinity));
            if(bound<floor){
              replyFailures++;
              pending=null;
              stableIterations=0;
              continue;
            }
          }
          convergenceExit=true;
          stopReason='consensus';
          if(!replyFailures && focus && Math.abs(prevScore)<250 && !rootInCheck && !danger){
            const alt=plan.rows.filter(r=>r.utility>focus.utility+.32&&!r.plan.draw&&leaders.some(l=>l[0]===r.word))
              .sort((a,b)=>b.utility-a.utility)[0];
            if(alt){
              const idx=memI32.subarray(rootMoveBase,rootMoveBase+rootLen).indexOf(alt.word);
              const lower=prevScore-1,upper=prevScore+2;
              if(idx>=0){
                const sc=W.evalCandidate(idx,depth+1,-upper,-lower,kernelBudget(Infinity));
                if(sc>lower&&sc<upper){bestMove=alt.word;prevScore=sc;stopReason='verified-tie';}
              }
            }
          }
          break;`+src.slice(end);
};
