'use strict';
const d=require('./wasm_dsl.cjs');
const {M,h}=require('./wasm_v67_layout.cjs');
const {NOT_A_64,NOT_H_64}=require('./wasm_v67_movegen.cjs');
const {i64_and:and,i64_or:or,not64:not,popcnt64:count}=d;

// Use exactly the same bitboards in the offline fit and in the playing engine.
function features(us){
  const them=us==='w'?'b':'w';
  const board=name=>d.gget(us+name), enemy=name=>d.gget(them+name);
  const control=d.get(us+'Control'), defended=d.get(them+'Control');
  const twice=d.get(us+'Double'), pawn=d.get(us+'PawnAtk'), hostile=d.get(them+'PawnAtk');
  const men=board('NonPawn'), minor=or(board('Bishops'),board('Knights'));
  const ring=h.ld64A(M.KING_ATK,d.get(them+'kL'));
  const advance=us==='w'?d.i64_shl:d.i64_shru;
  const front=advance(board('Pawns'),d.i64(8n));
  const safe=and(not(d.get('allOcc')),and(not(hostile),or(control,not(defended))));
  const push=and(safe,front);
  const threats=or(advance(and(push,d.i64(NOT_A_64)),d.i64(us==='w'?7n:9n)),
                   advance(and(push,d.i64(NOT_H_64)),d.i64(us==='w'?9n:7n)));
  const half=d.i64(us==='w'?-4294967296n:4294967295n);
  return {
    pawn:count(board('Pawns')), knight:count(board('Knights')), bishop:count(board('Bishops')),
    rook:count(board('Rooks')), queen:count(board('Queens')), pair:d.ge(count(board('Bishops')),d.i32(2)),
    chained:count(and(board('Pawns'),pawn)), blocked:count(and(front,enemy('Pawns'))),
    obstruction:count(and(front,men)), pushThreat:count(and(threats,enemy('NonPawn'))),
    pawnThreat:count(and(pawn,enemy('NonPawn'))), supported:count(and(pawn,minor)),
    exposed:count(and(men,not(control))), overload:count(and(men,and(defended,not(twice)))),
    connected:count(and(men,twice)), heavyAttack:count(and(d.get(us+'Rook'),enemy('Queens'))),
    territory:count(and(half,and(control,not(defended)))), overlap:count(and(half,twice)),
    entry:count(and(half,and(men,not(hostile)))), ring:count(and(ring,twice)),
    pressure:count(and(ring,control)), breach:count(and(ring,and(control,not(defended)))),
    safeRunner:count(and(advance(d.get(us+'PassHi'),d.i64(8n)),safe)),
    pawnCover:count(and(ring,enemy('Pawns'))), battery:count(and(d.get(us+'MinorControl'),enemy('Pawns')))
  };
}
const names=Object.keys(features('w'));
function score(weights){
  const w=features('w'),b=features('b');
  // Training runs evaluate only, leaving the move buffer available as scratch.
  return names.map((key,i)=>{
    const diff=d.sub(w[key],b[key]);
    if(weights==='trace') return h.st32A(M.moveBuf,d.i32(i),diff);
    const [mg,eg]=weights[key];
    if(!mg&&!eg) return [];
    return d.seq(d.set('hits',diff),
      d.set('mg',d.add(d.get('mg'),d.mul(d.i32(mg),d.get('hits')))),
      d.set('eg',d.add(d.get('eg'),d.mul(d.i32(eg),d.get('hits')))));
  });
}
module.exports={names,score};
