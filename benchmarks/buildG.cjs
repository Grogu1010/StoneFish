'use strict';
const fs=require('node:fs');
const original=fs.readFileSync('models/dev/v6_7_d_fast.js','utf8');
fs.writeFileSync('fast.js',original);
for(const name of ['guarded','active']){
 let src=original;
 function edit(a,b){
  if(src.split(a).length!==2)throw Error('Anchor changed '+a);
  src=src.replace(a,b);
 }
 // High material and active queens make shallow stability unreliable.
 // Keep full-root sweeps in close openings and investigate the leading
 // move two plies deeper before trusting a learned exit in contested play.
 edit('let learnedExit = false',`const crowded = material.phase>=19 && material.queens===2;
      // Preserve quick development while the centre is quiet. Trigger on
      // actual contact or disruption, regardless of the move number.
      const contact = game.fastMoves().some(m=>m.captured>1 || (m.captured && Math.abs(game.boardState[m.from])===1));
      const developing = crowded && (exposed || contact || Math.abs(staticScore)>90);
      let challenges = 0, refuted = 0;
      let learnedExit = false`);
 edit('convergenceExit, learnedExit, race,','convergenceExit, learnedExit, challenges, refuted, race,');
 edit('const verifyLead = unsettled', 'const verifyLead = (developing && lastFullDepth < 17 && Math.abs(prevScore)<180) || unsettled');
 edit('if (depth>unstableUntil',`if ((!developing || depth>=17 || Math.abs(prevScore)>=180) && depth>unstableUntil`);
 edit('learnedExit=convergenceExit=true;\n              break;',`const contest = Math.abs(prevScore)<200 && (developing ||
                (!crowded && (contact || exposed || sharp || diff>10 || completedRootRun<5)) ||
                Math.abs(prevScore-staticScore)>85);
              if (!contest) {
                learnedExit=convergenceExit=true;
                break;
              }
              if (challenges===0 && depth+2<=targetDepth && memI32[rootMoveBase]===bestMove) {
                const room=searchDeadline-performance.now();
                const limit=Math.min(hardNodeLimit,W.getNodeCount()+Math.floor(Math.min(room*0.26,175)*estNodesPerMs));
                if(room>90 && limit>W.getNodeCount()+512){
                  challenges++;
                  const floor=prevScore-18;
                  const bound=W.evalCandidate(0,depth+1,-floor,1-floor,limit);
                  if(W.getNodeCount()<limit && performance.now()<searchDeadline && Math.abs(bound)<INF){
                    if(bound>=floor){
                      verifiedLeaderDepth=Math.max(verifiedLeaderDepth,depth+2);
                      learnedExit=convergenceExit=true;
                      break;
                    }
                    refuted++;
                    unstableUntil=Math.max(unstableUntil,depth+2);
                  }
                }
              }`);
 // Save work on stable decisive scores and quiet pawnless endings.
 edit('largeEdge ? 0.34 :', 'largeEdge ? 0.23 :');
 edit('const quietEnding =',`if(natural && !unsettled && !rootInCheck && !race && !replyFailures &&
            lastFullDepth===completedDepth && completedRootRun>=3 && elapsed>=85 &&
            Math.abs(prevScore-prevPrevScore)<=12 && game.halfmove<85 &&
            ((decisive && lastFullDepth>=13) ||
             (material.endgame && !enemyQueen && material.nonKingPieces<=6 &&
              game.halfmove>=10 && lastFullDepth>=18 && Math.abs(prevScore)<=25 &&
              !game.boardState.some(p=>Math.abs(p)===1)))) {
          forecastExit=convergenceExit=true;
          break;
        }
        const quietEnding =`);
 if(name==='active'){
  // Shrink only the noisy middlegame minor-piece and king residuals.
  // Maintain the existing endgame tables and mirrored colour symmetry.
  edit('+=correction[j];','+=Math.round(correction[j]*((t===2||t===3||t===6)?0.65:1));');
  edit('let nMg = Math.round(center * 4);','let nMg = Math.round(center * 4) - (r===0?6:0);');
  edit('let bMg = Math.round(center * 4) + r * 2;','let bMg = Math.round(center * 4) + r * 2 - (r===0?6:0);');
 }
 src=src.replaceAll('ultra-v67-d-fast','ultra-v67-g-'+name).replace('v6.7 D fast','v6.7 G '+name);
 fs.writeFileSync(name+'.js',src);
}
