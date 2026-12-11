'use strict';
// Preserve exact, fully completed tactical PV results for future probes,
// without replacing a deeper main-search entry or recording a lazy bound.
const fs=require('node:fs'),path=require('node:path');
const p=path.resolve(__dirname,'wasm_v64_search.cjs');
const src=fs.readFileSync(p,'utf8');
const start=src.indexOf("  b.addFunc('qsearch'"),end=src.indexOf('  // 14. runProbCut',start);
if(start<0||end<0)throw Error('Missing qsearch');
let q=src.slice(start,end);
const anchor=`    d.get('alpha')
  ));
`;
const store=`    // An in-window completed PV result may be useful at later
    // zero-window tactical nodes. Never overwrite an equal/deeper entry.
    d.if_(d.and(
      d.and(d.get('isPV'),d.eqz(d.get('usedLazy'))),
      d.and(d.gt(d.get('bestQScore'),d.get('origAlpha')),
        d.and(d.lt(d.abs32(d.get('bestQScore')),d.i32(MATE_BOUND)),
          d.or(d.eqz(d.get('ttHit')),
            d.lt(d.shr(d.shl(d.get('ttWord2'),d.i32(24)),d.i32(24)),d.get('qTTDepth')))))
    ),[
      d.call('storeTT',d.get('ttBucket'),d.get('qTTDepth'),d.get('bestQScore'),d.get('bestQMove'),d.get('ply'),d.i32(1),
        d.ifVal(d.eqz(d.get('inCheck')),T_I32,d.get('rawStandPat'),d.i32(32767)))
    ]),
`;
if(q.split(anchor).length!==2)throw Error('QExact anchor mismatch');
q=q.replace(anchor,store+anchor);
fs.writeFileSync(p,src.slice(0,start)+q+src.slice(end));
console.log('Completed quiescence PV cache writes enabled.');
