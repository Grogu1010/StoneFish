'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const mode=process.argv[2];assert.ok(['evidence','matesense','cacheline','norepeat'].includes(mode));
const f=path.join(__dirname,'wasm_v61_search.cjs');let s=fs.readFileSync(f,'utf8');
function change(a,b){assert.ok(s.includes(a),'Missing '+a.slice(0,100));s=s.replace(a,b)}
function section(start,end,fn){const a=s.indexOf(start),b=s.indexOf(end,a+1);assert.ok(a>=0&&b>a);const old=s.slice(a,b);const next=fn(old);assert.notEqual(next,old);s=s.slice(0,a)+next+s.slice(b)}
function replaceIn(src,a,b){assert.ok(src.includes(a),'Missing '+a.slice(0,100));return src.replace(a,b)}
if(mode==='evidence'){
  // Use a recent deep upper bound as evidence against speculative cutoffs.
  // No new cutoff is inferred from a shallower entry.
  section("  b.addFunc('alphaBeta'","    d.set('legalMoves', d.i32(0))",q=>{
    q=replaceIn(q,"['R', T_I32], ['score', T_I32], ['rfpBase', T_I32], ['margin', T_I32],","['R', T_I32], ['score', T_I32], ['rfpBase', T_I32], ['margin', T_I32], ['oppEvidence',T_I32],");
    q=replaceIn(q,"    d.set('ttStaticEval', d.i32(32767)),","    d.set('ttStaticEval', d.i32(32767)),\n    d.set('oppEvidence',d.i32(0)),");
    q=replaceIn(q,"        d.set('ttBest', d.ld32(d.get('ttPtr'), 0)),","        d.set('ttBest', d.ld32(d.get('ttPtr'), 0)),\n        d.if_(andThen(d.and(d.eq(d.get('flag'),d.i32(3)),d.eq(d.ld16u(d.get('ttPtr'),12),d.gget('searchAge'))),d.and(d.ge(d.shr(d.shl(d.get('ttWord2'),d.i32(8)),d.i32(24)),d.sub(d.get('depth'),d.i32(1))),d.and(d.lt(d.abs32(d.ld32(d.get('ttPtr'),4)),d.i32(MATE_BOUND)),d.lt(d.ld32(d.get('ttPtr'),4),d.get('beta'))))),[d.set('oppEvidence',d.i32(1))]),");
    q=replaceIn(q,"d.and(d.get('allowNull'), d.ge(d.get('depth'), d.i32(3))),","d.and(d.and(d.get('allowNull'),d.eqz(d.get('oppEvidence'))), d.ge(d.get('depth'), d.i32(3))),");
    q=replaceIn(q,"d.and(d.get('allowNull'), d.ge(d.get('depth'), d.i32(2)))","d.and(d.and(d.get('allowNull'),d.eqz(d.get('oppEvidence'))), d.ge(d.get('depth'), d.i32(2)))");
    q=replaceIn(q,"d.if_(d.and(d.ge(d.get('depth'), d.i32(5)),","d.if_(d.and(d.and(d.ge(d.get('depth'), d.i32(5)),d.eqz(d.get('oppEvidence'))),");
    // A contradictory upper bound also discourages a material-only RFP
    // near the bound. Keep the exact normal search available.
    q=replaceIn(q,"d.if_(d.ge(d.sub(d.get('staticEval'), d.get('margin')), d.get('beta')), [d.ret(d.sub(d.get('staticEval'), d.get('margin')))])","d.if_(d.and(d.eqz(d.get('oppEvidence')),d.ge(d.sub(d.get('staticEval'), d.get('margin')), d.get('beta'))), [d.ret(d.sub(d.get('staticEval'), d.get('margin')))])");
    q=replaceIn(q,"d.ge(d.sub(d.sub(d.get('lazy'), d.mul(d.i32(76), d.get('depth'))), d.get('lazyMargin')), d.get('beta'))), [","d.and(d.eqz(d.get('oppEvidence')),d.ge(d.sub(d.sub(d.get('lazy'), d.mul(d.i32(76), d.get('depth'))), d.get('lazyMargin')), d.get('beta')))), [");
    return q;
  });
}
if(mode==='matesense'){
  // Scores encode mate distance from the root. These bounds are mathematical
  // limits, not shallower search or heuristic forward pruning.
  const guard=[
    "    d.if_(d.or(d.le(d.get('alpha'),d.i32(-MATE_BOUND)),d.ge(d.get('beta'),d.i32(MATE_BOUND))),[",
    "      d.set('alpha',d.max32(d.get('alpha'),d.add(d.i32(-MATE_SCORE),d.get('ply')))),",
    "      d.set('beta',d.min32(d.get('beta'),d.sub(d.i32(MATE_SCORE-1),d.get('ply')))),",
    "      d.if_(d.ge(d.get('alpha'),d.get('beta')),[d.ret(d.get('alpha'))])",
    "    ]),"
  ].join('\n');
  s=s.replaceAll("    d.set('isPV', d.gt(d.sub(d.get('beta'), d.get('alpha')), d.i32(1))),",guard+"\n    d.set('isPV', d.gt(d.sub(d.get('beta'), d.get('alpha')), d.i32(1))),");
  assert.equal(s.split("d.i32(MATE_SCORE-1)").length,3);
}
if(mode==='cacheline'){
  // An in-window quiescence result from a fully evaluated, non-lazy PV
  // is useful evidence on a later null-window visit. Currently such results
  // are thrown away. Keep stand-pat/upper/lower distinct and never store aborts.
  section("  b.addFunc('qsearch'","  // 14. runProbCut",q=>{
    const anchor="    d.get('alpha')\n  ));";
    q=replaceIn(q,anchor,[
"    d.if_(d.and(d.and(d.get('isPV'),d.eqz(d.get('usedLazy'))),d.and(d.gt(d.get('bestQScore'),d.get('origAlpha')),d.and(d.lt(d.get('bestQScore'),d.get('beta')),d.lt(d.abs32(d.get('bestQScore')),d.i32(MATE_BOUND))))),[",
"      d.if_(d.and(d.lt(d.gget('halfmove'),d.i32(4)),d.or(d.eqz(d.ld8u(d.get('ttPtr'),11)),d.or(d.ne(d.ld16u(d.get('ttPtr'),12),d.gget('searchAge')),d.le(d.ld8s(d.get('ttPtr'),10),d.get('qTTDepth'))))),[",
"        d.call('storeTT',d.get('ttIdx'),d.get('qTTDepth'),d.get('bestQScore'),d.get('bestQMove'),d.get('ply'),d.i32(1),d.ifVal(d.eqz(d.get('inCheck')),T_I32,d.get('standPat'),d.i32(32767)))",
"      ])",
"    ]),",
anchor].join('\n'));return q;
  });
}
if(mode==='norepeat'){
  // Cache local negative results from lazy probes. The exact same window,
  // same board and same reduction need not be searched twice.
  section("  b.addFunc('alphaBeta'","    d.set('legalMoves', d.i32(0))",q=>{
    q=replaceIn(q,"['R', T_I32], ['score', T_I32], ['rfpBase', T_I32], ['margin', T_I32],","['R', T_I32], ['score', T_I32], ['rfpBase', T_I32], ['margin', T_I32], ['triedNullR',T_I32], ['triedRazor',T_I32],");
    q=replaceIn(q,"    d.set('lazyFutility', d.i32(0)),","    d.set('lazyFutility', d.i32(0)),\n    d.set('triedNullR',d.i32(-1)),\n    d.set('triedRazor',d.i32(0)),");
    q=replaceIn(q,"              d.set('score', d.call('qsearch', d.get('alpha'), d.add(d.get('alpha'), d.i32(1)), d.get('ply'), d.i32(6))),\n              d.if_(d.le(d.get('score'), d.get('alpha')), [d.ret(d.get('score'))])","              d.set('score', d.call('qsearch', d.get('alpha'), d.add(d.get('alpha'), d.i32(1)), d.get('ply'), d.i32(6))),\n              d.if_(d.gget('abortSearch'),[d.ret(d.get('alpha'))]),\n              d.set('triedRazor',d.i32(1)),\n              d.if_(d.le(d.get('score'), d.get('alpha')), [d.ret(d.get('score'))])");
    q=replaceIn(q,"              h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),","              d.set('triedNullR',d.get('R')),\n              h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),");
    const a=q.indexOf("      // Razoring"),b=q.indexOf("      // NMP",a);assert.ok(a>=0&&b>a);
    q=q.slice(0,a)+q.slice(a,b).replace("d.if_(d.and(d.eq(d.get('depth'), d.i32(2)),","d.if_(d.and(d.and(d.eq(d.get('depth'), d.i32(2)),d.eqz(d.get('triedRazor'))),")+q.slice(b);
    const n=q.indexOf("      // NMP"),p=q.indexOf("      // ProbCut",n);assert.ok(n>=0&&p>n);
    let nm=q.slice(n,p);nm=replaceIn(nm,"        h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),","        d.if_(d.ne(d.get('R'),d.get('triedNullR')),[\n        h.st64A(M.repPathHash, d.get('ply'), d.gget('hash')),");
    nm=replaceIn(nm,"        d.if_(d.ge(d.get('score'), d.get('beta')), [d.ret(d.get('beta'))])\n      ]),","        d.if_(d.ge(d.get('score'), d.get('beta')), [d.ret(d.get('beta'))])\n        ])\n      ]),");return q.slice(0,n)+nm+q.slice(p);
  });
}
fs.writeFileSync(f,s);
const bytes=require('./build_v6_1_armx15_wasm.cjs').buildArmx15WasmBytes(true);
assert.ok(WebAssembly.validate(bytes));
const m=path.join(__dirname,'../models/v6_3.js'),v=fs.readFileSync(m,'utf8'),marker=/\/\* __WASM_B64_START__ \*\/ '[^']*'/;
assert.ok(marker.test(v));fs.writeFileSync(m,v.replace(marker,"/* __WASM_B64_START__ */ '"+Buffer.from(bytes).toString('base64')+"'"));
console.log(mode,'native kernel',bytes.length,'bytes; ARMX untouched');
