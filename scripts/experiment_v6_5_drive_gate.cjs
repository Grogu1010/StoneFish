'use strict';
// The old king-confinement/mate-drive term rewards pushing the opposing
// king to the edge even when it has material to fight with. Keep the
// legacy bare-king behavior, but let material, pawn and mobility terms
// evaluate contested endgames. Apply consistently to full and lazy eval.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const file=path.join(__dirname,'wasm_v64_eval.cjs');
let s=fs.readFileSync(file,'utf8');
function once(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
const bare="d.or(d.and(d.eqz(d.gget('incWPhase')),d.i64_eqz(d.gget('wPawns'))),d.and(d.eqz(d.gget('incBPhase')),d.i64_eqz(d.gget('bPawns'))))";
const full="d.and(d.le(d.get('clampedPhase'), d.i32(6)), d.gt(d.abs32(d.get('eg')), d.i32(220)))";
const lazy="d.and(d.le(d.get('cp'), d.i32(6)), d.ge(d.get('absEg'), d.i32(540)))";
once(full,"d.and("+bare+","+full+")");
once(lazy,"d.and("+bare+","+lazy+")");
fs.writeFileSync(file,s);
