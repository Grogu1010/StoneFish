'use strict';
// Base-model experiments: native search changes only. ARMX and its configuration stay identical.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const mode=process.argv[2];
assert.ok(['relay','resolve'].includes(mode));
const f=path.join(__dirname,'wasm_v61_search.cjs');
let s=fs.readFileSync(f,'utf8');
function change(a,b){assert.ok(s.includes(a),'Missing '+a.slice(0,100));s=s.replace(a,b)}
if(mode==='precision'||mode==='fusion'){
  // Test quiet checks against the virtual board after the move. The previous
  // geometric approximation could misclassify discovered and sliding checks.
  const a=s.indexOf("  b.addFunc('quietGivesCheckBeforeMake'"),b=s.indexOf("\n  // 13. qsearch",a);
  assert.ok(a>0&&b>a);
  s=s.slice(0,a)+[
"  b.addFunc('quietGivesCheckBeforeMake', [['m', T_I32]], T_I32, [",
"    ['king', T_I32], ['from', T_I32], ['to', T_I32], ['piece', T_I32], ['white', T_I32],",
"    ['fromBit', T_I64], ['toBit', T_I64], ['occ', T_I64], ['diag', T_I64], ['orth', T_I64]",
"  ], () => d.seq(",
"    d.set('white',d.eq(d.gget('side'),d.i32(1))),",
"    d.set('king',d.ifVal(d.get('white'),T_I32,d.gget('bk'),d.gget('wk'))),",
"    d.set('from',d.and(d.get('m'),d.i32(63))),",
"    d.set('to',d.and(d.shru(d.get('m'),d.i32(6)),d.i32(63))),",
"    d.set('piece',d.and(d.shru(d.get('m'),d.i32(12)),d.i32(7))),",
"    d.set('toBit',d.bit64(d.get('to'))),",
"    d.if_(d.eq(d.get('piece'),d.i32(1)),[",
"      d.if_(d.i64_ne(d.i64_and(d.get('toBit'),d.ifVal(d.get('white'),T_I64,h.ld64A(M.W_PAWN_ATK_TO,d.get('king')),h.ld64A(M.B_PAWN_ATK_TO,d.get('king')))),d.i64(0n)),[d.ret(d.i32(1))])",
"    ]),",
"    d.if_(d.eq(d.get('piece'),d.i32(2)),[d.if_(d.i64_ne(d.i64_and(d.get('toBit'),h.ld64A(M.KNIGHT_ATK,d.get('king'))),d.i64(0n)),[d.ret(d.i32(1))])]),",
"    d.set('fromBit',d.bit64(d.get('from'))),",
"    // Unless either square is on a king ray, no slider check can change.",
"    d.if_(d.i64_eqz(d.i64_and(d.i64_or(d.get('fromBit'),d.get('toBit')),h.ld64A(M.QUEEN_MASK,d.get('king')))),[d.ret(d.i32(0))]),",
"    d.set('occ',d.i64_or(d.i64_and(d.i64_or(d.gget('wOcc'),d.gget('bOcc')),d.not64(d.get('fromBit'))),d.get('toBit'))),",
"    d.set('diag',d.i64_and(d.ifVal(d.get('white'),T_I64,d.i64_or(d.gget('wBishops'),d.gget('wQueens')),d.i64_or(d.gget('bBishops'),d.gget('bQueens'))),d.not64(d.get('fromBit')))),",
"    d.if_(d.or(d.eq(d.get('piece'),d.i32(3)),d.eq(d.get('piece'),d.i32(5))),[d.set('diag',d.i64_or(d.get('diag'),d.get('toBit')))]),",
"    d.set('diag',d.i64_and(d.get('diag'),h.ld64A(M.DIAG_MASK,d.get('king')))),",
"    d.if_(andThen(d.i64_ne(d.get('diag'),d.i64(0n)),d.i64_ne(d.i64_and(d.get('diag'),d.call('bishopAttacks',d.get('king'),d.get('occ'))),d.i64(0n))),[d.ret(d.i32(1))]),",
"    d.set('orth',d.i64_and(d.ifVal(d.get('white'),T_I64,d.i64_or(d.gget('wRooks'),d.gget('wQueens')),d.i64_or(d.gget('bRooks'),d.gget('bQueens'))),d.not64(d.get('fromBit')))),",
"    d.if_(d.or(d.eq(d.get('piece'),d.i32(4)),d.eq(d.get('piece'),d.i32(5))),[d.set('orth',d.i64_or(d.get('orth'),d.get('toBit')))]),",
"    d.set('orth',d.i64_and(d.get('orth'),h.ld64A(M.ORTH_MASK,d.get('king')))),",
"    andThen(d.i64_ne(d.get('orth'),d.i64(0n)),d.i64_ne(d.i64_and(d.get('orth'),d.call('rookAttacks',d.get('king'),d.get('occ'))),d.i64(0n)))",
"  ));",
""
  ].join('\n')+s.slice(b);
  // Never discard an actual checking move solely on historical quiet-move statistics.
  change("            d.brIfL('qNext', d.and(d.and(d.eq(d.get('qPhase'), d.i32(1)), d.ge(d.get('legalMoves'), d.i32(1))),\n              d.and(d.gt(d.get('histPruneThresh'), d.i32(-900000)), d.lt(d.get('hCur'), d.get('histPruneThresh'))))),",
    "            d.brIfL('qNext', andThen(d.and(d.and(d.eq(d.get('qPhase'),d.i32(1)),d.ge(d.get('legalMoves'),d.i32(1))),d.and(d.gt(d.get('histPruneThresh'),d.i32(-900000)),d.lt(d.get('hCur'),d.get('histPruneThresh')))),andThen(d.eqz(d.and(d.get('flags'),d.i32(14))),d.eqz(d.call('quietGivesCheckBeforeMake',d.get('m')))))),");
}
if(mode==='relay'||mode==='resolve'){
  // Stronger PV move recovery: if a reduced scout already lands in the
  // principal window, immediately search at original full depth/window.
  // Do not run a full-depth null-window search and then the same full-depth PV.
  const a=s.indexOf("              d.if_(d.and(d.and(d.gt(d.get('reduction'), d.i32(0)), d.gt(d.get('score'), d.get('alpha')))");
  assert.ok(a>0);
  const b=s.indexOf("\n            ]),",a);assert.ok(b>a);
  const old=s.slice(a,b);
  assert.ok(old.includes("d.lt(d.get('score'), d.get('beta'))"));
  s=s.slice(0,a)+[
"               d.if_(d.and(d.and(d.gt(d.get('reduction'),d.i32(0)),d.gt(d.get('score'),d.get('alpha'))),d.eqz(d.gget('abortSearch'))),[",
"                 d.if_(d.lt(d.get('score'),d.get('beta')),[",
"                   d.set('score',d.neg(d.call('alphaBeta',d.sub(d.get('depth'),d.i32(1)),d.neg(d.get('beta')),d.neg(d.get('alpha')),d.add(d.get('ply'),d.i32(1)),d.i32(1),d.get('m')))),",
"                   d.set('reduction',d.i32(-1))",
"                 ],[",
"                   d.set('score',d.neg(d.call('alphaBeta',d.sub(d.get('depth'),d.i32(1)),d.sub(d.neg(d.get('alpha')),d.i32(1)),d.neg(d.get('alpha')),d.add(d.get('ply'),d.i32(1)),d.i32(1),d.get('m'))))",
"                 ])",
"               ]),",
"               d.if_(d.and(d.ge(d.get('reduction'),d.i32(0)),d.and(d.and(d.gt(d.get('score'),d.get('alpha')),d.lt(d.get('score'),d.get('beta'))),d.eqz(d.gget('abortSearch')))),[",
"                 d.set('score',d.neg(d.call('alphaBeta',d.sub(d.get('depth'),d.i32(1)),d.neg(d.get('beta')),d.neg(d.get('alpha')),d.add(d.get('ply'),d.i32(1)),d.i32(1),d.get('m'))))",
"               ])"
  ].join('\n')+s.slice(b);
  // Preserve completed same-depth exact cache entries rather than overwriting
  // them with one-sided bounds. No change to depth or cross-position reuse.
  change("    d.set('ptr', h.addr16(M.ttTable, d.get('ttIdx'))),\n    d.if_(d.or(d.ne(d.ld16u(d.get('ptr'), 12), d.gget('searchAge')), d.le(d.ld8s(d.get('ptr'), 10), d.get('depth'))), [",
    "    d.set('ptr', h.addr16(M.ttTable, d.get('ttIdx'))),\n    d.if_(andThen(d.and(d.eq(d.ld16u(d.get('ptr'),12),d.gget('searchAge')),d.eq(d.ld8s(d.get('ptr'),10),d.get('depth'))),d.and(d.and(d.eq(d.ld8u(d.get('ptr'),11),d.i32(1)),d.ne(d.get('flag'),d.i32(1))),d.i64_eq(h.ld64A(TT_KEYS,d.get('ttIdx')),d.gget('hash')))),[d.ret()]),\n    d.if_(d.or(d.ne(d.ld16u(d.get('ptr'), 12), d.gget('searchAge')), d.le(d.ld8s(d.get('ptr'), 10), d.get('depth'))), [");
}

