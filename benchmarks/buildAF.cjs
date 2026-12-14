'use strict';
const fs=require('node:fs');
const original=fs.readFileSync('models/dev/v6_7_c.js','utf8');
fs.writeFileSync('measured.js',original);
for(const name of ['sentinel','challenge']){
 let code=original;
 function edit(a,b){
  if(code.split(a).length!==2)throw Error('Changed anchor '+a);
  code=code.replace(a,b);
 }
 // A result returned at the node ceiling may be incomplete. Do not
 // accept it as evidence that all alternatives are worse.
 edit('if (rivals === rootLen - 1 && lower >= floor)', 'if (rivals === rootLen - 1 && lower >= floor && W.getNodeCount()<proofLimit && performance.now()<searchDeadline)');
 edit('if (leaderScore > -INF) {','if (leaderScore > -INF && W.getNodeCount()<limit && performance.now()<searchDeadline) {');
 edit('if (rivalScore <= -INF) break;', 'if (rivalScore <= -INF || W.getNodeCount()>=limit || performance.now()>=searchDeadline) break;');
 edit('if (full < floor) continue;', 'if (full < floor || !ready()) continue;');
 // Disallow a confidence exit shortly after the principal move
 // changed, particularly near equality or when defending.
 edit('const verifyLead = unsettled',`const close=natural && Math.abs(prevScore)<=180;
        const verifyLead = (close && (completedRootRun<4 || lastFullDepth<16)) || unsettled`);
 edit('if ((danger || vulnerable) && depth + 2 <= targetDepth)', 'if ((danger || vulnerable || close) && depth + 2 <= targetDepth)');
 edit('const guardFloor = prevScore - (vulnerable ? 18 : 32);','const guardFloor = prevScore - (close ? 10 : vulnerable ? 18 : 32);');
 edit('if (reply < guardFloor || W.getNodeCount() >= guardLimit)', 'if (reply < guardFloor || W.getNodeCount() >= guardLimit || performance.now()>=searchDeadline)');
 if(name==='challenge'){
  // Re-evaluate the previously leading move when a new leader
  // appears late. A quiet defence can fall below the first four.
  edit('let prevBestMove = 0;', 'let displaced=0,prevBestMove = 0;');
  edit('prevBestMove = bestMove;', 'if(bestMove!==iterBestMove)displaced=bestMove; prevBestMove = bestMove;');
  edit('for (let i = 0; i < Math.min(rootLen, 4); i += 1) {',`const order=[];
              for(let k=0;k<rootLen;k++)if(memI32[rootMoveBase+k]===displaced)order.push(k);
              for(let k=0;k<Math.min(rootLen,6);k++)if(!order.includes(k))order.push(k);
              for(const i of order){`);
  edit('const race = natural && (queensAndPawns || advancedPawn) && Math.abs(staticScore) < 450;', 'const race = natural && (advancedPawn || (queensAndPawns && Math.abs(staticScore)<450));');
 }
 code=code.replaceAll('ultra-v67-measured','ultra-v67-af-'+name).replace('v6.7 C measured','v6.7 AF '+name);
 fs.writeFileSync(name+'.js',code);
}
