'use strict';
const fs=require('node:fs');
const original=fs.readFileSync('models/dev/v6_7_n_probe.js','utf8');
fs.writeFileSync('probe.js',original);
for(const [name,reduction,pace] of [['anchor',1.76,0.50],['rescue',1.76,0.51],['rapid',1.76,0.46]]){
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
 // When behind with both sides' chances still alive, a stable best
 // move can hide a refutation. Do not trust a cheap early stop here.
 edit('const retried=aspirationResearches',`const defending=natural && prevScore<=-35 && prevScore>=-185 && !race;
        const defendReady=!defending || (elapsed>=240 && lastFullDepth>=18);
        const retried=aspirationResearches`);
 edit('if(settled && elapsed>=budget*0.38','if(settled && defendReady && elapsed>=budget*0.38');
 edit('curAfterProbe-startTime>=budget &&','curAfterProbe-startTime>=budget && defendReady &&');
 // At unusually costly shallow roots use a single extra iteration
 // allowance rather than spending it on every middlegame.
 edit('const curAfterProbe = performance.now();',`const curAfterProbe = performance.now();
        if(natural && !race && !recovery && lastFullDepth>=9 && Math.abs(prevScore)<185 &&
           lastFullDepth<=13 && !largeEdge && curAfterProbe-startTime>fullMaxTimeMs*0.48 &&
           (completedRootRun<3 || contested || retried)){
          recovery=true;
          fullMaxTimeMs*=1.55;
          maxTimeMs=fullMaxTimeMs;
          searchDeadline=startTime+maxTimeMs;
        }`);
 if(name==='rescue'){
  edit('if (reducedRoot) reducedRootDepth = depth;', 'if(natural && !race && depth>=12 && depth<17 && iterBestScore<prevPrevScore-38 && Math.abs(iterBestScore)<180)unstableUntil=Math.max(unstableUntil,depth+2); if (reducedRoot) reducedRootDepth = depth;');
 }
 if(name!=='anchor'){
  edit('const curAfterProbe = performance.now();',`const curAfterProbe = performance.now();
        if(natural && !recovery && !largeEdge && !race && lastFullDepth>=11 && lastFullDepth<15 &&
           Math.abs(prevScore)<125 && elapsed>fullMaxTimeMs*0.58 && (developing || retried)){
          recovery=true;
          fullMaxTimeMs*=1.45;
          maxTimeMs=fullMaxTimeMs;
          searchDeadline=startTime+maxTimeMs;
        }`);
 }
 {
  edit('const budget=(race?0.75:pace*0.72)*','const budget=(race?0.75:pace*0.66)*');
  edit('Math.min(150,(searchDeadline-now)*0.25)','Math.min(100,(searchDeadline-now)*0.22)');
 }
 code=code.replaceAll('ultra-v67-n-probe','ultra-v67-r-'+name).replace('v6.7 N probe','v6.7 R '+name);
 fs.writeFileSync(name+'.js',code);
}
