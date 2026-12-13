'use strict';
// Capture only completed full root iterations. Search inputs remain natural.
function instrument(source,body){
 const insert=(anchor,code)=>{
   if(source.split(anchor).length!==2)throw Error('Anchor changed: '+anchor);
   source=source.replace(anchor,code+'\n'+anchor);
 };
 insert('let defensiveProofAttempts = 0', 'let priorSwing=0, lastRetries=0;');
 insert('if (Math.abs(prevScore) > MATE_BOUND) break;',`
        if (natural && !reducedRoot && Math.abs(prevScore)<MATE_BOUND) {
          const diff = Math.abs(prevScore-prevPrevScore);
          const retried = aspirationResearches > lastRetries;
          const elapsedMs = performance.now()-started;
          if (depth>=10 && completedRootRun>=2 && game.halfmove<85 && !replyFailures && !retried) {
            const features = [
              1, Math.min(24,depth)/20, Math.min(8,completedRootRun)/8,
              Math.min(diff,60)/60, Math.min(priorSwing,60)/60,
              Math.min(secondBestGap,160)/160, Math.min(Math.abs(prevScore),600)/600,
              Math.min(rootLen,50)/50, +rootInCheck, +sharp, +exposed,
              +race, +material.endgame, +enemyQueen, +(prevScore<0),
              Math.min(Math.abs(staticScore-prevScore),300)/300,
              Math.min(aspirationResearches,5)/5, Math.min(rootHint,24)/24,
              Math.min(previousGrowth,6)/6, +(secondBestGap===0), +(prevScore===-contempt),
              +(game.halfmove>=8), +(Math.abs(prevScore)<70), +(completedRootRun>=5 && diff<=10)
            ];
            ${body}
          }
          priorSwing=diff;lastRetries=aspirationResearches;
        }
 `);
 return source;
}
module.exports=instrument;
