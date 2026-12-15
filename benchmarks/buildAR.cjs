'use strict';
const fs=require('node:fs');
require('./buildAM.cjs');
const original=fs.readFileSync('glide.js','utf8');
for(const name of ['glide','finish','bridge']){
 let code=original;
 function edit(a,b){if(code.split(a).length!==2)throw Error(a);code=code.replace(a,b);}
 if(name==='glide'){
  // Diagnostics only. Do not alter search policy or include the trace in match engines.
  edit('let rangeExit=false;', 'const history=[]; let rangeExit=false;');
  edit('const now = performance.now();\n        const elapsed = now - startTime;',`const now = performance.now();
        const elapsed = now - startTime;
        if(natural && completedDepth>=10)history.push([completedDepth,bestMove,prevScore,completedRootRun,Math.round(elapsed),secondBestGap,+rootInCheck,+race,+unsettled,+sharp,+exposed,lastFullDepth]);`);
  edit('rangeExit, stableTried,','history:history.concat([[completedDepth,bestMove,prevScore]]), rangeExit, stableTried,');
 }else{
  code=code.replaceAll('am-glide','ar-'+name).replace('AM glide','AR '+name);
  edit('let rangeExit=false;', 'let costExit=false, rangeExit=false;');
  edit('rangeExit, stableTried,','costExit, rangeExit, stableTried,');
  // Keep the full search available in check, in pawn races, after
  // instability or when a moderate edge may conceal a tactical reply.
  edit('const verifyLead = (close','const verifyLead = (natural && prevScore>=55 && prevScore<=210 && lastFullDepth<18) || (close');
  edit('if(clear && secondBestGap>=25','if(clear && prevScore>210 && secondBestGap>=25');
  edit('if(natural && !retreat && !exposed','if(natural && !(prevScore>=55 && prevScore<=210) && !retreat && !exposed');
  edit('const prior = game.historyStack','const currentMoveNumber=natural ? Number(game.fen().split(" ")[5]) : 0; const prior = game.historyStack');
  edit('const curAfterProbe = performance.now();',`const moveNumber=currentMoveNumber;
        const protectedRoot=material.endgame || moveNumber>30 || (moveNumber<=10 && ${name==='finish'}) || rootInCheck || race || unsettled || replyFailures ||
          (material.endgame && prevScore< -70) || (prevScore>=55 && prevScore<=210 && lastFullDepth<18);
        const threshold=sharp || exposed || prevScore< -70 ? 15:13;
        const allowance=fullMaxTimeMs*(sharp || exposed ? ${name==='finish'?0.28:0.19}:${name==='finish'?0.19:0.12});
        const coherent=completedRootRun>=3 && Math.abs(prevScore-prevPrevScore)<=22;
        if(natural && !protectedRoot && !retreat && game.halfmove<80 &&
          completedDepth===lastFullDepth && lastFullDepth>=threshold &&
          Math.abs(prevScore)<MATE_BOUND && memI32[rootMoveBase]===bestMove &&
          ((coherent && elapsed>=140 && elapsed+forecastMs>allowance) ||
            (completedRootRun>=2 && elapsed>allowance && Math.abs(prevScore-prevPrevScore)<35))){
          costExit=convergenceExit=true;
          break;
        }
        const curAfterProbe = performance.now();`);
  edit('!rootInCheck && !retreat && game.halfmove<70','!rootInCheck && !retreat && !(prevScore>=55 && prevScore<=210 && lastFullDepth<18) && game.halfmove<70');
 }
 fs.writeFileSync(name+'.js',code);
}
