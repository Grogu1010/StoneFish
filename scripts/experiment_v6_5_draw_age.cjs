'use strict';
// Preserve ordinary TT ordering/evaluation and reuse near-draw search
// bounds only if their originating root used the same draw utility.
// 256 age-tagged words occupy an unused 1KiB gap, not the TT itself.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const layout=path.join(__dirname,'wasm_v64_layout.cjs'),file=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(layout,'utf8');
l=once(l,'  // Hash tables\n','  drawAgeContext: 0x7E400, // i32[256] -> 0x7E800\n\n  // Hash tables\n');
fs.writeFileSync(layout,l);
let s=fs.readFileSync(file,'utf8');
s=once(s,"  if(process.env.STONEFISH_V65_TT_DRAW_GUARD!=='1')return cond;","  if(process.env.STONEFISH_V65_TT_DRAW_GUARD!=='1')return andThen(cond,d.call('drawAgeContextOK',d.shru(d.get('ttWord2'),d.i32(16)),d.get('ttVal')));");
s=once(s,"  b.addFunc('setContempt', [['c', T_I32]], T_VOID, [], () => d.gset('armx11Contempt', d.get('c')), true);",`  b.addFunc('drawAgeContextOK',[['age',T_I32],['score',T_I32]],T_I32,[],()=>d.seq(
    d.if_(d.or(d.eq(d.get('age'),d.gget('searchAge')),d.gt(d.abs32(d.get('score')),d.i32(64))),[d.ret(d.i32(1))]),
    d.eq(h.ld32A(M.drawAgeContext,d.and(d.get('age'),d.i32(255))),
      d.or(d.shl(d.get('age'),d.i32(16)),d.and(d.mul(d.gget('rootSide'),d.gget('armx11Contempt')),d.i32(65535))))
  ),true);
  b.addFunc('getDrawAge',[],T_I32,[],()=>d.gget('searchAge'),true);
  b.addFunc('setContempt', [['c', T_I32]], T_VOID, [], () => d.seq(
    d.gset('armx11Contempt',d.get('c')),
    h.st32A(M.drawAgeContext,d.and(d.gget('searchAge'),d.i32(255)),
      d.or(d.shl(d.gget('searchAge'),d.i32(16)),d.and(d.mul(d.gget('rootSide'),d.get('c')),d.i32(65535))))
  ), true);`);
s=once(s,'    d.memoryClear(M.ttTable, M.TT_SIZE * 16),','    d.memoryClear(M.ttTable, M.TT_SIZE * 16),\n    d.memoryClear(M.drawAgeContext, 256 * 4),');
fs.writeFileSync(file,s);
