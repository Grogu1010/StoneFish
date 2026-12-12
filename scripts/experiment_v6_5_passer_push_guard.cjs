'use strict';
// Protect a narrow class of advanced passed-pawn quiet moves from
// shallow quiet pruning. This does not classify positions as wins,
// extend the horizon or change the main evaluation/draw policy.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,"['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['passerGuardCandidates',0],");
fs.writeFileSync(lp,l);
s=once(s,"  // 13. qsearch(alpha, beta, ply, qDepth) -> i32",`  b.addFunc('criticalQuietPasser',[['m',T_I32]],T_I32,[['to',T_I32],['rank',T_I32]],()=>d.seq(
    d.if_(d.ne(d.and(d.shru(d.get('m'),d.i32(12)),d.i32(7)),d.i32(1)),[d.ret(d.i32(0))]),
    d.set('to',d.and(d.shru(d.get('m'),d.i32(6)),d.i32(63))),
    d.set('rank',d.shr(d.get('to'),d.i32(3))),
    d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I32,
      andThen(d.or(d.ge(d.get('rank'),d.i32(6)),d.and(d.eq(d.get('rank'),d.i32(5)),d.le(d.gget('incPhase'),d.i32(6)))),
        d.i64_eqz(d.i64_and(d.gget('bPawns'),h.ld64A(M.PASSED_W,d.get('to'))))),
      andThen(d.or(d.le(d.get('rank'),d.i32(1)),d.and(d.eq(d.get('rank'),d.i32(2)),d.le(d.gget('incPhase'),d.i32(6)))),
        d.i64_eqz(d.i64_and(d.gget('wPawns'),h.ld64A(M.PASSED_B,d.get('to'))))))
  ),true);

  // 13. qsearch(alpha, beta, ply, qDepth) -> i32`);
const a=s.indexOf("  b.addFunc('alphaBeta',"),z=s.indexOf("  // 16.",a);assert.ok(a>=0&&z>a);
let q=s.slice(a,z);
q=once(q,"['fastCheckOnly', T_I32], ['flags', T_I32],","['fastCheckOnly', T_I32], ['flags', T_I32], ['criticalPasser',T_I32],");
q=once(q,"            d.set('flags', d.and(d.shru(d.get('m'), d.i32(21)), d.i32(15))),",`            d.set('flags', d.and(d.shru(d.get('m'), d.i32(21)), d.i32(15))),
            d.set('criticalPasser',andThen(d.and(d.lt(d.get('ply'),d.i32(16)),d.eqz(d.get('inCheck'))),
              andThen(d.eqz(d.get('isPV')),andThen(d.or(d.get('canFutility'),d.or(d.ge(d.get('legalMoves'),d.get('lmpLimit')),d.le(d.get('depth'),d.i32(3)))),
                d.call('criticalQuietPasser',d.get('m')))))),
            d.if_(d.get('criticalPasser'),[d.gset('passerGuardCandidates',d.add(d.gget('passerGuardCandidates'),d.i32(1)))]),`);
q=once(q,"d.brIfL('qNext', andThen(d.and(d.ne(d.get('fastCheckOnly'), d.i32(0)), d.eqz(d.and(d.get('flags'), d.i32(14)))),","d.brIfL('qNext', andThen(d.and(d.eqz(d.get('criticalPasser')),d.and(d.ne(d.get('fastCheckOnly'), d.i32(0)), d.eqz(d.and(d.get('flags'), d.i32(14))))),");
q=once(q,"d.brIfL('qNext', andThen(d.and(d.and(d.eq(d.get('qPhase'), d.i32(1)), d.ge(d.get('legalMoves'), d.i32(1))),","d.brIfL('qNext', andThen(d.and(d.and(d.eqz(d.get('criticalPasser')),d.and(d.eq(d.get('qPhase'), d.i32(1)), d.ge(d.get('legalMoves'), d.i32(1)))),");
// Never turn the passer protection into a fictitious gives-check flag.
q=once(q,"d.set('preCheck', d.ifVal(d.and(d.ne(d.get('fastCheckOnly'), d.i32(0)), d.eqz(d.and(d.get('flags'), d.i32(14)))),","d.set('preCheck', d.ifVal(d.and(d.eqz(d.get('criticalPasser')),d.and(d.ne(d.get('fastCheckOnly'), d.i32(0)), d.eqz(d.and(d.get('flags'), d.i32(14))))),");
q=once(q,"d.if_(d.and(d.ge(d.get('legalMoves'), d.i32(1)), d.and(d.eqz(d.get('inCheck')), d.eqz(d.and(d.get('flags'), d.i32(14))))), [","d.if_(d.and(d.eqz(d.get('criticalPasser')),d.and(d.ge(d.get('legalMoves'), d.i32(1)), d.and(d.eqz(d.get('inCheck')), d.eqz(d.and(d.get('flags'), d.i32(14)))))), [");
q=once(q,"d.if_(d.and(d.or(d.get('canFutility'), d.gt(d.get('legalMoves'), d.get('lmpLimit'))),","d.if_(d.and(d.and(d.eqz(d.get('criticalPasser')),d.or(d.get('canFutility'), d.gt(d.get('legalMoves'), d.get('lmpLimit')))),");
s=s.slice(0,a)+q+s.slice(z);
s=once(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n    d.gset('passerGuardCandidates',d.i32(0)),");
s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('getPasserGuardCandidates',[],T_I32,[],()=>d.gget('passerGuardCandidates'),true);

  // 21. Utility / stats / reset exports`);
fs.writeFileSync(sp,s);
