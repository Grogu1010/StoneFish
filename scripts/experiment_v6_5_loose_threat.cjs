'use strict';
// Reuse existing mobility attack masks to identify loose pieces under attack.
// Pseudo-attacks are a static feature, not proof of a winning capture.
// Do not change legality, material accounting, or default search allowance.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_eval.cjs');
let src=fs.readFileSync(p,'utf8');
const start=src.indexOf("  b.addFunc('evaluateMobility',"),end=src.indexOf('  // 6. evaluateOpeningAndShield',start);
if(start<0||end<0)throw Error('MobilityThreat boundaries');
let s=src.slice(start,end);
function patch(a,b){if(s.split(a).length!==2)throw Error('MobilityThreat anchor '+a);s=s.replace(a,b);}
patch("['wKZone', T_I64]", "['wKZone', T_I64], ['wAllAtt',T_I64], ['bAllAtt',T_I64], ['wLoose',T_I64], ['bLoose',T_I64]");
patch("    // White pieces\n",`    d.set('wAllAtt',d.i64_or(d.get('wPawnAtk'),h.ld64A(M.KING_ATK,d.get('wkL')))),
    d.set('bAllAtt',d.i64_or(d.get('bPawnAtk'),h.ld64A(M.KING_ATK,d.get('bkL')))),
    // White pieces
`);
for(const side of ['w','b']){
 const cap=side.toUpperCase();
 for(const expr of ["h.ld64A(M.KNIGHT_ATK, d.get('sq'))",...['bishop','rook','queen'].map(t=>"d.call('"+t+"Attacks', d.get('sq'), d.get('allOcc'))")]){
  const a="        d.set('att', d.i64_and("+expr+", d.get('not"+cap+"Occ'))),";
  patch(a,"        d.set('att', "+expr+"),\n        d.set('"+side+"AllAtt',d.i64_or(d.get('"+side+"AllAtt'),d.get('att'))),\n        d.set('att',d.i64_and(d.get('att'),d.get('not"+cap+"Occ'))),");
 }
}
patch("    // Direct pawn threats against enemy non-pawn pieces",`    // Skip synthetic oversized-piece fallback, whose attacks are not
    // included above. Pawn threats already have their own term below.
    d.if_(d.and(d.leu(d.popcnt64(d.gget('wNonPawn')),d.i32(16)),d.leu(d.popcnt64(d.gget('bNonPawn')),d.i32(16))),[
      d.set('wLoose',d.i64_and(d.gget('wNonPawn'),d.i64_and(d.get('bAllAtt'),d.not64(d.i64_or(d.get('wAllAtt'),d.get('bPawnAtk')))))),
      d.set('bLoose',d.i64_and(d.gget('bNonPawn'),d.i64_and(d.get('wAllAtt'),d.not64(d.i64_or(d.get('bAllAtt'),d.get('wPawnAtk')))))),
      d.set('tDiff',d.sub(d.popcnt64(d.get('bLoose')),d.popcnt64(d.get('wLoose')))),
      d.set('mg',d.add(d.get('mg'),d.mul(d.get('tDiff'),d.i32(20)))),
      d.set('eg',d.add(d.get('eg'),d.mul(d.get('tDiff'),d.i32(15))))
    ]),
    // Direct pawn threats against enemy non-pawn pieces`);
fs.writeFileSync(p,src.slice(0,start)+s+src.slice(end));
