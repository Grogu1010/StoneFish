'use strict';
const fs=require('node:fs');
const original=fs.readFileSync('models/dev/v6_7_n_probe.js','utf8');
fs.writeFileSync('probe.js',original);
for(const [name,reduction,pace] of [['reserve',1.76,0.61],['vector',1.76,0.56],['pivot',1.76,0.50]]){
 let code=original;
 function edit(a,b){
  if(code.split(a).length!==2)throw Error('Anchor '+a);
  code=code.replace(a,b);
 }
 // Preserve the full promotion search against an opposing runner when
 // our static advantage could be illusory. Scale routine work instead.
 edit('const allowance=natural ? (critical?1:race?0.75:rootInCheck?0.55:exposed?0.61:0.48) : 1;',
 `const enemyRunner=critical && game.boardState.some((p,i)=>p===-game.side &&
         (p>0?i>>3:7-(i>>3))>=5);
      const pace=${pace};
      const allowance=natural ? (enemyRunner?(rootInCheck?0.39:0.54):critical?0.42:race?0.37:
        pace*(rootInCheck?0.42:exposed?0.56:0.46)) : 1;`);
 edit('m<5 || d<5 ? 1.92 : 1.76','m<5 || d<5 ? 1.92 : '+reduction);
 edit('const budget=0.75*','const budget=(race?0.75:pace*0.72)*');
 edit('baseTimeMs*0.46','baseTimeMs*(enemyRunner?0.46:0.28)');
 // First determine whether the rival could clear the replacement
 // threshold. Request its exact score only if it can. Never commit an
 // incomplete scout or use a bound as an exact score.
 edit('const rivalScore = W.evalCandidate(i, reviewDepth, -INF, INF, limit);',`const edge = reviewedBest+6;
                const scout = W.evalCandidate(i,reviewDepth,-edge-1,-edge,limit);
                if(W.getNodeCount()>=limit || performance.now()>=searchDeadline || scout<=-INF)break;
                if(scout<=edge)continue;
                const rivalScore = W.evalCandidate(i, reviewDepth, -INF, INF, limit);`);
 // Reuse a deep TT hint only for starting depth. The move still has to
 // survive full root search and the usual tactical verification.
 edit('Math.min(6, rootHint - 3)','Math.min(natural && !race && !rootInCheck ? 9 : 6, rootHint - 3)');
 // Do not rely on a material advantage until search confirms it.
 edit('const decisive = Math.abs(prevScore) >= 450', 'const decisive = Math.abs(prevScore) >= 450 && lastFullDepth>=13');
 edit('if(natural && !recovery && depth>=10 && largeEdge',`if(natural && !race && !recovery && largeEdge && depth>=9 && Math.abs(iterBestScore)<400){
            recovery=true;
            fullMaxTimeMs=Math.max(fullMaxTimeMs,baseTimeMs*0.22);
            maxTimeMs=fullMaxTimeMs;
            searchDeadline=startTime+maxTimeMs;
            unstableUntil=Math.max(unstableUntil,depth+1);
          }
          if(natural && !recovery && depth>=10 && largeEdge`);
 if(name!=='reserve'){
  // When the next move is unclear, avoid a shallow stop on a quiet
  // disadvantage or after a large swing in the previous iteration.
  edit('const budget=(race?0.75:pace*0.72)*','const budget=(race?0.75:pace*0.62)*');
  edit('if(settled && elapsed>=budget*0.38','if(settled && (prevScore>=0 || prevScore<-200 || completedRootRun>=4) && elapsed>=budget*0.38');
  edit('Math.abs(prevScore-prevPrevScore)<=25 && game.halfmove<90', 'Math.abs(prevScore-prevPrevScore)<=18 && game.halfmove<90');
 }
 if(name==='pivot'){
  edit('const minDepth=decisive?13:race?20:recurring?19:contested?16:material.endgame?16:15;',
       'const minDepth=decisive?13:race?20:recurring?19:contested?16:15;');
  edit('delta = Math.max(aspMin, Math.min(aspMax, osc + aspPad));','delta = Math.max(aspMin, Math.min(aspMax, osc + aspPad)); if(natural && !unsettled && !sharp && !race && depth>=10) delta=Math.max(24,Math.round(delta*0.7));');
 }
 code=code.replaceAll('ultra-v67-n-probe','ultra-v67-p-'+name).replace('v6.7 N probe','v6.7 P '+name);
 fs.writeFileSync(name+'.js',code);
}
