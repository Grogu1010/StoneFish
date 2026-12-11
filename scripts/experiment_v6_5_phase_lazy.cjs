'use strict';
// Use only counterfactual margins with zero observed static cutoff
// errors in the frozen audit. This is selective, not exact minimax.
// Preserve original opening and PV behavior, and original cutoff scores.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs');
let src=fs.readFileSync(p,'utf8');
const start=src.indexOf("  b.addFunc('qsearch'"),end=src.indexOf('  // 14.',start);
if(start<0||end<0)throw Error('Missing qsearch');
let s=src.slice(start,end);
const a="d.ret(d.sub(d.get('lazy'), d.get('lazyMargin')))\n            ]),";
if(s.split(a).length!==2)throw Error('PhaseLazy cutoff anchor');
s=s.replace(a,a+`
            // Extra fail-hard cutoff; require a matching pawn-cache entry.
            d.if_(andThen(d.and(d.eqz(d.get('isPV')),d.le(d.gget('incPhase'),d.i32(14))),
              d.ge(d.sub(d.get('lazy'),d.ifVal(d.le(d.gget('incPhase'),d.i32(6)),T_I32,d.i32(80),d.i32(200))),d.get('beta'))),[
              d.set('eIdx',h.pawnTTIdx()),
              d.if_(andThen(h.ld8uA(M.pawnTTValid,d.get('eIdx')),
                d.i64_eq(h.ld64A(M.pawnTTKey,d.get('eIdx')),d.gget('pawnHash'))),[
                d.ret(d.get('beta'))
              ])
            ]),
`);
fs.writeFileSync(p,src.slice(0,start)+s+src.slice(end));
