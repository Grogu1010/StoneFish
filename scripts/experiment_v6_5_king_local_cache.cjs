'use strict';
const fs=require('fs'),assert=require('assert');
const p='scripts/wasm_v64_eval.cjs';let s=fs.readFileSync(p,'utf8');
const a=s.indexOf("b.addFunc('kingExposure'"),z=s.indexOf('// 5a/5b.',a);
assert(a>=0&&z>a);
let t=s.slice(a,z);
const first=t.indexOf("    d.set('file',"),last=t.indexOf("    d.set('penalty',",first);
assert(first>=0&&last>first);
const init=t.slice(first,last);
t=t.slice(0,first)+t.slice(last);
const k=t.indexOf("    d.set('entry',");assert(k>=0);
const stop=t.indexOf("    d.if_(d.and(d.eq(d.ld32",k);assert(stop>k);
t=t.slice(0,k)+init+`    d.set('lane', d.i64_and(d.get('forward'),
      d.i64_shl(d.ifVal(d.or(d.eqz(d.get('file')),d.eq(d.get('file'),d.i32(7))),T_I64,
        d.i64(0x0303030303030303n),d.i64(0x0707070707070707n)),
        d.ext_u(d.ifVal(d.eq(d.get('file'),d.i32(7)),T_I32,d.i32(6),d.max32(d.i32(0),d.sub(d.get('file'),d.i32(1)))))))),
    d.set('shield',d.i64_and(d.get('shield'),d.get('lane'))),
    d.set('storm',d.i64_and(d.get('storm'),d.get('lane'))),
    d.set('pawns',d.i64_xor(d.get('shield'),d.i64_shl(d.get('storm'),d.i64(1n)))),
    d.set('entry',d.add(d.i32(0x64000),d.shl(d.and(d.i32(1023),
      d.xor(d.mul(d.get('identity'),d.i32(31)),d.shru(d.mul(d.xor(d.wrap(d.get('pawns')),d.wrap(d.i64_shru(d.get('pawns'),d.i64(32n)))),d.i32(0x9e3779b1)),d.i32(22)))),d.i32(5)))),
`+t.slice(stop);
fs.writeFileSync(p,s.slice(0,a)+t+s.slice(z));console.log('KingLocalCache: exact relevant-file and forward-rank key');
