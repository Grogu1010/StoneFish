'use strict';
const d = require('../../scripts/wasm_dsl.cjs');
const {get, gget, i32, i64_and: and, i64_or: or, not64: not, popcnt64: count} = d;

const active = us => d.eq(gget('counterSide'), i32(us === 'w' ? 1 : -1));

// Called inside the queen attack evaluation. The mobility pass already
// collected both attack maps, king exits (hits), and potential checks (danger).
function pressure(us) {
  const them = us === 'w' ? 'b' : 'w';
  const apply = us === 'w' ? d.add : d.sub;
  const deficit = d.sub(gget('inc'+them.toUpperCase()+'RawMat'),gget('inc'+us.toUpperCase()+'RawMat'));
  const scale = d.min32(i32(320),d.max32(i32(0),d.sub(deficit,i32(60))));
  const targets = or(or(gget(them+'Knights'),gget(them+'Bishops')),or(gget(them+'Rooks'),gget(them+'Queens')));
  const loose = and(targets,not(get(them+'Control')));
  const attacked = and(loose,get(us+'Control'));
  const bonus = d.add(
    d.mul(i32(6),d.min32(i32(3),count(loose))),
    d.add(d.mul(i32(15),count(attacked)),d.min32(i32(42),d.shr(get('danger'),i32(1))))
  );
  return d.if_(d.and(active(us),d.gt(deficit,i32(60))),[
    d.set('mg', apply(get('mg'), d.div(d.mul(scale,bonus),i32(320)))),
    d.set('eg', apply(get('eg'), d.div(d.mul(scale,bonus),i32(640))))
  ]);
}

// Keep more options alive when behind. A queen with no other pieces
// left gets no retention bonus. Never touch solved endgame scores.
function resources(us) {
  const them = us === 'w' ? 'b' : 'w';
  const apply = us === 'w' ? d.add : d.sub;
  const deficit = d.sub(get(them+'Raw'),get(us+'Raw'));
  const support = d.min32(i32(4),d.max32(i32(0),d.sub(get(us+'Phase'),i32(4))));
  return d.if_(d.and(active(us),d.and(d.gt(deficit,i32(60)),d.ge(get(us+'QueenSq'),i32(0)))),[
    d.set('adj',d.div(d.mul(d.min32(i32(320),d.sub(deficit,i32(60))),support),i32(40))),
    d.set('mg',apply(get('mg'),get('adj'))),
    d.set('eg',apply(get('eg'),get('adj')))
  ]);
}
module.exports = { pressure, resources };
