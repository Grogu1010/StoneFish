'use strict';
// Default play only. A complete root iteration already compared every move.
// Reuse that comparison and reserve a separate probe for a strategic tie.
module.exports=function consensus(src){
  const start=src.indexOf('          // Count only consecutive completed iterations');
  const end=src.indexOf('\n        }\n      }\n\n      if (recoveredMove)',start);
  if(start<0||end<0)throw Error('Changed confidence loop');
  return src.slice(0,start)+`
          if (reducedRoot) continue;
          const focus=plan.rows.find(r=>r.word===bestMove);
          const decisive=Math.abs(prevScore)>=380 && Math.sign(staticScore)===Math.sign(prevScore);
          const clear=!rootInCheck&&!danger&&(decisive||secondBestGap>=150);
          const tactical=sharp||rootInCheck||focus?.extend||focus?.guard&&secondBestGap<20;
          const ready=clear?10:tactical?13:phase>=8&&Math.abs(prevScore)<160?12:11;
          const prior=leaders.at(-1);
          stableIterations=prior && prior[0]===bestMove ? stableIterations+1 : 0;
          leaders.push([bestMove,prevScore]);
          if(leaders.length>5)leaders.shift();
          if(verifyLead||depth<ready||leaders.length<4)continue;
          const scores=leaders.map(r=>r[1]);
          const spread=Math.max(...scores)-Math.min(...scores);
          const support=leaders.filter(r=>r[0]===bestMove).length;
          const consistent=stableIterations>=(clear?2:3) &&
            (Math.abs(prevScore-prior[1])<=24 || decisive&&scores.slice(-3).every(s=>s* Math.sign(prevScore)>300));
          const split=support>=2 && new Set(leaders.map(r=>r[0])).size<=2 && spread<=32;
          // Persistent uncertainty: require renewed support for the leader or
          // agreement on the outcome across different moves. Never use time or nodes.
          const agreement=leaders.length===5 && ((support>=3&&Math.abs(prevScore-prior[1])<=48)||spread<=18||
            scores.every(s=>s*Math.sign(prevScore)>380));
          if(!consistent&&!split&&!agreement)continue;
          convergenceExit=true;
          stopReason='consensus';
          if(focus && Math.abs(prevScore)<250 && !rootInCheck && !danger){
            const alt=plan.rows.filter(r=>r.utility>focus.utility+.32&&!r.plan.draw)
              .sort((a,b)=>b.utility-a.utility)[0];
            if(alt){
              const idx=memI32.subarray(rootMoveBase,rootMoveBase+rootLen).indexOf(alt.word);
              const lower=prevScore-cfg.tie-1,upper=prevScore+2;
              if(idx>=0){
                const sc=W.evalCandidate(idx,depth,-upper,-lower,kernelBudget(Infinity));
                if(sc>lower&&sc<upper){bestMove=alt.word;prevScore=sc;stopReason='verified-tie';}
              }
            }
          }
          break;`+src.slice(end);
};
