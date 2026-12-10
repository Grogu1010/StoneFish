'use strict';
// Native exact repetition path scan: process two same-side entries per
// iteration. No heuristic, no skipped hash comparisons, no draw policy change.
const fs=require('node:fs'),path=require('node:path');
const p=path.resolve(__dirname,'wasm_v64_search.cjs');
const original=fs.readFileSync(p,'utf8');
const from=`    d.set('i', d.sub(d.get('ply'), d.i32(2))),
    d.while_(d.ge(d.get('i'), d.get('minIdx')),
      d.if_(d.i64_eq(h.ld64A(M.repPathHash, d.get('i')), d.get('curHash')), [
        d.set('count', d.add(d.get('count'), d.i32(1))),
        d.if_(d.ge(d.get('count'), d.i32(2)), [d.ret(d.i32(1))])
      ]),
      d.set('i', d.sub(d.get('i'), d.i32(2)))
    ),`;
const to=`    d.set('i', d.sub(d.get('ply'), d.i32(2))),
    d.while_(d.ge(d.sub(d.get('i'),d.i32(2)),d.get('minIdx')),
      d.set('count',d.add(d.get('count'),d.add(
        d.i64_eq(h.ld64A(M.repPathHash,d.get('i')),d.get('curHash')),
        d.i64_eq(h.ld64A(M.repPathHash,d.sub(d.get('i'),d.i32(2))),d.get('curHash'))))),
      d.if_(d.ge(d.get('count'),d.i32(2)),[d.ret(d.i32(1))]),
      d.set('i',d.sub(d.get('i'),d.i32(4)))
    ),
    d.if_(d.ge(d.get('i'),d.get('minIdx')),[
      d.set('count',d.add(d.get('count'),d.i64_eq(h.ld64A(M.repPathHash,d.get('i')),d.get('curHash')))),
      d.if_(d.ge(d.get('count'),d.i32(2)),[d.ret(d.i32(1))])
    ]),`;
if(original.split(from).length!==2)throw Error('Exact repetition loop anchor mismatch');
fs.writeFileSync(p,original.replace(from,to));
console.log('Paired exact path scan applied.');
