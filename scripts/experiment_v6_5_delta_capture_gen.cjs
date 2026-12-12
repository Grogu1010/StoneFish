'use strict';
// Specialize quiescence capture generation when delta filtering removes
// entire victim types. Preserve original ordering and the distinction
// between no pseudo-captures and every pseudo-capture filtered out.
const fs=require('fs'),assert=require('assert');
const mg='scripts/wasm_v64_movegen.cjs',sr='scripts/wasm_v64_search.cjs';
let m=fs.readFileSync(mg,'utf8'),s=fs.readFileSync(sr,'utf8');
const a=m.indexOf("  b.addFunc('generateCaptures'"),z=m.indexOf("  b.addFunc('generatePseudoMoves'",a);
assert(a>=0&&z>a);let g=m.slice(a,z);
g=g.replace("b.addFunc('generateCaptures', [['ply', T_I32]]","b.addFunc('generateDeltaCaptures', [['ply', T_I32], ['threshold', T_I32]]")
.replace("['kSq', T_I32],","['kSq', T_I32], ['had', T_I32],")
.replace("['blk', T_I64]","['blk', T_I64], ['allowed', T_I64], ['pawnAllowed', T_I64]");
const anchor="    d.set('tgt', d.i64_or(d.get('oppOcc'), d.get('epMask'))),";
assert(g.includes(anchor));
const victim=(type,bb)=>"d.ifVal(d.ge(h.ld32A(M.MG_VAL,d.i32("+type+")),d.get('threshold')),T_I64,"+bb+",d.i64(0n))";
const bits=['Pawns','Knights','Bishops','Rooks','Queens'].map((name,i)=>victim(i+1,"d.ifVal(d.eq(d.get('us'),d.i32(1)),T_I64,d.gget('b"+name+"'),d.gget('w"+name+"'))"));
bits.push(victim(6,"d.bit64(d.ifVal(d.eq(d.get('us'),d.i32(1)),T_I32,d.gget('bk'),d.gget('wk')))"));
let mask=bits.reduce((x,y)=>"d.i64_or("+x+","+y+")");
g=g.replace(anchor,anchor+"\n    d.set('had',d.i32(0)),\n    d.set('allowed',"+mask+"),\n    d.set('pawnAllowed',d.i64_or(d.get('allowed'),d.i64_or("+victim(1,"d.get('epMask')")+",d.ifVal(d.eq(d.get('us'),d.i32(1)),T_I64,d.i64(0xFF00000000000000n),d.i64(255n))))),");
let n=0;
g=g.replace(/^(\s*)d\.set\('cMask', (.+)\),$/gm,(line,ws,expr)=>{
  n++;
  const quietPromo=n===1||n===4;
  const pawn=n<=6;
  let r=line+"\n"+ws+"d.set('had',d.or(d.get('had'),d.eqz(d.i64_eqz(d.get('cMask'))))),";
  if(!quietPromo)r+="\n"+ws+"d.set('cMask',d.i64_and(d.get('cMask'),d.get('"+(pawn?"pawnAllowed":"allowed")+"'))),";
  return r;
});
assert.equal(n,9);
g=g.replace("    d.sub(d.get('idx'), d.get('startIdx'))","    d.ifVal(d.and(d.get('had'),d.eq(d.get('idx'),d.get('startIdx'))),T_I32,d.i32(-1),d.sub(d.get('idx'),d.get('startIdx')))");
m=m.slice(0,z)+g+m.slice(z);
const qa=s.indexOf("  b.addFunc('qsearch'"),qz=s.indexOf("  // 14. runProbCut",qa);assert(qa>=0&&qz>qa);
let q=s.slice(qa,qz);
q=q.replace("['deltaBase', T_I32],","['deltaBase', T_I32], ['deltaGenerated', T_I32],");
const gen="    d.set('count', d.call('generatePseudoMoves', d.get('ply'), d.eqz(d.get('inCheck')))),";
const base="      d.set('deltaBase', d.add(d.get('standPat'),\n        d.ifVal(d.gt(d.gget('incPhase'), d.i32(4)), T_I32, d.ifVal(d.le(d.get('qDepth'), d.i32(4)), T_I32, d.i32(95), d.i32(115)), d.i32(150)))),";
assert.equal(q.split(gen).length,2);assert.equal(q.split(base).length,2);
q=q.replace(base,"");
q=q.replace(gen,`    d.set('deltaGenerated',d.i32(0)),
    d.if_(d.eqz(d.get('inCheck')),[
${base}
      d.set('deltaGenerated',d.gt(d.sub(d.get('alpha'),d.get('deltaBase')),h.ld32A(M.MG_VAL,d.i32(1))))
    ]),
    d.set('count',d.ifVal(d.get('deltaGenerated'),T_I32,
      d.call('generateDeltaCaptures',d.get('ply'),d.sub(d.get('alpha'),d.get('deltaBase'))),
      d.call('generatePseudoMoves',d.get('ply'),d.eqz(d.get('inCheck'))))),
    d.if_(d.lt(d.get('count'),d.i32(0)),[d.ret(d.get('alpha'))]),`);
const filter="d.if_(d.and(d.eqz(d.get('inCheck')), d.gt(d.get('count'), d.i32(0))), [";
assert.equal(q.split(filter).length,2);
q=q.replace(filter,"d.if_(d.and(d.eqz(d.get('deltaGenerated')),d.and(d.eqz(d.get('inCheck')), d.gt(d.get('count'), d.i32(0)))), [");
s=s.slice(0,qa)+q+s.slice(qz);
fs.writeFileSync(mg,m);fs.writeFileSync(sr,s);
console.log('DeltaCaptureGen: exact prefilter by eligible victim types');
