'use strict';
// Each candidate starts from the frozen, released Opus + Firecracker sources.
// Only the named candidate's layer is changed. Never combine experiments here.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const name=process.argv[2];
const bases=['reprise','keystone','lumen','velocity','atlas','aegis','echo','verity'];
const armx=['firestorm','vector','horizon','lockstep','beacon','crosswind','catalyst'];
assert.ok(bases.includes(name)||armx.includes(name),'Unknown candidate: '+name);
const kernel=path.join(__dirname,'wasm_v61_search.cjs');
const controller=path.join(root,'models/v6_2.js');
const model=path.join(root,'models/v6_3.js');
const target=bases.includes(name)?kernel:controller;
let s=fs.readFileSync(target,'utf8');
const original=s;
function replace(a,b) { assert.ok(s.includes(a),'Missing '+name+' anchor: '+a.slice(0,140)); s=s.replace(a,b); }
function all(a,b,n) { assert.equal(s.split(a).length-1,n,'Unexpected '+name+' anchor count: '+a.slice(0,100)); s=s.replaceAll(a,b); }
function section(a,b,fn) {const i=s.indexOf(a),j=s.indexOf(b,i+1);assert.ok(i>=0&&j>i,'Missing section '+a);const old=s.slice(i,j);const next=fn(old);assert.notEqual(next,old,'No changes to '+a);s=s.slice(0,i)+next+s.slice(j);}
function sub(q,a,b){assert.ok(q.includes(a),'Missing '+name+' section anchor: '+a.slice(0,140));return q.replace(a,b);}

