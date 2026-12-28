'use strict';
// Apply the same stopping policy to both v7 hosts in a match. The archived
// checkpoint and the v6.7 factory remain unchanged on their original branches.
function autonomous(source){
  function replace(before,after){
    if(!source.includes(before))throw Error('Missing v7 search hook '+before);
    source=source.replace(before,after);
  }
  replace('const requestedNodes = deterministic ? (confidence ? 4194304 : 12000000) : options.nodes;',
    'const requestedNodes = options.nodes;');
  replace('if (nodeLimit !== null) {','if (deterministic || nodeLimit !== null) {');
  replace('const fixedWork = nodeLimit !== null;',`const fixedWork = deterministic || nodeLimit !== null;
      // The older signed i32 kernels poll only on multiples of 256. This
      // reserved non-aligned value cannot be reached by a signed poll.
      // New kernels explicitly recognise the sentinel in both searches.
      const unlimited = 0x7fffffff;
      const kernelBudget = n => n === Infinity ? unlimited : n;
      const nodesRead = () => (W.getNodeCount() >>> 0) + (W.getNodeHigh?.() >>> 0) * 4294967296;`);
  replace('const targetDepth = options.depth ?? (material.endgame ? 34 : 30);',
    'const targetDepth = options.depth ?? (confidence ? Infinity : material.endgame ? 34 : 30);');
  replace('const softNodeLimit = nodeLimit ?? 9000000;', 'const softNodeLimit = deterministic ? Infinity : nodeLimit ?? 9000000;');
  replace('const hardNodeLimit = nodeLimit ?? 12000000;', 'const hardNodeLimit = deterministic ? Infinity : nodeLimit ?? 12000000;');
  replace('W.searchDepth(depth, alpha, beta, stepHardLimit)', 'W.searchDepth(depth, alpha, beta, kernelBudget(stepHardLimit))');
  replace('const limit = Math.min(hardNodeLimit, W.getNodeCount() + 1048576);','const limit = Infinity;');
  replace('const budget = confidence ? 262144 :', 'const budget = confidence ? Infinity :');
  replace('const totalNodes = W.getNodeCount();','const totalNodes = nodesRead();');
  replace('const searchInfo = {','const searchInfo = { autonomous:confidence,');
  replace('if (aborted) {\n          stopReason',`if (aborted) {
          if (confidence) throw Error('Autonomous search aborted');
          stopReason`);
  // Check convergence from completed evaluations. A persistent split between
  // moves warrants a direct comparison even when the same PV never sticks.
  replace('let stableIterations = 0;',`let stableIterations = 0;
      const leaders = [];`);
  replace('if (!reducedRoot && !verifyLead && depth >= minDepth && stableIterations >= (clear ? 2 : 3)',`leaders.push([bestMove,prevScore]);
          if(leaders.length>4)leaders.shift();
          const values=leaders.map(x=>x[1]);
          const recurring=leaders.length===4 && new Set(leaders.map(x=>x[0])).size<=2
            && Math.max(...values)-Math.min(...values)<=32;
          if (!reducedRoot && !verifyLead && depth >= minDepth && (stableIterations >= (clear ? 2 : 3) || recurring)`);
  replace("stopReason = 'verified';","stopReason = 'verified'; prevScore=score;");
  // Every verification call crosses the i32 boundary, including cycle exits.
  source=source.replace(/W\.evalCandidate\(([^;\n]*?), limit\)/g,'W.evalCandidate($1, kernelBudget(limit))')
    .replaceAll(',-lower,limit)',',-lower,kernelBudget(limit))');
  if(/W\.evalCandidate\(.*?,\s*limit\)/.test(source))throw Error('Unconverted verification call');
  return source;
}
module.exports=autonomous;
if(require.main===module){
  const fs=require('node:fs'),file=process.argv[2];
  fs.writeFileSync(file,autonomous(fs.readFileSync(file,'utf8')));
}
