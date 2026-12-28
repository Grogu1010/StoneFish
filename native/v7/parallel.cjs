'use strict';
// Native only. Explicit diagnostic searches remain identical to serial Scout.
module.exports=function parallel(source){
  const patch=(anchor,value)=>{
    if(!source.includes(anchor))throw Error('Missing parallel hook '+anchor);
    source=source.replace(anchor,value);
  };
  patch('const leaders = [];',`let helperNodes=0,completedWork=0,suggestion=0,verified=0,switched=0,dropRetry=0;
      const lines=[];
      const leaders = [];`);
  // Preserve non-draw bounds only across irreversible replies. Those
  // positions cannot return to pre-reply history. Age still advances.
  patch('if(!(memI32[j]&0xff00))continue;',`
          if(!(memI32[j]&0xff00))continue;
          const score=(memI32[j-1]<<16)>>16;
          if(teamSize>1 && game.halfmove===0 && Math.abs(score)>80 &&
             Math.abs(score)<MATE_BOUND && (memI32[j]&255)<64)continue;`);
  patch('W.setContempt(contempt | 0);',`
      if(confidence && teamSize>1 && material.nonKingPieces>=5){
        // Give a playable imbalance priority over repetition.
        contempt=staticScore < -180 ? 0 : staticScore < 40 ? 24 : material.queens ? 72 : 44;
      }
      W.setContempt(contempt | 0);`);
  // Confidence is based on completed searches. Spend cheap iterations on
  // conversion and defence, ease depth requirements when branching explodes.
  patch('const ready=resistance?18:clear?13:contested?17:tactical||material.endgame?16:15;',`
          const work=nodesRead();
          const cheap=material.endgame && work<365000 && depth<30;
          const salvage=prevScore<120 && prevScore>-560;
          const base=salvage?(resistance||contested?19:18):clear?13:contested?16:tactical||material.endgame?16:15;
          const ready=teamSize===1?(resistance?18:clear?13:contested?17:tactical||material.endgame?16:15):
            cheap?depth+2:work>1800000?Math.max(13,base-3):work>1050000?Math.max(13,base-2):work>600000?Math.max(13,base-1):base;`);
  // Let the parallel pass serve as the confirmation iteration. Serial
  // diagnostics and unstable positions retain the original search path.
  patch('if(verifyLead||depth<ready||leaders.length<4)',`const quietRun=teamSize>1 && stableIterations>=3 && !tactical && !everDropped &&
            !resistance && !rootInCheck && !race && Math.abs(iterDrop)<=10;
          if(verifyLead||depth<(quietRun&&!cheap?Math.max(14,ready-1):ready)||leaders.length<4)`);
  patch('const challenge=pending;',`
          const stablePV=stableIterations>=2 && Math.abs(iterDrop)<=20;
          const closeRace=support>=2 && spread<=22;
          const decided=scores.slice(-3).every(s=>s*Math.sign(prevScore)>380);
          if(teamSize>1 && !lines.length && !decided && depth<targetDepth &&
             (stablePV || closeRace || (pending && pending[0]===bestMove && Math.abs(iterDrop)<=32))){
            const roots=memI32.subarray(rootMoveBase,rootMoveBase+rootLen);
            const leader=roots.indexOf(bestMove);
            if(leader<0)throw Error('Lost principal move');
            const floor=prevScore-(salvage?22:12);
            const count=W.launchTeam(teamSize-1,depth,rootLen,leader,floor);
            if(count){
              const search=(i,d,lo,hi)=>{
                const ext=(memI32[(0xfc0000>>>2)+(roots[i]&4095)]&2)>>>1;
                const score=W.evalCandidate(i,d+ext,-hi,-lo,kernelBudget(Infinity));
                if(score<=-INF)throw Error('Incomplete principal search');
                return score;
              };
              // Only a score inside the window can win. Widen on fail-high.
              const improve=(i,lo)=>{
                const hi=Math.min(INF,Math.max(prevScore,lo)+48);
                const sc=search(i,depth,lo,hi);
                return sc>=hi?search(i,depth,lo,INF):sc;
              };
              let top=improve(leader,floor-1),winner=leader;
              W.finishTeam();
              for(let i=0;i<count;i++){
                const get=k=>W.laneValue(i,k);
                const nodes=(get(3)>>>0)+(get(4)>>>0)*4294967296;
                const word=get(0),d=get(1),score=get(2);
                if(!d||word!==roots[i+Number(i>=leader)])throw Error('Incomplete root pass');
                lines.push({word,depth:d,score,nodes,complete:nodes,lower:score>floor});
                helperNodes+=nodes;
                completedWork+=nodes;
              }
              if(top<floor){
                dropRetry++;
                pending=[bestMove,prevScore,depth];
                continue;
              }
              // Tighten the threshold as each challenger is resolved.
              const rivals=lines.filter(l=>l.lower).sort((a,b)=>b.score-a.score);
              for(const l of rivals){
                verified++;
                const idx=roots.indexOf(l.word);
                if(search(idx,depth,top,top+1)<=top)continue;
                const score=improve(idx,top);
                if(score>top){winner=idx;top=score;}
              }
              // Before a switch or in forcing lines, test the winner against a
              // deeper reply and give the displaced leader a chance to refute it.
              if((winner!==leader || tactical || resistance || (salvage && (everDropped || rootInCheck || iterDrop < -24))) && Math.abs(top)<MATE_BOUND){
                const before=nodesRead(),safe=top-(salvage?18:24);
                const unsafe=search(winner,depth+2,safe-1,safe)<safe;
                const refuted=winner!==leader && search(leader,depth+2,top,top+1)>top;
                probeNodes+=nodesRead()-before;
                extraProbes++;
                if(unsafe||refuted){
                  reopened++;
                  pending=[bestMove,prevScore,depth];
                  continue;
                }
              }
              if(winner!==leader){
                suggestion=roots[winner];
                switched++;
              }
              bestMove=roots[winner];
              prevScore=top;
              completedDepth=lastFullDepth=depth+1;
              fullItersCompleted++;
              convergenceExit=true;
              stopReason=switched?'verified-switch':'verified-root';
              break;
            }
          }
          const challenge=pending;`);
  patch('const totalNodes = nodesRead();','const mainNodes=nodesRead(),totalNodes=mainNodes+helperNodes;');
  patch('const searchInfo = { reuse,','const searchInfo = { mainNodes,helperNodes,completedWork,lines,suggestion,verified,switched,dropRetry,reuse,');
  return source;
};