if(name==='reprise'){
  // NoRepeat's promising null-probe reuse, isolated on Opus: the same board,
  // reduction and null window cannot become more informative on an immediate retry.
  replace("['razorTried',T_I32],","['razorTried',T_I32], ['nullTriedR',T_I32],");
  replace("    d.set('razorTried',d.i32(0)),","    d.set('razorTried',d.i32(0)),\n    d.set('nullTriedR',d.i32(-1)),");
  section("  b.addFunc('alphaBeta'","      // RFP",q=>sub(q,"              h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),","              d.set('nullTriedR',d.get('R')),\n              h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),"));
  section("      // NMP","      // ProbCut",q=>{
    q=sub(q,"        h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),","        d.if_(d.ne(d.get('R'),d.get('nullTriedR')),[\n        h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),");
    return sub(q,"        d.if_(d.ge(d.get('score'), d.get('beta')), [d.ret(d.get('beta'))])\n      ]),","        d.if_(d.ge(d.get('score'), d.get('beta')), [d.ret(d.get('beta'))])\n        ])\n      ]),");
  });
}
if(name==='keystone'){
  // Extend Opus's principal-window recovery to root scouts. A reduced
  // improvement is verified at the original depth with the full root window.
  section("    d.set('replyDepth', d.sub(d.get('depth'), d.i32(1))),","        d.call('unmakeMove', d.get('m'), d.i32(0)),",q=>{
    q=sub(q,"            d.set('sc', d.neg(d.call('alphaBeta', d.get('replyDepth'), d.sub(d.neg(d.get('curAlpha')), d.i32(1)), d.neg(d.get('curAlpha')), d.i32(1), d.i32(1), d.get('m'))))\n          ]),",
    "            d.set('sc', d.neg(d.call('alphaBeta', d.get('replyDepth'), d.neg(d.get('beta')), d.neg(d.get('curAlpha')), d.i32(1), d.i32(1), d.get('m')))),\n            d.set('reduction',d.i32(-1))\n          ]),");
    return sub(q,"          d.if_(d.and(d.and(d.gt(d.get('sc'), d.get('curAlpha')), d.lt(d.get('sc'), d.get('beta'))), d.eqz(d.gget('abortSearch'))), [",
    "          d.if_(d.and(d.ge(d.get('reduction'),d.i32(0)),d.and(d.and(d.gt(d.get('sc'), d.get('curAlpha')), d.lt(d.get('sc'), d.get('beta'))), d.eqz(d.gget('abortSearch')))), [");
  });
}
if(name==='lumen'){
  // Cache exact quiescence PV results only at irreversible, non-null,
  // non-check positions, never lazy estimates, mate scores or one-sided bounds.
  section("  b.addFunc('qsearch'","  // 14. runProbCut",q=>sub(q,"    d.get('alpha')\n  ));",
  [
  "    d.if_(andThen(d.and(d.get('isPV'),d.eqz(d.get('usedLazy'))),d.and(d.and(d.eqz(d.get('inCheck')),d.eqz(d.gget('halfmove'))),d.and(d.lt(d.gget('nullPly'),d.i32(0)),d.and(d.ne(d.get('bestQMove'),d.i32(0)),d.and(d.gt(d.get('bestQScore'),d.get('origAlpha')),d.and(d.lt(d.get('bestQScore'),d.get('beta')),d.lt(d.abs32(d.get('bestQScore')),d.i32(MATE_BOUND)))))))),[",
  "      d.call('storeTT',d.get('ttIdx'),d.get('qTTDepth'),d.get('bestQScore'),d.get('bestQMove'),d.get('ply'),d.i32(1),d.get('standPat'))",
  "    ]),",
  "    d.get('alpha')\n  ));"
  ].join('\n')));
}
if(name==='velocity'){
  // Pure move-picker optimisation: unroll short scalar scans, preserve the
  // original strict comparison and tie order exactly.
  section("function pickHighestScoreScalar() {","function pickHighestScoreVector()",()=>[
    "function pickHighestScoreScalar() {",
    "  const pick=offset=>[",
    "    d.set('sc',d.ld32(d.get('p'),0x10000+offset)),",
    "    d.if_(d.gt(d.get('sc'),d.get('bestSc')),[d.set('bestSc',d.get('sc')),d.set('bestPtr',d.add(d.get('p'),d.i32(offset)))])",
    "  ];",
    "  return d.seq(",
    "    d.set('p',d.add(d.get('startPtr'),d.i32(4))),",
    "    d.while_(d.leu(d.add(d.get('p'),d.i32(16)),d.get('endPtr')),...pick(0),...pick(4),...pick(8),...pick(12),d.set('p',d.add(d.get('p'),d.i32(16)))),",
    "    d.while_(d.ltu(d.get('p'),d.get('endPtr')),...pick(0),d.set('p',d.add(d.get('p'),d.i32(4))))",
    "  );",
    "}\n\n"
  ].join('\n'));
}
if(name==='atlas'){
  // Preserve tighter same-depth bounds in the current search. An upper
  // bound may only replace a weaker upper bound, never an opposite bound.
  // Keep a newly found move if the previous entry had no move.
  section("  b.addFunc('storeTT'","  // 10. updateQuietCutoffStats",q=>sub(q,
    "    d.if_(d.or(d.ne(d.ld16u(d.get('ptr'), 12), d.gget('searchAge')), d.le(d.ld8s(d.get('ptr'), 10), d.get('depth'))), [",
    [
    "    d.if_(andThen(d.and(d.eq(d.ld16u(d.get('ptr'),12),d.gget('searchAge')),d.eq(d.ld8s(d.get('ptr'),10),d.get('depth'))),",
    "      andThen(d.i64_eq(h.ld64A(TT_KEYS,d.get('ttIdx')),d.gget('hash')),d.and(d.and(d.eq(d.ld8u(d.get('ptr'),11),d.get('flag')),d.and(d.lt(d.abs32(d.get('score')),d.i32(MATE_BOUND)),d.lt(d.abs32(d.ld32(d.get('ptr'),4)),d.i32(MATE_BOUND)))),d.or(d.ne(d.ld32(d.get('ptr'),0),d.i32(0)),d.eqz(d.get('move')))))),[",
    "      d.if_(d.or(d.and(d.eq(d.get('flag'),d.i32(2)),d.ge(d.ld32(d.get('ptr'),4),d.get('score'))),d.and(d.eq(d.get('flag'),d.i32(3)),d.le(d.ld32(d.get('ptr'),4),d.get('score')))),[d.ret()])",
    "    ]),",
    "    d.if_(d.or(d.ne(d.ld16u(d.get('ptr'), 12), d.gget('searchAge')), d.le(d.ld8s(d.get('ptr'), 10), d.get('depth'))), ["
    ].join('\n')));
}
if(name==='aegis'){
  // A counter-move that repeatedly refutes the preceding move deserves
  // the same one-ply reduction protection as a killer. No new pruning.
  replace("d.if_(d.or(d.eq(d.get('m'), d.get('k1')), d.eq(d.get('m'), d.get('k2'))), [d.set('preRed',","d.if_(d.or(d.eq(d.get('m'),d.get('cm')),d.or(d.eq(d.get('m'), d.get('k1')), d.eq(d.get('m'), d.get('k2')))), [d.set('preRed',");
  replace("d.if_(d.or(d.eq(d.get('m'), d.get('k1')), d.eq(d.get('m'), d.get('k2'))), [d.set('reduction',","d.if_(d.or(d.eq(d.get('m'),d.get('cm')),d.or(d.eq(d.get('m'), d.get('k1')), d.eq(d.get('m'), d.get('k2')))), [d.set('reduction',");
}
if(name==='echo'){
  // A slider's origin can be the only blocker of its destination-to-king
  // ray. Test the direct check after vacating origin; preserve the original
  // occupancy for the discovered-check path. Protect known checking moves
  // from history-only pruning.
  section("  b.addFunc('quietGivesCheckBeforeMake'","  // 13. qsearch",q=>sub(q,
    "d.i64_eqz(d.i64_and(d.get('allOcc'), h.ld64A(M.BETWEEN_BB, d.get('tIdx'))))",
    "d.i64_eqz(d.i64_and(d.i64_and(d.get('allOcc'),d.not64(d.bit64(d.get('from')))), h.ld64A(M.BETWEEN_BB, d.get('tIdx'))))"));
  replace("            d.brIfL('qNext', d.and(d.and(d.eq(d.get('qPhase'), d.i32(1)), d.ge(d.get('legalMoves'), d.i32(1))),\n              d.and(d.gt(d.get('histPruneThresh'), d.i32(-900000)), d.lt(d.get('hCur'), d.get('histPruneThresh'))))),",
    "            d.brIfL('qNext', andThen(d.and(d.and(d.eq(d.get('qPhase'), d.i32(1)), d.ge(d.get('legalMoves'), d.i32(1))),d.and(d.gt(d.get('histPruneThresh'), d.i32(-900000)), d.lt(d.get('hCur'), d.get('histPruneThresh')))),andThen(d.eqz(d.and(d.get('flags'),d.i32(14))),d.eqz(d.call('quietGivesCheckBeforeMake',d.get('m')))))),");
}
if(name==='verity'){
  // Compact TT writes: static evaluation, signed depth, and flag occupy
  // the same four bytes. Store once instead of three separate instructions.
  replace("      d.st16(d.get('ptr'), d.get('staticEvalVal'), 8),\n      d.st8(d.get('ptr'), d.get('depth'), 10),\n      d.st8(d.get('ptr'), d.get('flag'), 11),",
    "      d.st32(d.get('ptr'),d.or(d.and(d.get('staticEvalVal'),d.i32(65535)),d.or(d.shl(d.and(d.get('depth'),d.i32(255)),d.i32(16)),d.shl(d.and(d.get('flag'),d.i32(255)),d.i32(24)))),8),");
}

