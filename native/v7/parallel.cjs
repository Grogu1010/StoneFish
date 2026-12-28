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
  patch("convergenceExit=true;\n          stopReason='consensus';",`
          // Split the final iteration only after ordinary convergence and probes.
          // The principal move gets a full score while helpers test every rival.
          if(teamSize>1 && !lines.length && !settled && depth<targetDepth){
            const roots=memI32.subarray(rootMoveBase,rootMoveBase+rootLen);
            const leader=roots.indexOf(bestMove);
            if(leader<0)throw Error('Lost principal move');
            const floor=prevScore-12;
            const count=W.launchTeam(teamSize-1,depth,rootLen,leader,floor);
            if(count){
              const exact=i=>{
                const ext=(memI32[(0xfc0000>>>2)+(roots[i]&4095)]&2)>>>1;
                const score=W.evalCandidate(i,depth+ext,-INF,INF,kernelBudget(Infinity));
                if(score<=-INF)throw Error('Incomplete principal search');
                return score;
              };
              let top=exact(leader),winner=bestMove;
              W.finishTeam();
              for(let i=0;i<count;i++){
                const get=k=>W.laneValue(i,k);
                const nodes=(get(3)>>>0)+(get(4)>>>0)*4294967296;
                const word=get(0),d=get(1),score=get(2);
                if(!d||word!==roots[i+Number(i>=leader)])throw Error('Incomplete root sweep');
                lines.push({word,depth:d,score,nodes,complete:nodes,lower:score>floor});
                helperNodes+=nodes;
                completedWork+=nodes;
              }
              // Below the floor even fail-low rivals could win. Reopen the
              // whole root with a fresh window instead of trusting those bounds.
              if(top<floor){
                dropRetry++;
                pending=null;
                continue;
              }
              for(const l of lines){
                if(!l.lower)continue;
                verified++;
                const score=exact(roots.indexOf(l.word));
                if(score>top){winner=l.word;top=score;}
              }
              if(winner!==bestMove){
                suggestion=winner;
                switched++;
              }
              bestMove=winner;
              prevScore=top;
              completedDepth=lastFullDepth=depth+1;
              fullItersCompleted++;
              convergenceExit=true;
              stopReason=switched?'verified-switch':'verified-root';
              break;
            }
          }
          convergenceExit=true;
          stopReason='consensus';`);
  patch('const totalNodes = nodesRead();','const mainNodes=nodesRead(),totalNodes=mainNodes+helperNodes;');
  patch('const searchInfo = { reuse,','const searchInfo = { mainNodes,helperNodes,completedWork,lines,suggestion,verified,switched,dropRetry,reuse,');
  return source;
};
