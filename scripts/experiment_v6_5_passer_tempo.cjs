'use strict';
// Diagnostic only: verify the existing side-to-move pawn race term.
// A defending king moving first has one extra tempo before/at capture
// of a newly promoted piece. This is a geometric heuristic, not a
// claim that the square rule solves protected or contested races.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_eval.cjs');let s=fs.readFileSync(p,'utf8');
const a="d.set('tempo', d.eq(d.get('side'), d.neg(d.get('side')))),";
const b="d.set('tempo', d.eq(d.gget('side'), d.neg(d.get('side')))),";
assert.equal(s.split(a).length,1,"Unexpected obsolete expression");
assert.equal(s.split(b).length,2,"Expected existing correct side-to-move comparison");
const end="  // 9. evaluateEndgameDrive(eg) -> i32";
assert.equal(s.split(end).length,2);s=s.replace(end,()=>`  b.addFunc('debugPasserRacePressure', [['passers',T_I64],['side',T_I32],['defenderKing',T_I32],['defenderPieces',T_I64]], T_I32, [],
    ()=>d.call('passerRacePressure',d.get('passers'),d.get('side'),d.get('defenderKing'),d.get('defenderPieces')),true);

`+end);
fs.writeFileSync(p,s);
