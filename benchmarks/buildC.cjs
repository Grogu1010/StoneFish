'use strict';
module.exports=function build(source,policy){
 if(!['measured','selective'].includes(policy))throw Error('Unknown policy');
 let code=require('./buildB.cjs')(source,'guard');
 function edit(a,b){
  if(code.split(a).length!==2)throw Error('Unexpected engine revision: '+a);
  code=code.replace(a,b);
 }
 code=code.replaceAll('ultra-v67-guard','ultra-v67-'+policy);
 edit('v6.7 B guard','v6.7 C '+policy);
 edit('let unstableUntil = 0','let verifiedEvasion = false, evasionAttempts = 0, unstableUntil = 0');
 edit('startingDepth, protectedSweeps','startingDepth, verifiedEvasion, evasionAttempts, protectedSweeps');
 edit('const tightClose = lastFullDepth',`// In check, require a lower bound for the leader and an upper
        // bound for EVERY other evasion. Never accept an interrupted child.
        if (natural && rootGuard && rootInCheck && rootLen <= 6 && !race
          && !unsettled && !replyFailures && evasionAttempts === 0
          && lastFullDepth >= 16 && lastFullDepth === completedDepth
          && completedRootRun >= 4 && Math.abs(prevScore-prevPrevScore) <= 14
          && Math.abs(prevScore) < MATE_BOUND && game.halfmove < 80
          && elapsed >= 120 && memI32[rootMoveBase] === bestMove
          && depth + 2 <= targetDepth && now + 120 < searchDeadline) {
          evasionAttempts++;
          const extraDepth = depth + 2;
          const limit = Math.min(hardNodeLimit,curNodes+Math.floor(
            Math.min(400,(searchDeadline-now)*0.3)*estNodesPerMs));
          const floor = prevScore - 15;
          const lower = W.evalCandidate(0,extraDepth-1,-floor,1-floor,limit);
          const ready = () => W.getNodeCount()<limit && performance.now()<searchDeadline;
          if(lower>=floor && ready()){
            let i=1;
            for(;i<rootLen && ready();i++){
              const upper=W.evalCandidate(i,extraDepth-1,-floor-1,-floor,limit);
              if(upper<=-INF || upper>floor)break;
            }
            if(i===rootLen && ready()){
              verifiedRootDepth=verifiedLeaderDepth=extraDepth;
              verifiedRivals+=rootLen-1;
              verifiedEvasion=convergenceExit=true;
              break;
            }
          }
        }
        const tightClose = lastFullDepth`);
 // Differentiate actual tactical instability from historical pressure.
 // The leader still needs a deep challenge before any early cutoff.
 if(policy==='selective'){
  edit('(vulnerable && lastFullDepth < 16)', '(vulnerable && lastFullDepth < (exposed || aspirationResearches ? 16 : 14))');
  edit('const retryCloseProof = tightClose && allRivalAttempts === 1',
   'const retryCloseProof = (tightClose || (completedRootRun>=6 && Math.abs(prevScore-prevPrevScore)<=8 && !unsettled && !replyFailures)) && allRivalAttempts === 1');
  edit('elapsed >= (natural && !sharp && !danger ? 70 : 120)', 'elapsed >= (natural && !exposed && !unsettled ? 75 : 120)');
  edit('const tightClose = lastFullDepth',`// Score checks remain mandatory even on repeated proof attempts.
        const tightClose = lastFullDepth`);
  edit('sharp || exposed || rootInCheck ? 1 : 0.72);','exposed || rootInCheck ? 1 : sharp ? 0.88 : 0.72);');
 }
 return code;
};
