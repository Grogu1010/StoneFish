'use strict';
// Blend shared pawn-structure and king/phase-context correction.
// Split each side's existing table in half; no new memory allocation.
// Both histories receive the original bounded update, the read gives
// 3/4 weight to the shared correction and 1/4 to the contextual one.
const fs=require('node:fs'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
function patch(src,a,b){if(src.split(a).length!==2)throw Error('BlendCorrection anchor '+a);return src.replace(a,b);}
const a="  corrIdx: () => d.add(\n    d.ifVal(d.eq(d.gget('side'), d.i32(1)), T_I32, d.i32(0), d.i32(M.CORR_SIZE)),\n    d.and(d.wrap(d.i64_xor(d.gget('pawnHash'), d.i64_shru(d.gget('pawnHash'), d.i64(32n)))), d.i32(M.CORR_MASK))\n  ),";
const region=k=>"d.or(d.and(d.shru(d.gget('"+k+"'),d.i32(1)),d.i32(3)),d.and(d.shru(d.gget('"+k+"'),d.i32(3)),d.i32(4)))";
const ctx="d.or(d.or("+region('wk')+",d.shl("+region('bk')+",d.i32(3))),d.shl(d.min32(d.i32(3),d.shru(d.gget('incPhase'),d.i32(3))),d.i32(6)))";
const pawn="d.wrap(d.i64_xor(d.gget('pawnHash'),d.i64_shru(d.gget('pawnHash'),d.i64(32n))))";
l=patch(l,a,a.replace("d.i32(M.CORR_MASK)","d.i32(M.CORR_MASK >>> 1)")+`
  corrContextIdx: () => d.add(
    d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I32,d.i32(M.CORR_SIZE/2),d.i32(M.CORR_SIZE*3/2)),
    d.and(d.xor(${pawn},d.mul(${ctx},d.i32(0x45d9f3b))),d.i32(M.CORR_MASK >>> 1))
  ),`);
s=patch(s,"return clamp32(d.shr(h.ld16sA(M.corrHist, h.corrIdx()), d.i32(shift)), -120, 120);",
 "return clamp32(d.shr(d.add(d.mul(h.ld16sA(M.corrHist,h.corrIdx()),d.i32(3)),h.ld16sA(M.corrHist,h.corrContextIdx())),d.i32(shift+2)),-120,120);");
const update="            h.st16A(M.corrHist, d.get('cIdx'),\n              d.add(d.get('cOld'), d.div(d.mul(d.sub(d.get('cTarget'), d.get('cOld')), d.get('cWeight')), d.i32(128))))";
s=patch(s,update,update+",\n            d.set('cIdx',h.corrContextIdx()),\n            d.set('cOld',h.ld16sA(M.corrHist,d.get('cIdx'))),\n"+update);
fs.writeFileSync(lp,l);fs.writeFileSync(sp,s);
