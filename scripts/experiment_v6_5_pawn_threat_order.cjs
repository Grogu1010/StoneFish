'use strict';
// Quiet ordering prior: prefer non-pawn pieces escaping enemy pawn attacks,
// and demote quiet moves that newly enter a pawn attack. Keep all legality
// checks, normal search and budgets. This changes ordering and history-based
// selection heuristics; it is not an exact throughput-only optimization.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs');let s=fs.readFileSync(p,'utf8');
const start=s.indexOf("  b.addFunc('scoreQuietMoves'"),end=s.indexOf("  // 8. pickNextMove",start);
if(start<0||end<0)throw Error('quiet ordering missing');
let f=s.slice(start,end);
function patch(a,b){if(f.split(a).length!==2)throw Error('PawnThreatOrder anchor '+a);f=f.replace(a,b);}
patch("['posEnd', T_I32], ['anyNeg', T_I32]","['posEnd', T_I32], ['anyNeg', T_I32], ['piece',T_I32], ['danger',T_I64]");
patch("    d.set('posEnd', d.i32(0)),",`    d.set('danger',d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I64,
      d.i64_or(d.i64_shru(d.i64_and(d.gget('bPawns'),d.i64(-72340172838076674n)),d.i64(9n)),
        d.i64_shru(d.i64_and(d.gget('bPawns'),d.i64(9187201950435737471n)),d.i64(7n))),
      d.i64_or(d.i64_shl(d.i64_and(d.gget('wPawns'),d.i64(-72340172838076674n)),d.i64(7n)),
        d.i64_shl(d.i64_and(d.gget('wPawns'),d.i64(9187201950435737471n)),d.i64(9n))))),
    d.set('posEnd', d.i32(0)),`);
patch("      d.if_(d.gt(d.get('hv'), d.i32(0)), [",`      d.set('piece',d.and(d.shru(d.get('m'),d.i32(12)),d.i32(7))),
      d.if_(d.and(d.ge(d.get('piece'),d.i32(2)),d.le(d.get('piece'),d.i32(5))),[
        d.set('hv',d.add(d.get('hv'),d.mul(d.ifVal(d.ge(d.get('piece'),d.i32(4)),T_I32,d.i32(1800),d.i32(1000)),
          d.sub(d.ne(d.i64_eqz(d.i64_and(d.get('danger'),d.bit64(d.get('from')))),d.i32(1)),
            d.ne(d.i64_eqz(d.i64_and(d.get('danger'),d.bit64(d.get('to')))),d.i32(1))))))
      ]),
      d.if_(d.gt(d.get('hv'), d.i32(0)), [`);
fs.writeFileSync(p,s.slice(0,start)+f+s.slice(end));
