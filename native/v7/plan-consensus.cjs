'use strict';
// Default play only. A complete root iteration already compared every move.
// Reuse that comparison and reserve a separate probe for a strategic tie.
module.exports=function consensus(src){
  src=src.replace('const leaders = [];','const leaders = []; let pending = null, duel = null; let duels=0, reversals=0;')
    .replace('stableIterations < 2 && lastFullDepth', '!pending && stableIterations < 2 && lastFullDepth');
  src=src.replace('const searchInfo = {','const searchInfo = { duels,reversals,');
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
          const contested=Math.abs(prevScore)<300 && (tactical||secondBestGap<40||everDropped);
          const ready=clear?13:contested?17:tactical||material.endgame?16:15;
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
          const settled=scores.slice(-3).every(s=>s*Math.sign(prevScore)>380);
          if(!confirmed&&!equivalent&&!settled)continue;
          // Reopen the full move list if an independent challenger wins
          // a deeper comparison. Never play a move on a scout bound alone.
          if(!settled && !duel && contested && !rootInCheck){
            const roots=memI32.subarray(rootMoveBase,rootMoveBase+rootLen);
            const recent=leaders.slice().reverse().find(l=>l[0]!==bestMove);
            const challenger=plan.rows.filter(r=>r.word!==bestMove&&!r.plan.draw)
              .map(r=>({r,rank:4*Number(r.word===recent?.[0])+2*Number(r.word===roots[1])
                +Number(!!r.extend)+Number(!!r.guard)+r.utility}))
              .sort((a,b)=>b.rank-a.rank)[0]?.r;
            if(challenger){
              const a=roots.indexOf(bestMove),b=roots.indexOf(challenger.word);
              if(a<0||b<0)throw Error('Missing duel move');
              duels++;
              const lead=W.evalCandidate(a,depth,-prevScore-48,48-prevScore,kernelBudget(Infinity));
              const threshold=Math.max(prevScore-48,Math.min(prevScore+48,lead));
              const rival=W.evalCandidate(b,depth,-threshold-1,-threshold,kernelBudget(Infinity));
              duel={lead,rival};
              if(rival>threshold||lead<=prevScore-48){
                reversals++;
                pending=null;
                continue;
              }
            }
          }
          convergenceExit=true;
          stopReason='consensus';
          if(!duel && focus && Math.abs(prevScore)<250 && !rootInCheck && !danger){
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
