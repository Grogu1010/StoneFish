'use strict';
// Make middlegame lazy evaluation include the same pawn-structure terms
// on cache misses as on hits. Reuse the original pure pawn evaluator;
// preserve the existing sparse-endgame miss fallback and all margins.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),ep=path.join(__dirname,'wasm_v64_eval.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),e=fs.readFileSync(ep,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,"['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['lazyPawnFills',0],");
fs.writeFileSync(lp,l);
const a=e.indexOf("  b.addFunc('computeLazyEval',");assert.ok(a>=0);let q=e.slice(a);
q=once(q,"    d.set('pIdx', h.pawnTTIdx()),",`    d.set('pIdx', h.pawnTTIdx()),
    d.if_(d.and(d.gt(d.get('cp'),d.i32(6)),d.ifVal(h.ld8uA(M.pawnTTValid,d.get('pIdx')),T_I32,
      d.i64_ne(pawnLoad('pawnTTKey',d.get('pIdx'),'ld64'),d.gget('pawnHash')),d.i32(1))),[
      d.call('evaluatePawnStruct',d.get('pIdx'),
        d.i64_or(d.i64_shl(d.i64_and(d.gget('wPawns'),d.i64(NOT_A_64)),d.i64(7n)),d.i64_shl(d.i64_and(d.gget('wPawns'),d.i64(NOT_H_64)),d.i64(9n))),
        d.i64_or(d.i64_shru(d.i64_and(d.gget('bPawns'),d.i64(NOT_A_64)),d.i64(9n)),d.i64_shru(d.i64_and(d.gget('bPawns'),d.i64(NOT_H_64)),d.i64(7n)))),
      d.gset('lazyPawnFills',d.add(d.gget('lazyPawnFills'),d.i32(1)))
    ]),`);
e=e.slice(0,a)+q;fs.writeFileSync(ep,e);
s=once(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n    d.gset('lazyPawnFills',d.i32(0)),");
s=once(s,"  // 21. Utility / stats / reset exports","  b.addFunc('getLazyPawnFills',[],T_I32,[],()=>d.gget('lazyPawnFills'),true);\n\n  // 21. Utility / stats / reset exports");
fs.writeFileSync(sp,s);
