'use strict';
// Mopup's large king-confinement bonus is appropriate only when the
// stronger side already has mating material. Pawn races and fortresses
// must be evaluated by the ordinary pawn/endgame evaluator.
const fs=require('node:fs'),path=require('node:path');
const p=path.resolve(__dirname,'wasm_v64_eval.cjs');
let s=fs.readFileSync(p,'utf8');
const anchor="  b.addFunc('evaluateMiss',";
const helper=`  const hasBareKingMatingMaterial = side => {
    const bishops=d.gget(side+'Bishops');
    const knights=d.gget(side+'Knights');
    const any=bb=>d.i64_ne(bb,d.i64(0n));
    const bothColors=d.and(any(d.i64_and(bishops,d.i64(0x55aa55aa55aa55aan))),
      any(d.i64_and(bishops,d.i64(BigInt.asIntN(64,0xaa55aa55aa55aa55n)))));
    return d.or(any(d.i64_or(d.gget(side+'Rooks'),d.gget(side+'Queens'))),
      d.or(d.and(any(bishops),any(knights)),bothColors));
  };
`;
function patch(from,to){if(s.split(from).length!==2)throw Error('Mopup anchor mismatch '+from);s=s.replace(from,to);}
patch(anchor,helper+anchor);
patch("d.and(d.and(d.eqz(d.get('bPhase')), d.eqz(d.get('bpc'))), d.or(d.ge(d.get('wPhase'), d.i32(2)), d.gt(d.get('wpc'), d.i32(0)))),",
      "d.and(d.and(d.eqz(d.get('bPhase')), d.eqz(d.get('bpc'))), hasBareKingMatingMaterial('w')),");
patch("d.and(d.and(d.eqz(d.get('wPhase')), d.eqz(d.get('wpc'))), d.or(d.ge(d.get('bPhase'), d.i32(2)), d.gt(d.get('bpc'), d.i32(0))))",
      "d.and(d.and(d.eqz(d.get('wPhase')), d.eqz(d.get('wpc'))), hasBareKingMatingMaterial('b')))");
fs.writeFileSync(p,s);
console.log('Mopup gated on existing mating material.');
