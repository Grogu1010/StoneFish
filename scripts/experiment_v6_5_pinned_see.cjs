'use strict';
// Correct a negative static-exchange result when the first recapturing
// side has an absolutely pinned blocker that cannot recapture on target.
// Keep that blocker in occupancy: only its first recapture eligibility
// changes. Subsequent exchanges use the original estimator.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_movegen.cjs');
let src=fs.readFileSync(p,'utf8');
const start=src.indexOf("  b.addFunc('seeCapture'"),end=src.indexOf('\n}\n\nmodule.exports',start);
if(start<0||end<0)throw Error('Missing SEE');
let s=src.slice(start,end);
function patch(a,b){if(s.split(a).length!==2)throw Error('PinnedSEE anchor '+a);s=s.replace(a,b);}
patch("b.addFunc('seeCapture', [['m', T_I32]],","b.addFunc('seeCaptureImpl', [['m', T_I32], ['firstForbidden',T_I64]],");
patch("['alive', T_I64], ['occ', T_I64]","['alive', T_I64], ['legalAlive',T_I64], ['occ', T_I64]");
patch("        d.set('white', d.eq(d.get('curSide'), d.i32(1))),","        d.set('white', d.eq(d.get('curSide'), d.i32(1))),\n        d.set('legalAlive',d.ifVal(d.eqz(d.get('depth')),T_I64,d.i64_and(d.get('alive'),d.not64(d.get('firstForbidden'))),d.get('alive'))),");
const a=s.indexOf("        d.set('nMask',"),b=s.indexOf("        d.brIfL('seeDone', d.lt(d.get('bestSq')",a);
if(a<0||b<0)throw Error('SEE attacker selection');
let selection=s.slice(a,b).replaceAll("d.get('alive')","d.get('legalAlive')");
selection=selection.replace("d.set('occ', d.i64_and(d.i64_or(d.gget('wOcc'), d.gget('bOcc')), d.get('legalAlive')))","d.set('occ', d.i64_and(d.i64_or(d.gget('wOcc'), d.gget('bOcc')), d.get('alive')))");
if(!selection.includes("d.set('occ', d.i64_and(d.i64_or(d.gget('wOcc'), d.gget('bOcc')), d.get('alive')))"))throw Error('Pinned pieces must remain blockers');
s=s.slice(0,a)+selection+s.slice(b);
s+=`

  b.addFunc('seeCapture',[['m',T_I32]],T_I32,[
    ['initial',T_I32],['from',T_I32],['to',T_I32],['king',T_I32],['pinner',T_I32],
    ['diag',T_I64],['orth',T_I64],['pinners',T_I64],['occ',T_I64],['defenders',T_I64],['blockers',T_I64],['forbidden',T_I64]
  ],()=>d.seq(
    d.set('initial',d.call('seeCaptureImpl',d.get('m'),d.i64(0n))),
    d.if_(d.ge(d.get('initial'),d.i32(0)),[d.ret(d.get('initial'))]),
    d.set('from',d.and(d.get('m'),d.i32(63))),
    d.set('to',d.and(d.shru(d.get('m'),d.i32(6)),d.i32(63))),
    d.set('king',d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I32,d.gget('bk'),d.gget('wk'))),
    d.set('diag',d.i64_and(h.ld64A(M.DIAG_MASK,d.get('king')),d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I64,
      d.i64_or(d.gget('wBishops'),d.gget('wQueens')),d.i64_or(d.gget('bBishops'),d.gget('bQueens'))))),
    d.set('orth',d.i64_and(h.ld64A(M.ORTH_MASK,d.get('king')),d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I64,
      d.i64_or(d.gget('wRooks'),d.gget('wQueens')),d.i64_or(d.gget('bRooks'),d.gget('bQueens'))))),
    d.set('pinners',d.i64_and(d.i64_or(d.get('diag'),d.get('orth')),d.not64(d.i64_or(d.bit64(d.get('from')),d.bit64(d.get('to')))))),
    d.if_(d.i64_eqz(d.get('pinners')),[d.ret(d.get('initial'))]),
    d.set('occ',d.i64_or(d.i64_and(d.i64_or(d.gget('wOcc'),d.gget('bOcc')),d.not64(d.bit64(d.get('from')))),d.bit64(d.get('to')))),
    d.set('defenders',d.i64_and(d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I64,d.gget('bOcc'),d.gget('wOcc')),d.not64(d.i64_or(d.bit64(d.get('to')),d.bit64(d.get('king')))))),
    d.set('forbidden',d.i64(0n)),
    d.while_(d.eqz(d.i64_eqz(d.get('pinners'))),
      h.popLsb('pinners','pinner'),
      d.set('blockers',d.i64_and(d.get('occ'),h.ld64A(M.BETWEEN_BB,d.or(d.shl(d.get('king'),d.i32(6)),d.get('pinner'))))),
      d.if_(d.and(d.eqz(d.i64_eqz(d.i64_and(d.get('blockers'),d.get('defenders')))),
        d.i64_eqz(d.i64_and(d.get('blockers'),d.i64_sub(d.get('blockers'),d.i64(1n))))),[
        d.set('forbidden',d.i64_or(d.get('forbidden'),d.get('blockers')))
      ])
    ),
    d.ifVal(d.i64_eqz(d.get('forbidden')),T_I32,d.get('initial'),d.call('seeCaptureImpl',d.get('m'),d.get('forbidden')))
  ));`;
fs.writeFileSync(p,src.slice(0,start)+s+src.slice(end));
