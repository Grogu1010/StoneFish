'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const name=process.argv[2];
const run=(file,...args)=>execFileSync(process.execPath,[path.join(__dirname,file),...args],{stdio:'inherit'});
assert.ok(['opus','aria','prism','sentinel','cadence'].includes(name));
const base=['opus','aria'].includes(name);
if(base){
  run('build_dual_gain_wave.cjs','soprano');
  const f=path.join(__dirname,'wasm_v61_search.cjs');
  let s=fs.readFileSync(f,'utf8');
  const change=(a,b)=>{assert.ok(s.includes(a),'Missing anchor '+a);s=s.replace(a,b)};
  // A failed lazy razor probe at this exact node and window is not worth repeating.
  change("['oppEvidence',T_I32],","['oppEvidence',T_I32], ['razorTried',T_I32],");
  change("    d.set('oppEvidence',d.i32(0)),","    d.set('oppEvidence',d.i32(0)),\n    d.set('razorTried',d.i32(0)),");
  const a=s.indexOf("  b.addFunc('alphaBeta'"),b=s.indexOf("    d.set('legalMoves', d.i32(0))",a);
  assert.ok(a>=0&&b>a);
  let q=s.slice(a,b);
  const patch=(x,y)=>{assert.ok(q.includes(x),'Missing alphaBeta anchor '+x);q=q.replace(x,y)};
  patch("              d.set('score', d.call('qsearch', d.get('alpha'), d.add(d.get('alpha'), d.i32(1)), d.get('ply'), d.i32(6))),\n              d.if_(d.le(d.get('score'), d.get('alpha')), [d.ret(d.get('score'))])",
        "              d.set('score', d.call('qsearch', d.get('alpha'), d.add(d.get('alpha'), d.i32(1)), d.get('ply'), d.i32(6))),\n              d.if_(d.gget('abortSearch'),[d.ret(d.get('alpha'))]),\n              d.set('razorTried',d.i32(1)),\n              d.if_(d.le(d.get('score'), d.get('alpha')), [d.ret(d.get('score'))])");
  const ra=q.indexOf("      // Razoring"),rb=q.indexOf("      // NMP",ra);
  assert.ok(ra>=0&&rb>ra);
  const rz=q.slice(ra,rb),newRz=rz.replace("d.if_(d.and(d.eq(d.get('depth'), d.i32(2)),","d.if_(d.and(d.and(d.eq(d.get('depth'),d.i32(2)),d.eqz(d.get('razorTried'))),");
  assert.notEqual(rz,newRz);q=q.slice(0,ra)+newRz+q.slice(rb);
  if(name==='opus'){
    // Contradictory near-depth evidence also prevents replacing the full
    // evaluation with a lazy approximation. Keep ordinary search available.
    patch("            d.if_(d.and(d.le(d.get('depth'), d.i32(4)),",
          "            d.if_(d.and(d.and(d.le(d.get('depth'), d.i32(4)),d.eqz(d.get('oppEvidence'))),");
    // Reuse a completed exact PV result only after check extensions and IIR
    // have settled effective depth, for a matching full hash and same search
    // age. Irreversible history, no check, normal (not null) context, and no
    // mate score are required. No reduced bound is promoted to exact.
    patch("    d.set('staticEval', d.i32(0)),",
      [
        "    d.if_(andThen(d.and(d.and(d.get('isPV'),d.get('allowNull')),d.and(d.eqz(d.get('inCheck')),d.eqz(d.gget('halfmove')))),",
        "      andThen(d.i64_eq(h.ld64A(TT_KEYS,d.get('ttIdx')),d.gget('hash')),",
        "        d.and(d.and(d.eq(d.get('flag'),d.i32(1)),d.ne(d.get('ttBest'),d.i32(0))),",
        "          d.and(d.eq(d.ld16u(d.get('ttPtr'),12),d.gget('searchAge')),d.eq(d.shr(d.shl(d.get('ttWord2'),d.i32(8)),d.i32(24)),d.get('depth')))))),[",
        "      d.set('ttVal',d.ld32(d.get('ttPtr'),4)),",
        "      d.if_(d.lt(d.abs32(d.get('ttVal')),d.i32(MATE_BOUND)),[d.ret(d.get('ttVal'))])",
        "    ]),",
        "    d.set('staticEval', d.i32(0)),"
      ].join('\n'));
  }
  s=s.slice(0,a)+q+s.slice(b);fs.writeFileSync(f,s);
  const bytes=require('./build_v6_1_armx15_wasm.cjs').buildArmx15WasmBytes(true);
  assert.ok(WebAssembly.validate(bytes));
  const m=path.join(__dirname,'../models/v6_3.js'),v=fs.readFileSync(m,'utf8'),marker=/\/\* __WASM_B64_START__ \*\/ '[^']*'/;
  assert.ok(marker.test(v));fs.writeFileSync(m,v.replace(marker,"/* __WASM_B64_START__ */ '"+Buffer.from(bytes).toString('base64')+"'"));
  console.log(name,'Soprano derivative, native kernel',bytes.length);
}else{
  run('wave_pivot.cjs','pivot','v6_3');
  const f=path.join(__dirname,'../models/v6_2.js');let s=fs.readFileSync(f,'utf8');
  const change=(a,b)=>{assert.ok(s.includes(a),'Missing anchor '+a);s=s.replace(a,b)};
  if(name==='prism'){
    // Repeated same-direction failures already disprove nearby windows.
    // Open only the disproved side after two failures; preserve the opposite bound.
    change("      let aborted = false;\n\n      while (true) {","      let aborted = false;\n      let lowRetries=0, highRetries=0;\n\n      while (true) {");
    change("          alpha = delta >= 160 ? -INF : Math.max(-INF, lower);","          alpha = (++lowRetries >= 2 || delta >= 160) ? -INF : Math.max(-INF, lower);");
    change("          beta = delta >= 160 ? INF : Math.min(INF, upper);","          beta = (++highRetries >= 2 || delta >= 160) ? INF : Math.min(INF, upper);");
    // If the root just changed, avoid narrow aspiration around a stale leader.
    change("        alpha = prevScore - delta;\n        beta = prevScore + delta;","        const uncertain=ultraPlan && lastFullDepth>=4 && bestMove!==prevBestMove;\n        const width=uncertain?Math.max(delta,Math.min(190,delta+Math.floor(osc/2))):delta;\n        alpha = Math.max(-INF,prevScore-width);\n        beta = Math.min(INF,prevScore+width);");
  }
  if(name==='sentinel'){
    // When the final two roots are very close, avoid two searches of the
    // strongest challenger: run one full-window same-depth check instead.
    change("            const sc = W.evalCandidate(i,checkDepth-1,-threshold-1,-threshold,cap);",
      "            if (secondBestGap<=12 && i===(leaderIndex===0?1:0)) {\n              const exact=W.evalCandidate(i,checkDepth-1,-INF,INF,cap);\n              if(W.getNodeCount()>=cap || exact===-INF) break;\n              verifiedRivals++;\n              if(exact>threshold){bestVerified=exact;chosenMove=memI32[rootMoveBase+i];tacticalRescues++;}\n              continue;\n            }\n            const sc = W.evalCandidate(i,checkDepth-1,-threshold-1,-threshold,cap);");
    change("        const leaderCap = Math.min(cap, W.getNodeCount()+Math.floor((cap-W.getNodeCount())*0.55));",
      "        const leaderShare=(recoveredMove||scoreFloor!==null)?0.65:secondBestGap<=12?0.45:0.55;\n        const leaderCap = Math.min(cap, W.getNodeCount()+Math.floor((cap-W.getNodeCount())*leaderShare));");
  }
  if(name==='cadence'){
    // More aggressive time saving only after independently completed stable
    // root iterations, while close/unstable roots keep the full deadline.
    change("        const fraction = stable ? (prevScore >= (timePolicy.winningScore ?? INF)",
      "        let fraction = stable ? (prevScore >= (timePolicy.winningScore ?? INF)");
    change("        if (stable) budgetLimitedIterations++;",
      "        if(stable && ultraStableFullIterations>=3 && secondBestGap>=90 && lastFullDepth>=12 && prevScore>=0) fraction=Math.min(fraction,0.36);\n        if(stable && (secondBestGap<18 || lastFullDepth<completedDepth || ultraStableFullIterations<2)) fraction=Math.max(fraction,0.82);\n        if (stable && fraction<1) budgetLimitedIterations++;");
  }
  fs.writeFileSync(f,s);console.log(name,'ARMX experiment, original ceilings preserved');
}
