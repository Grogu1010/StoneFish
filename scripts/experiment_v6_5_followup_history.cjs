'use strict';
// Additional same-side continuation history for quiet move ordering.
// Existing reply history remains intact. A bounded own-last-move bonus
// distinguishes follow-through from unrelated replies. No table overlap,
// extra search horizon, altered time allowance or bypass of legality.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,'  kingExposure: 0x64000,','  followupPath: 0x63500, // i32[64], previous move at each search ply\n  followupHist: 0x4B0000, // i16[2*384*64], reserved below magic tables\n  kingExposure: 0x64000,');
fs.writeFileSync(lp,l);
s=once(s,'function andThen(condition, predicate) {',`function followupBaseExpr(plyExpr) {
  const prev=h.ld32A(M.followupPath,d.sub(plyExpr,d.i32(1)));
  const piece=d.and(d.shru(prev,d.i32(12)),d.i32(7));
  return d.ifVal(d.ge(plyExpr,d.i32(2)),T_I32,
    d.ifVal(d.and(d.ne(prev,d.i32(0)),d.and(d.ge(piece,d.i32(1)),d.le(piece,d.i32(6)))),T_I32,
      d.add(d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I32,d.i32(0),d.i32(384*64)),
        d.shl(d.or(d.shl(d.sub(piece,d.i32(1)),d.i32(6)),d.and(d.shru(prev,d.i32(6)),d.i32(63))),d.i32(6))),
      d.i32(-1)),d.i32(-1));
}
function followupValue(base,to) {
  return d.ifVal(d.ge(base,d.i32(0)),T_I32,
    d.div(h.ld16sA(M.followupHist,d.add(base,to)),d.i32(2)),d.i32(0));
}
function andThen(condition, predicate) {`);
let a=s.indexOf("  b.addFunc('scoreQuietMoves',"),z=s.indexOf("  // 8.",a);
assert.ok(a>=0&&z>a);let q=s.slice(a,z);
q=once(q,"['posEnd', T_I32], ['anyNeg', T_I32]","['posEnd', T_I32], ['anyNeg', T_I32], ['ownBase',T_I32]");
q=once(q,"    d.set('posEnd', d.i32(0)),","    d.set('ownBase',followupBaseExpr(d.get('ply'))),\n    d.set('posEnd', d.i32(0)),");
q=once(q,"      d.if_(d.gt(d.get('hv'), d.i32(0)), [","      d.set('hv',d.add(d.get('hv'),followupValue(d.get('ownBase'),d.get('to')))),\n      d.if_(d.gt(d.get('hv'), d.i32(0)), [");
s=s.slice(0,a)+q+s.slice(z);
a=s.indexOf("  b.addFunc('updateQuietCutoffStats',");z=s.indexOf("  // 10b.",a);q=s.slice(a,z);
q=once(q,"['oldV', T_I32], ['qi', T_I32], ['qm', T_I32], ['qTo', T_I32]","['oldV', T_I32], ['qi', T_I32], ['qm', T_I32], ['qTo', T_I32], ['ownBase',T_I32]");
q=once(q,"    d.set('k1', h.ld32A(M.killer1, d.get('ply'))),","    d.set('ownBase',followupBaseExpr(d.get('ply'))),\n    d.set('k1', h.ld32A(M.killer1, d.get('ply'))),");
q=once(q,"    d.for_('qi', d.i32(0),",`    d.if_(d.ge(d.get('ownBase'),d.i32(0)),[
      d.set('oldV',h.ld16sA(M.followupHist,d.add(d.get('ownBase'),d.get('toSq')))),
      h.st16A(M.followupHist,d.add(d.get('ownBase'),d.get('toSq')),
        d.sub(d.add(d.get('oldV'),d.get('bonus')),d.shr(d.mul(d.get('oldV'),d.get('bonus')),d.i32(14))))
    ]),
    d.for_('qi', d.i32(0),`);
q=once(q,"      d.set('qTo', d.and(d.shru(d.get('qm'), d.i32(6)), d.i32(63))),",`      d.set('qTo', d.and(d.shru(d.get('qm'), d.i32(6)), d.i32(63))),
      d.if_(d.ge(d.get('ownBase'),d.i32(0)),[
        d.set('oldV',h.ld16sA(M.followupHist,d.add(d.get('ownBase'),d.get('qTo')))),
        h.st16A(M.followupHist,d.add(d.get('ownBase'),d.get('qTo')),
          d.sub(d.sub(d.get('oldV'),d.get('bonus')),d.shr(d.mul(d.get('oldV'),d.get('bonus')),d.i32(14))))
      ]),`);
s=s.slice(0,a)+q+s.slice(z);
a=s.indexOf("  b.addFunc('alphaBeta',");z=s.indexOf("  // 16.",a);q=s.slice(a,z);
q=once(q,"['triedTT', T_I32], ['sIdxCur', T_I32], ['contBase', T_I32],","['triedTT', T_I32], ['sIdxCur', T_I32], ['contBase', T_I32], ['ownBase',T_I32],");
q=once(q,"    d.set('origAlpha', d.get('alpha')),","    d.set('origAlpha', d.get('alpha')),\n    h.st32A(M.followupPath,d.get('ply'),d.get('prevMove')),\n    d.set('ownBase',followupBaseExpr(d.get('ply'))),");
// Use the same combined history in sorted and unsorted branches; the
// scored branch already includes the extra value from scoreQuietMoves.
q=once(q,"d.ifVal(d.ge(d.get('contBase'), d.i32(0)), T_I32, h.ld16sA(M.contHist, contIdxExpr(d.get('m'), d.get('toSq'))), d.i32(0))","d.add(d.ifVal(d.ge(d.get('contBase'), d.i32(0)), T_I32, h.ld16sA(M.contHist, contIdxExpr(d.get('m'), d.get('toSq'))), d.i32(0)),followupValue(d.get('ownBase'),d.get('toSq')))");
s=s.slice(0,a)+q+s.slice(z);
s=once(s,"    d.memoryClear(M.counterMoves, 4096 * 4)","    d.memoryClear(M.followupHist, 2 * 384 * 64 * 2),\n    d.memoryClear(M.followupPath,64 * 4),\n    d.memoryClear(M.counterMoves, 4096 * 4)");
const decay="    h.st64A(M.repPathHash, d.i32(0), d.gget('hash')),";
s=once(s,decay,`    d.for_('i',d.i32(0),d.lt(d.get('i'),d.i32(2*384*64/4)),d.add(d.get('i'),d.i32(1)),
      d.set('historyWord',h.ld64A(M.followupHist,d.get('i'))),
      d.set('historySigns',d.i64_and(d.get('historyWord'),d.i64(BigInt.asIntN(64,0x8000800080008000n)))),
      h.st64A(M.followupHist,d.get('i'),d.i64_or(
        d.i64_and(d.i64_shru(d.get('historyWord'),d.i64(2n)),d.i64(0x3fff3fff3fff3fffn)),
        d.i64_or(d.get('historySigns'),d.i64_shru(d.get('historySigns'),d.i64(1n)))))
    ),
    d.memoryClear(M.followupPath,64*4),
`+decay);
fs.writeFileSync(sp,s);
