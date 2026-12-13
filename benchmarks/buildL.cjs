'use strict';
const fs=require('node:fs');
const original=fs.readFileSync('models/dev/v6_7_j_sprint.js','utf8');
fs.writeFileSync('sprint.js',original);
for(const name of ['reserve','counter']){
 let code=original;
 function edit(a,b){
  if(code.split(a).length!==2)throw Error('Anchor '+a);
  code=code.replace(a,b);
 }
 // A material windfall can be temporary if a pawn has a clear promotion route.
 edit('const race = natural && (queensAndPawns || advancedPawn) && Math.abs(staticScore) < 450;',
 `const runner = natural && advancedPawn && game.boardState.some((p,sq)=>{
        if(Math.abs(p)!==1)return false;
        const rank=p>0?sq>>3:7-(sq>>3);
        if(rank<5)return false;
        for(let t=sq+8*p;t>=0&&t<64;t+=8*p)if(game.boardState[t])return false;
        return rank===6 || (p!==game.side && staticScore>0) || Math.abs(staticScore)<700;
      });
      const race = runner || (natural && queensAndPawns && Math.abs(staticScore)<450);`);
 edit('const fullMaxTimeMs =','let recovery=false;\n      let fullMaxTimeMs =');
 edit('startingDepth, stableExit,','startingDepth, recovery, runner, stableExit,');
 // Restore the discounted allowance once a supposedly decisive root
 // proves close. Preserve the normal hard node safeguard.
 edit('if(natural && depth >= 10 && (iterBestScore <= alpha ||',`if(natural && !recovery && depth>=10 && largeEdge && !race &&
             Math.abs(iterBestScore)<260 && Math.abs(iterBestScore-staticScore)>300){
            recovery=true;
            fullMaxTimeMs=Math.max(fullMaxTimeMs,baseTimeMs*0.46);
            maxTimeMs=fullMaxTimeMs;
            searchDeadline=startTime+maxTimeMs;
            unstableUntil=Math.max(unstableUntil,depth+2);
          }
          if(natural && depth >= 10 && (iterBestScore <= alpha ||`);
 // Require a completed verification before cutting a close contested search short.
 edit('lastFullDepth>=minDepth-1 && completedRootRun>=2 &&',
      'lastFullDepth>=minDepth-1 && completedRootRun>=2 && (!contested || Math.abs(prevScore)>175 || lastFullDepth>=16) &&');
 edit('if (leaderScore > -INF) {','if (leaderScore > -INF && W.getNodeCount()<limit && performance.now()<searchDeadline) {');
 edit('if (rivalScore <= -INF) break;', 'if (rivalScore <= -INF || W.getNodeCount()>=limit || performance.now()>=searchDeadline) break;');
 if(name==='counter'){
  // Protect early alternatives at shallow depths, allow larger reductions
  // only deep in the move list. Use a wider window after a volatile sweep.
  edit('m<5 || d<5 ? 1.92 : 1.76','m<7 || d<6 ? 1.92 : 1.76');
  edit('alpha = prevScore - delta;', 'if(natural && unsettled)delta=Math.max(delta,48);\n          alpha = prevScore - delta;');
  edit('(!race || lastFullDepth>=21)', '(!race || (lastFullDepth>=22 && completedRootRun>=4))');
 }
 code=code.replaceAll('ultra-v67-j-sprint','ultra-v67-l-'+name).replace('v6.7 J sprint','v6.7 L '+name);
 fs.writeFileSync(name+'.js',code);
}