// Both variants start with the exact original Momentum changes above.
if(mode==='relay'){
  // Momentum protects exact TT entries from weaker replacement, but PV
  // search normally ignores them. Reuse an exact result only from the
  // current search age, at identical effective depth, with no reversible
  // history at this position, no mate score and a real cached best move.
  // All other positions keep Momentum's normal full search.
  const a=s.indexOf("  b.addFunc('alphaBeta'"),b=s.indexOf("    d.set('staticEval', d.i32(0)),",a);
  assert.ok(a>=0&&b>a);
  const reuse=[
"    d.if_(andThen(d.and(d.get('isPV'),d.eqz(d.gget('halfmove'))),",
"      andThen(d.and(d.eq(d.get('flag'),d.i32(1)),d.ne(d.get('ttBest'),d.i32(0))),",
"        d.and(d.eq(d.ld16u(d.get('ttPtr'),12),d.gget('searchAge')),d.eq(d.shr(d.shl(d.get('ttWord2'),d.i32(8)),d.i32(24)),d.get('depth'))))),[",
"      d.set('ttVal',d.ld32(d.get('ttPtr'),4)),",
"      d.if_(d.lt(d.abs32(d.get('ttVal')),d.i32(MATE_BOUND)),[d.ret(d.get('ttVal'))])",
"    ]),",
""].join('\n');
  s=s.slice(0,b)+reuse+s.slice(b);
}
if(mode==='resolve'){
  // A reduced fail-high is not proof at the original depth. Momentum
  // already skips an intermediate scout when the reduced score is inside
  // the PV window. If it overshoots beta at a PV node, it still may require
  // two full-depth searches if the next scout settles inside the window.
  // Resolve all reduced improvements at PV nodes with one full-depth
  // full-window search; at null-window nodes retain the original scout.
  // This changes neither the depth nor the requirement to verify.
  change("                 d.if_(d.lt(d.get('score'),d.get('beta')),[",
         "                 d.if_(d.get('isPV'),[");
}

fs.writeFileSync(f,s);
const bytes=require('./build_v6_1_armx15_wasm.cjs').buildArmx15WasmBytes(true);
assert.ok(WebAssembly.validate(bytes));
const m=path.join(__dirname,'../models/v6_3.js'),v=fs.readFileSync(m,'utf8');
const marker=/\/\* __WASM_B64_START__ \*\/ '[^']*'/;
assert.ok(marker.test(v));
fs.writeFileSync(m,v.replace(marker,"/* __WASM_B64_START__ */ '"+Buffer.from(bytes).toString('base64')+"'"));
console.log(mode,'native base kernel',bytes.length,'bytes; ARMX configuration unchanged');
