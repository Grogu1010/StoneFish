'use strict';
// Pure pawn material is not yet mating material. Retain existing
// mop-up scoring for every position containing a non-pawn piece,
// but use ordinary pawn-race evaluation for pawn versus bare king.
// No solved moves or tablebase scores.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_eval.cjs');
let s=fs.readFileSync(p,'utf8');
for(const side of ['w','b']){
 const a="d.or(d.ge(d.get('"+side+"Phase'), d.i32(2)), d.gt(d.get('"+side+"pc'), d.i32(0)))";
 const b="d.or(d.ge(d.get('"+side+"Phase'), d.i32(2)), d.and(d.gt(d.get('"+side+"Phase'),d.i32(0)),d.gt(d.get('"+side+"pc'), d.i32(0))))";
 if(s.split(a).length!==2)throw Error('PawnRace anchor '+side);
 s=s.replace(a,b);
}
fs.writeFileSync(p,s);
