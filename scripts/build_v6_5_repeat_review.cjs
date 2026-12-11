'use strict';
// Review a repetition-permitting root move only when a non-repeating
// alternative can match its same-depth live-search score. No draw rule,
// contempt, default deadline or native search change.
const fs=require('node:fs'),path=require('node:path');
function repetitionRisk(game,raw){
 if(!raw)return true;
 game._applyRaw(raw,true);
 try{
  if((game.positionCounts.get(game.fastPositionKey())||0)>=3&&!game.in_checkmate())return true;
  if(game.game_over())return !game.in_checkmate();
  // Irreversible moves cannot recreate a position from the prior epoch.
  if(raw.piece===1||raw.captured||raw.promotion)return false;
  for(const reply of game.fastMoves()){
   if(reply.piece===1||reply.captured||reply.promotion)continue;
   game._applyRaw(reply,true);
   try{
    if((game.positionCounts.get(game.fastPositionKey())||0)>=3&&!game.in_checkmate())return true;
   }finally{game._undoRaw();}
  }
  return false;
 }finally{game._undoRaw();}
}
function patchSource(src){
 const anchor="      const hitsAfter = W.getEvalHits();";
 if(src.split(anchor).length!==2)throw Error('RepeatReview anchor missing or ambiguous');
 const body=`      // An equal-or-better non-repeating alternative may keep a drawish
      // game alive. Never discard a valid saving draw merely to prolong play.
      let repeatReview=0,repeatAlternatives=0,repeatChanged=0,repeatReviewDepth=0;
      if(adaptive&&!recoveredMove&&rootGuard&&lastFullDepth>=12&&completedDepth===lastFullDepth
        &&prevScore>=-25&&prevScore<MATE_BOUND&&game.halfmove>=6
        &&searchDeadline-performance.now()>=60&&W.getNodeCount()+4096<hardNodeLimit
        &&[...game.positionCounts.values()].some(n=>n>=2)){
        const risk=(${repetitionRisk.toString()});
        const legal=game.fastMoves();
        const leaderRaw=matchRawMove(legal,bestMove);
        if(risk(game,leaderRaw)){
          repeatReview++;
          let li=-1;
          for(let i=0;i<rootLen;i++)if(memI32[rootMoveBase+i]===bestMove){li=i;break;}
          const remaining=searchDeadline-performance.now();
          const limit=Math.min(hardNodeLimit,W.getNodeCount()+Math.floor(remaining*estNodesPerMs*0.6));
          const rd=Math.max(lastFullDepth,verifiedRootDepth)-1;
          repeatReviewDepth=rd+1;
          if(li>=0&&remaining>=60&&W.getNodeCount()+4096<limit){
            const leader=W.evalCandidate(li,rd,-INF,INF,limit);
            if(leader>-INF&&Math.abs(leader)<MATE_BOUND){
              let reviewedBest=Math.max(0,leader);
              for(let i=0;i<Math.min(rootLen,8);i++){
                if(i===li)continue;
                if(performance.now()>=searchDeadline||W.getNodeCount()>=limit)break;
                const challenger=memI32[rootMoveBase+i],raw=matchRawMove(legal,challenger);
                if(risk(game,raw))continue;
                repeatAlternatives++;
                const score=W.evalCandidate(i,rd,-INF,INF,limit);
                if(score<=-INF)break;
                if(score>=reviewedBest){
                  repeatChanged=1;
                  reviewedBest=score;
                  bestMove=challenger;prevScore=score;
                }
              }
            }
          }
        }
      }
`;
 src=src.replace(anchor,body+anchor);
 const stats='        boundedRegretExits,';
 if(src.split(stats).length!==2)throw Error('RepeatReview stats anchor');
 return src.replace(stats,stats+'\n        repeatReview,repeatAlternatives,repeatChanged,repeatReviewDepth,');
}
if(require.main===module){
 const p=path.join(__dirname,'..','models','v6_5.js');
 fs.writeFileSync(p,patchSource(fs.readFileSync(p,'utf8')));
}
module.exports={repetitionRisk,patchSource};
