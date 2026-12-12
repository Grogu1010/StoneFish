'use strict';
const fs=require('fs'),assert=require('assert');
const p='scripts/wasm_v64_movegen.cjs';let s=fs.readFileSync(p,'utf8');
const start=s.indexOf("b.addFunc('seeCapture'");assert(start>=0);
let t=s.slice(start);
const a="d.set('alive', d.not64(d.bit64(d.get('from'))))";
const b="d.set('occ', d.i64_and(d.i64_or(d.gget('wOcc'), d.gget('bOcc')), d.get('alive')))";
assert.equal(t.split(a).length,2);assert.equal(t.split(b).length,2);
// Every attacker mask is intersected with original occupied-piece bits.
// Restrict alive at initialization, making it the precise occupancy too.
t=t.replace(a,"d.set('alive', d.i64_and(d.i64_or(d.gget('wOcc'),d.gget('bOcc')),d.not64(d.bit64(d.get('from')))))")
 .replace(b,"d.set('occ', d.get('alive'))");
fs.writeFileSync(p,s.slice(0,start)+t);
console.log('SEEOccupancy: reuse live occupied-piece mask for exchange geometry');
