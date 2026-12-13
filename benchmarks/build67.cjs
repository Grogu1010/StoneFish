'use strict';
module.exports=function build(source){
 function edit(from,to){
  if(!source.includes(from))throw Error('Missing anchor '+from);
  source=source.replace(from,to);
 }
 edit('const fullMaxTimeMs = baseTimeMs * (!natural || race ? 1 : largeEdge ? 0.51 :\n        material.queens === 0 ? 0.87 : exposed || rootInCheck ? 1 : 0.87);',
 `// Use the normal tactical reserve for exposed kings and promotion races.
      // Keep explicit node and time requests unchanged.
      const fullMaxTimeMs = baseTimeMs * (!natural ? 1 : largeEdge ? 0.26 :
        race || exposed || rootInCheck ? 0.78 : 0.52);`);
 edit('if (natural && !verifyLead && !rootInCheck && !danger && game.halfmove < 90',
 `// Stop on repeated agreement when another full sweep is expensive.
        // A refutation or change of leader reopens the search.
        const stable = completedDepth === lastFullDepth && completedRootRun >= 4
          && Math.abs(prevScore-prevPrevScore) <= (decisive ? 35 : 12);
        const reserve = race || danger || sharp || exposed;
        if (natural && stable && !verifyLead && !rootInCheck && !replyFailures
            && game.halfmove < 85 && lastFullDepth >= (reserve ? 17 : 14)
            && elapsed >= (reserve ? 290 : 150)
            && elapsed + forecastMs >= (reserve ? 850 : decisive ? 300 : 490)) {
          forecastExit = convergenceExit = true;
          break;
        }
        if (natural && !verifyLead && !rootInCheck && !danger && game.halfmove < 90`);
 edit('elapsed >= 120 && elapsed < fullMaxTimeMs', 'elapsed >= (natural && !danger && !sharp ? 65 : 120) && elapsed < fullMaxTimeMs');
 edit('const curAfterProbe = performance.now();',`const curAfterProbe = performance.now();
        // Avoid spending the tail of a move on an iteration very unlikely to finish.
        if (natural && !verifyLead && !rootInCheck && !race && lastFullDepth >= 14
            && completedRootRun >= 2 && Math.abs(prevScore-prevPrevScore) <= 20
            && elapsed > fullMaxTimeMs * 0.4 && forecastMs > 1.35*(searchDeadline-curAfterProbe)) {
          forecastExit = convergenceExit = true;
          break;
        }`);
 return source.replaceAll('V66','V67').replaceAll('SF66','SF67')
   .replaceAll('ultra-v66','ultra-v67').replace('v6.6 ReplyGuard','v6.7 candidate');
};
