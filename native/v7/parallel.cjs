'use strict';
// Native only. Explicit diagnostic searches remain identical to serial Scout.
module.exports=function parallel(source){
  const patch=(anchor,value)=>{
    if(!source.includes(anchor))throw Error('Missing parallel hook '+anchor);
    source=source.replace(anchor,value);
  };
  patch('const leaders = [];',`let originalChoice=null,activityTests=0,activitySwitch=false,activityNodes=0; let helperNodes=0,completedWork=0,suggestion=0,verified=0,switched=0,dropRetry=0;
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
        contempt=staticScore < -260 ? 12 : material.queens ? 90 : 58;
      }
      W.setContempt(contempt | 0);`);
  // Confidence is based on completed searches. Spend cheap iterations on
  // conversion and defence, ease depth requirements when branching explodes.
  patch('const ready=resistance?18:clear?13:contested?17:tactical||material.endgame?16:15;',`
          const work=nodesRead();
          const cheap=material.endgame && work<830000 && depth<30;
          const salvage=prevScore<310 && prevScore>-840;
          const base=salvage?(resistance||contested?20:19):clear?13:contested?16:tactical||material.endgame?16:15;
          const ready=teamSize===1?(resistance?18:clear?13:contested?17:tactical||material.endgame?16:15):
            cheap?depth+2:work>2650000?Math.max(13,base-3):work>1680000?Math.max(13,base-2):work>950000?Math.max(13,base-1):base;`);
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
            // In difficult positions keep credible attacking moves in the
            // shortlist even when a quiet defence has a slightly higher bound.
            const latitude=prevScore < -150 ? 24 : prevScore < 85 && enemyQueen ? 10 : 0;
            const floor=prevScore-(salvage?latitude+12:12);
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
              // Only consider moves that survived the full parallel pass.
              // Prefer keeping heavy pieces, restricting checks and creating
              // threats. Require a fresh principal search inside the margin.
              let practical=false;
              if(latitude && top<85 && top>-750 && !rootInCheck && !race){
                const row=i=>plan.rows.find(r=>r.word===roots[i]);
                const pressure=r=>{
                  const {reply,v,m}=r.plan;
                  const victim=Math.abs(game.boardState[m.to]);
                  return 2*Number(!!v[138])+2*Number(!!v[149])+
                    Math.min(2,Math.max(-2,r.utility))-
                    Math.min(4,reply.checks+0.5*reply.threats)-
                    Number(victim>=4)*2-Math.min(40,reply.count)/16;
                };
                const current=row(winner);
                if(current){
                  const baseline=pressure(current);
                  const options=rivals.map(l=>roots.indexOf(l.word))
                    .filter(i=>i!==winner && row(i) && !row(i).plan.draw)
                    .map(i=>({i,gain:pressure(row(i))-baseline}))
                    .filter(o=>o.gain>1).sort((a,b)=>b.gain-a.gain);
                  for(const {i,gain} of options.slice(0,2)){
                    const limit=top-Math.min(latitude,Math.floor(8*gain));
                    if(search(i,depth,limit-1,limit)<limit)continue;
                    const exact=improve(i,limit-1);
                    if(exact<limit || search(i,depth+1,limit-1,limit)<limit)continue;
                    winner=i;top=exact;practical=true;break;
                  }
                }
              }
              // Before a switch or in forcing lines, test the winner against a
              // deeper reply and give the displaced leader a chance to refute it.
              if((winner!==leader || tactical || resistance) && Math.abs(top)<MATE_BOUND){
                const before=nodesRead(),safe=top-24;
                const ceiling=top+(practical?latitude:0);
                const unsafe=search(winner,depth+2,safe-1,safe)<safe;
                const refuted=winner!==leader && search(leader,depth+2,ceiling,ceiling+1)>ceiling;
                probeNodes+=nodesRead()-before;
                extraProbes++;
                if(unsafe||refuted){
                  reopened++;
                  pending=[bestMove,prevScore,depth];
                  continue;
                }
              }
              // Gravity B: when the normal pass would keep the leader, look
              // for a harder defence to find across two consecutive depths.
              if(winner===leader && !rootInCheck && !race && material.queens &&
                 top<=-105 && top>=-550 && scores.slice(-3).every(s=>s<=-80)
                 && rivals.length && depth<=21){
                const row=i=>plan.rows.find(r=>r.word===roots[i]).plan;
                const activity=({v,reply,m,check})=>
                  Math.min(3,Math.max(-3,v[131]||0))+
                  Math.min(2,v[133]||0)+Number(!!v[138])+Number(!!v[141])+
                  Number(!!v[149])-Math.min(3,reply.checks+reply.threats*.5)-
                  (reply.refund && m.captured>=2 ? (m.captured===5?4:2):0)-
                  Number(check && reply.count===1);
                const base=activity(row(leader));
                const choices=rivals.map(l=>roots.indexOf(l.word))
                  .filter(i=>i!==leader && !row(i).draw && !row(i).sacrifice)
                  .map(i=>({i,gain:activity(row(i))-base}))
                  .filter(x=>x.gain>=2).sort((a,b)=>b.gain-a.gain);
                if(choices.length){
                  const old=decodeMoveToPublic(game,roots[leader]);
                  originalChoice=old.from+old.to+(old.promotion||'');
                  const before=nodesRead();
                  for(const {i,gain} of choices.slice(0,2)){
                    activityTests++;
                    const floorB=top-Math.min(20,Math.floor(gain*5));
                    if(search(i,depth,floorB-1,floorB)<floorB)continue;
                    const exact=improve(i,floorB-1);
                    if(exact<floorB || search(i,depth+1,floorB-1,floorB)<floorB)continue;
                    if(search(leader,depth+1,top,top+1)>top)break;
                    winner=i;top=exact;practical=true;activitySwitch=true;break;
                  }
                  activityNodes=nodesRead()-before;
                }
              }
              if(winner!==leader){
                suggestion=roots[winner];
                switched++;
              }
              counterplay=practical;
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
  patch('const searchInfo = { reuse,','const searchInfo = { originalChoice,activityTests,activitySwitch,activityNodes,mainNodes,helperNodes,completedWork,lines,suggestion,verified,switched,dropRetry,reuse,');
  // A queen-on draw used to score below the -50 guard and never reach
  // cycleExit. Allow a fresh line if it clears the draw by a real margin.
  patch('prevScore >= -50 && Math.abs(prevScore)', 
    '(prevScore >= -50 || (teamSize>1 && confidence && prevScore===-contempt)) && Math.abs(prevScore)');
  patch('if (risk === 3 && score === draw && (pieces < 3 || pieces + pawns <= 0))',
    'const playable=teamSize>1 && score===draw && staticScore>=-120 && depth>=15 && pieces+pawns>=-1 && draw<=-35; if (!playable && risk === 3 && score === draw && (pieces < 3 || pieces + pawns <= 0))');
  patch('const floor = tie ? draw : gain;', 'const floor = playable ? draw+16 : tie ? draw : gain;');
  patch('if (tie && (!tied', 'if ((playable || tie) && (!tied');
  return source;
};
