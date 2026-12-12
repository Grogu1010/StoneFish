'use strict';
// Diagnostic-only wrapper. Observe eligibility at each natural root
// iteration; never alter decisions or publish this instrumented model.
const fs=require('node:fs'),assert=require('node:assert/strict');
const [input,output]=process.argv.slice(2);let s=fs.readFileSync(input,'utf8');
function once(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
once('      let defensiveProofAttempts = 0, defensiveProofConfirmed = 0;',
 '      let defensiveProofAttempts = 0, defensiveProofConfirmed = 0;\n      const proofBlockerTrace=[];');
const anchor='        if (adaptive && !verifyLead && rootGuard && !rootInCheck && proofStable && (allRivalAttempts === 0 || retryCloseProof)';
once(anchor,`        if (adaptive && lastFullDepth >= 10 && prevScore >= -150 && prevScore < -25) {
          const gates = {
            verifyLead: !verifyLead, rootGuard, rootInCheck: !rootInCheck, proofStable,
            retry: allRivalAttempts === 0 || retryCloseProof,
            depth: lastFullDepth >= 10, full: completedDepth === lastFullDepth,
            target: depth <= targetDepth, leader: bestMove === prevBestMove,
            run: completedRootRun >= 3, nonmate: prevScore < MATE_BOUND,
            drift: Math.abs(prevScore-prevPrevScore) <= 18,
            class: dominance || closeProof || tightClose || defensive,
            elapsedMin: elapsed >= 120, elapsedMax: elapsed < fullMaxTimeMs * 0.65,
            remaining: searchDeadline-now >= 100, rootOrder: memI32[rootMoveBase] === bestMove,
            rootCount: rootLen <= 48
          };
          proofBlockerTrace.push({depth:lastFullDepth,score:prevScore,staticScore,run:completedRootRun,
            drift:Math.abs(prevScore-prevPrevScore),gap:secondBestGap,elapsed,remaining:searchDeadline-now,
            sharp,defensive,tightClose,closeProof,dominance,rootLen,
            blockers:Object.keys(gates).filter(k=>!gates[k])});
        }
`+anchor);
once('        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed,',
 '        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed, proofBlockerTrace,');
fs.writeFileSync(output,s);