if(name==='firestorm'){
  // The leader already had substantial search work. Allocate review effort
  // to rivals when the root is close; protect an unproven recovered leader.
  replace("        const leaderCap = Math.min(cap, W.getNodeCount()+Math.floor((cap-W.getNodeCount())*0.55));",
    "        const leaderShare=(recoveredMove||scoreFloor!==null)?0.65:secondBestGap<=16?0.40:secondBestGap<=32?0.47:0.55;\n        const leaderCap = Math.min(cap, W.getNodeCount()+Math.floor((cap-W.getNodeCount())*leaderShare));");
}
if(name==='vector'){
  // A cheap failed challenger must not crowd out an exact verification.
  // Spend a limited share on the scout, then preserve other rivals' shares
  // even if one challenger survives. Accept only completed exact results.
  replace("Math.floor((cap-W.getNodeCount())/Math.max(1,remainingRivals))","Math.floor((cap-W.getNodeCount())/Math.max(2,remainingRivals+1))");
  replace("              const exact=W.evalCandidate(i,checkDepth-1,-INF,INF,cap);\n              if (exact>bestVerified+review.margin && W.getNodeCount()<cap) {",
    "              const exactCap=Math.min(cap,W.getNodeCount()+Math.max(2048,Math.floor((cap-W.getNodeCount())*2/Math.max(2,remainingRivals))));\n              const exact=W.evalCandidate(i,checkDepth-1,-INF,INF,exactCap);\n              if (exact>bestVerified+review.margin && W.getNodeCount()<exactCap) {");
}
if(name==='horizon'){
  // Spend less when several full roots agree and the lead is clear.
  // Preserve more time in close or losing positions, or after a leader change.
  replace("        const fraction = stable ? (prevScore >= (timePolicy.winningScore ?? INF)",
    "        let fraction = stable ? (prevScore >= (timePolicy.winningScore ?? INF)");
  replace("        if (stable) budgetLimitedIterations++;",
    "        if(stable && ultraStableFullIterations>=3 && secondBestGap>=100 && prevScore>=100) fraction=Math.min(fraction,0.34);\n        if(stable && (secondBestGap<22 || prevScore<0 || completedDepth>lastFullDepth)) fraction=Math.max(fraction,0.82);\n        if (stable && fraction<1) budgetLimitedIterations++;");
}
if(name==='lockstep'){
  // A completed, in-window root leader searched in ordinary mode already
  // has an exact value at the review depth. Reuse it only in that narrow
  // case; otherwise run the existing independent leader check.
  replace("        const leader = W.evalCandidate(leaderIndex, checkDepth-1,-INF,INF,leaderCap);\n        if (leader > -INF && W.getNodeCount() < leaderCap) {",
    "        const reuseLeader=savedMode===0 && !recoveredMove && scoreFloor===null && lastCompleteRoot && lastCompleteRoot.move===chosenMove && checkDepth===lastFullDepth && Math.abs(lastCompleteRoot.score)<MATE_BOUND;\n        const leader = reuseLeader ? lastCompleteRoot.score : W.evalCandidate(leaderIndex, checkDepth-1,-INF,INF,leaderCap);\n        if (leader > -INF && (reuseLeader || W.getNodeCount() < leaderCap)) {");
}
if(name==='beacon'){
  // Repeated failures in the same direction disprove consecutive windows.
  // Open only the disproved side after a second failure, keeping the other
  // side and depth. Never treat an aspiration bound as a final score.
  replace("      let aborted = false;\n\n      while (true) {","      let aborted = false;\n      let lowRetries=0, highRetries=0;\n\n      while (true) {");
  replace("          alpha = delta >= 160 ? -INF : Math.max(-INF, lower);","          alpha = (++lowRetries>=2 || delta>=160) ? -INF : Math.max(-INF,lower);");
  replace("          beta = delta >= 160 ? INF : Math.min(INF, upper);","          beta = (++highRetries>=2 || delta>=160) ? INF : Math.min(INF,upper);");
  // Start wider only when a genuinely changed leader invalidates prior score stability.
  replace("        alpha = prevScore - delta;\n        beta = prevScore + delta;",
    "        const width=ultraPlan && bestMove!==prevBestMove && osc>35 ? Math.max(delta,Math.min(190,delta+Math.floor(osc/2))) : delta;\n        alpha = Math.max(-INF,prevScore-width);\n        beta = Math.min(INF,prevScore+width);");
}
if(name==='crosswind'){
  // Rescue close and deteriorating positions from an overly confident
  // discretionary deadline. Existing full ceiling remains the hard limit.
  replace("            && prevScore < (timePolicy.winningScore ?? 100) && completedRootRun < 4;",
    "            && prevScore < (timePolicy.winningScore ?? 100) && (completedRootRun < 4 || secondBestGap<30 || prevScore<0);");
  replace("            && prevScore - iterBestScore >= (timePolicy.failLowSwing ?? 35)) {",
    "            && prevScore - iterBestScore >= (secondBestGap<30 || prevScore<0 ? 20 : (timePolicy.failLowSwing ?? 35))) {");
}
if(name==='catalyst'){
  // Spend the existing reserve on more plausible rivals when uncertainty
  // is high; avoid needless review of a stable, already exact wide lead.
  // The original overall deadline, reserve fraction and node cap are intact.
  replace("      && (secondBestGap <= review.gap || scoreFloor !== null || recoveredMove)) {",
    "      && (secondBestGap <= review.gap || scoreFloor !== null || recoveredMove)\n      && !(scoreFloor===null && !recoveredMove && ultraStableFullIterations>=3 && secondBestGap>35 && prevScore>=80)) {");
  replace("          for (let i=0;i<Math.min(rootLen,review.count);i++) {",
    "          const rivalCount=Math.min(rootLen,review.count+(recoveredMove||secondBestGap<18?2:0));\n          for (let i=0;i<rivalCount;i++) {");
  replace("const remainingRivals=Math.min(rootLen,review.count)-i-(leaderIndex>i?1:0);",
    "const remainingRivals=rivalCount-i-(leaderIndex>i && leaderIndex<rivalCount?1:0);");
}
assert.notEqual(s,original,'Candidate made no change');
fs.writeFileSync(target,s);
if(bases.includes(name)){
  const bytes=require('./build_v6_1_armx15_wasm.cjs').buildArmx15WasmBytes(true);
  assert.ok(WebAssembly.validate(bytes),'Invalid native module');
  const v=fs.readFileSync(model,'utf8'),marker=/\/\* __WASM_B64_START__ \*\/ '[^']*'/;
  assert.ok(marker.test(v));const changed=v.replace(marker,"/* __WASM_B64_START__ */ '"+Buffer.from(bytes).toString('base64')+"'");
  assert.notEqual(v,changed,'Native bytecode did not change');fs.writeFileSync(model,changed);
}
console.log('Built',name,bases.includes(name)?'native base':'ARMX controller','against the frozen release; ceilings unchanged');
