'use strict';
// Protect substantially deeper exact results within the SAME search.
// Keep the old score, age and move; do not turn stale results into fresh
// ones. New mate scores and different best moves always retain normal
// replacement behavior. This is a search heuristic, not exact parity.
const fs=require('node:fs'),path=require('node:path');
const p=path.resolve(__dirname,'wasm_v64_search.cjs');
const s=fs.readFileSync(p,'utf8');
const anchor="      d.if_(d.and(d.eq(d.get('oldAge'), d.gget('searchAge')),";
const guard=`      d.if_(d.and(
        d.and(d.eq(d.get('oldAge'),d.gget('searchAge')),d.eq(d.get('oldFlag'),d.i32(1))),
        d.and(
          d.and(d.eq(d.get('flag'),d.i32(1)),d.ge(d.get('oldDepth'),d.add(d.get('depth'),d.i32(4)))),
          d.and(
            d.and(d.ne(d.get('move'),d.i32(0)),d.eq(d.get('move'),d.ld32(d.get('ptr'),4))),
            d.and(d.lt(d.abs32(d.get('score')),d.i32(MATE_BOUND)),d.lt(d.abs32(d.ld16s(d.get('ptr'),8)),d.i32(MATE_BOUND)))
          )
        )
      ),[d.ret()]),
`;
if(s.split(anchor).length!==2)throw Error('TT replacement anchor mismatch');
fs.writeFileSync(p,s.replace(anchor,guard+anchor));
console.log('Same-search deep exact retention enabled.');
