'use strict';

const d = require('./wasm_dsl.cjs');
const { M, h } = require('./wasm_v67_layout.cjs');
const colours = ['w', 'b'];
const locals = colours.flatMap(c =>
  ['Knight','Bishop','Rook','Queen','Double'].map(name => [c + name, d.T_I64])
).concat(['safe','ring','lines','diags','weak'].map(name => [name,d.T_I64]));

// Reuse the attack maps built for mobility, before masking friendly blockers.
function track(c, piece) {
  return [
    d.set(c + 'Double', d.i64_or(d.get(c + 'Double'), d.i64_and(d.get('att'), d.get(c + 'Control')))),
    d.set(c + piece, d.i64_or(d.get(c + piece), d.get('att')))
  ];
}

function score(initiative = null) {
  return colours.map(us => {
    const them = us === 'w' ? 'b' : 'w';
    const apply = us === 'w' ? d.add : d.sub;
    const king = d.get(them + 'kL');
    const own = d.gget(us + 'Occ');
    const opp = d.gget(them + 'Occ');
    const attacks = d.get(us + 'Control');
    const defence = d.get(them + 'Control');
    const twice = d.get(us + 'Double');
    const count = d.popcnt64;
    const and = d.i64_and;
    const or = d.i64_or;
    const not = d.not64;
    const has = bb => d.eqz(d.i64_eqz(bb));
    const weighted = (n, x) => d.mul(d.i32(n), x);
    const check = (piece, rays) => has(and(and(d.get(us + piece), rays), d.get('safe')));
    // Evaluate potential checks, not legal moves. Contact checks must be
    // supported and must not land on a square covered by a second defender.
    return d.seq(
      d.set('weak', and(twice, and(not(d.get(them + 'Double')), not(d.get(them + 'PawnAtk'))))),
      d.set('hits', count(and(and(opp, defence), d.get('weak')))),
      d.set('mg', apply(d.get('mg'), weighted(12, d.get('hits')))),
      d.set('eg', apply(d.get('eg'), weighted(15, d.get('hits')))),
      d.if_(d.and(d.ge(d.get(us + 'QueenSq'),d.i32(0)),d.ge(d.get(us + 'AtkCnt'),d.i32(1))), [
        d.set('ring', h.ld64A(M.KING_ATK, king)),
        d.set('safe', and(not(own), or(not(defence), and(d.get('ring'), d.get('weak'))))),
        d.set('lines', d.call('rookAttacks', king, d.get('allOcc'))),
        d.set('diags', d.call('bishopAttacks', king, d.get('allOcc'))),
        d.set('danger', d.add(
          d.add(weighted(23,check('Knight', h.ld64A(M.KNIGHT_ATK,king))), weighted(14,check('Bishop',d.get('diags')))),
          d.add(weighted(20,check('Rook',d.get('lines'))), weighted(19,check('Queen',or(d.get('lines'),d.get('diags')))))
        )),
        d.set('hits', count(and(d.get('ring'), not(or(attacks,opp))))),
        d.if_(d.gt(d.get('danger'),d.i32(0)), [
          d.set('danger',d.add(d.get('danger'),weighted(9,d.max32(d.i32(0),d.sub(d.i32(3),d.get('hits'))))))
        ]),
        ...(initiative ? [initiative.pressure(us)] : []),
        d.set('mg',apply(d.get('mg'),d.get('danger'))),
        d.set('eg',apply(d.get('eg'),d.shr(d.get('danger'),d.i32(2))))
      ])
    );
  });
}
module.exports = { locals, track, score };
