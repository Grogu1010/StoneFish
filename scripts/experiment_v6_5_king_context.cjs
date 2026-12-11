'use strict';
// Separate learned pawn-structure corrections by king regions and material
// phase. Same table size, learning rule, correction magnitude, and budgets.
// Coarse context retains more sharing than a full position hash.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_layout.cjs');
let s=fs.readFileSync(p,'utf8');
const a="    d.and(d.wrap(d.i64_xor(d.gget('pawnHash'), d.i64_shru(d.gget('pawnHash'), d.i64(32n)))), d.i32(M.CORR_MASK))";
if(s.split(a).length!==2)throw Error('KingContext correction index anchor');
// Two-bit file region and rank half per king, plus four phase bands.
const region=k=>"d.or(d.and(d.shru(d.gget('"+k+"'),d.i32(1)),d.i32(3)),d.and(d.shru(d.gget('"+k+"'),d.i32(3)),d.i32(4)))";
const context="d.or(d.or("+region('wk')+",d.shl("+region('bk')+",d.i32(3))),d.shl(d.min32(d.i32(3),d.shru(d.gget('incPhase'),d.i32(3))),d.i32(6)))";
const b="    d.and(d.xor(d.wrap(d.i64_xor(d.gget('pawnHash'),d.i64_shru(d.gget('pawnHash'),d.i64(32n)))),d.mul("+context+",d.i32(0x45d9f3b))),d.i32(M.CORR_MASK))";
s=s.replace(a,b);fs.writeFileSync(p,s);
