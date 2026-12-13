'use strict';
// This builder reads only the released engine. No positions, openings or
// expected moves are in the engine or used for move selection.
module.exports = function build(source, policy) {
 if (!['guard','wide','counter'].includes(policy)) throw Error('Unknown policy');
 function edit(old, replacement) {
   if(source.split(old).length!==2)throw Error('Engine source changed: '+old);
   source=source.replace(old,replacement);
 }
 // Keep v6.6's full allowance available when the score is unreliable.
 // Only economise on clearly one-sided positions or stable iterations.
 edit('largeEdge ? 0.51 :','largeEdge ? 0.34 :');
 edit('material.queens === 0 ? 0.87 : exposed || rootInCheck ? 1 : 0.87);',
      'sharp || exposed || rootInCheck ? 1 : 0.72);');
 edit('let defensiveProofAttempts = 0', 'let unstableUntil = 0, protectedSweeps = 0;\n      let defensiveProofAttempts = 0');
 edit('const verifyLead = (race',`// A fail-low or repeated aspiration failure invalidates the early-exit
        // assumption. Require two more completed sweeps to regain confidence.
        const unsettled = natural && lastFullDepth < unstableUntil;
        const vulnerable = natural && sharp && Math.abs(prevScore) < 240;
        const verifyLead = unsettled || (vulnerable && lastFullDepth < 16)
          || (race`);
 edit('if (iterBestScore <= alpha && alpha > -INF) {',`if(natural && depth >= 10 && (iterBestScore <= alpha ||
              (iterBestScore >= beta && aspirationFailures > 0))) {
            unstableUntil = Math.max(unstableUntil, depth + 2);
            maxTimeMs = fullMaxTimeMs;
            searchDeadline = startTime + maxTimeMs;
          }
          if (iterBestScore <= alpha && alpha > -INF) {`);
 edit('const completedNodes = W.getNodeCount();','if(unsettled)protectedSweeps++;\n        const completedNodes = W.getNodeCount();');
 edit('startingDepth,\n        rootHint,','startingDepth, protectedSweeps, unstableUntil,\n        rootHint,');
 edit('if (danger && depth + 2 <= targetDepth)', 'if ((danger || vulnerable) && depth + 2 <= targetDepth)');
 edit('const guardFloor = prevScore - 32;', 'const guardFloor = prevScore - (vulnerable ? 18 : 32);');
 edit('const tightClose = lastFullDepth',`// Do not extrapolate through tactical roots or a changing principal move.
        if (natural && !verifyLead && !race && !rootInCheck && !danger &&
            (!sharp || decisive) && completedDepth === lastFullDepth &&
            completedRootRun >= 5 && lastFullDepth >= 15 && game.halfmove < 75 &&
            Math.abs(prevScore-prevPrevScore) <= (decisive ? 35 : 8) &&
            elapsed >= 160 && elapsed + forecastMs >= (decisive ? 360 : 650)) {
          convergenceExit = forecastExit = true;
          break;
        }
        const tightClose = lastFullDepth`);
 edit('elapsed >= 120 && elapsed <', 'elapsed >= (natural && !sharp && !danger ? 70 : 120) && elapsed <');
 if(policy==='wide'){
   // Wider windows on unstable scores reduce repeated re-search.
   edit('delta = Math.max(aspMin, Math.min(aspMax, osc + aspPad));',
        'delta = Math.max(aspMin, Math.min(aspMax, osc + aspPad));\n          if(natural && (unsettled || osc > 35)) delta = Math.max(delta, 150);');
   edit('rankRoot: 2, protectedRoots: 5','rankRoot: 2, protectedRoots: 8');
 }
 if(policy==='counter'){
   // Verify the strongest rival with a narrower tolerance even when
   // the current leader cleared its threshold in an earlier search.
   edit('const threshold = floor + (defensive ?', 'const threshold = vulnerable ? floor : floor + (defensive ?');
   edit('const guardFloor = prevScore - (vulnerable ? 18 : 32);','const guardFloor = prevScore - (vulnerable ? 15 : 32);');
   edit('if (reply < guardFloor || W.getNodeCount() >= guardLimit) {',`let rivalThreat = false;
              if(vulnerable && reply >= guardFloor && W.getNodeCount() < guardLimit){
                const ceiling = guardFloor + 5;
                const rival = W.evalCandidate(1, depth+1, -ceiling-1, -ceiling, guardLimit);
                rivalThreat = rival <= -INF || rival > ceiling;
              }
              if (rivalThreat || reply < guardFloor || W.getNodeCount() >= guardLimit) {`);
 }
 return source.replaceAll('V66','V67').replaceAll('SF66','SF67')
   .replaceAll('ultra-v66','ultra-v67-'+policy).replace('v6.6 ReplyGuard positional trial','v6.7 B '+policy);
};
