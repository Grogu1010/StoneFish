'use strict';
// Ordinary delta pruning may discard a forcing capture whose material
// gain is too small to reach alpha. Keep probable checking captures
// near the top of quiescence; usual legality, SEE and recursion remain.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,"['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['qCheckDeltaKeeps',0],");
fs.writeFileSync(lp,l);
const a=s.indexOf("  b.addFunc('qsearch',"),z=s.indexOf("  // 14. runProbCut",a);assert.ok(a>=0&&z>a);
let q=s.slice(a,z);
q=once(q,"['i', T_I32], ['m', T_I32], ['promo', T_I32], ['sc', T_I32],","['i', T_I32], ['m', T_I32], ['promo', T_I32], ['sc', T_I32], ['deltaOK',T_I32], ['checkingKeep',T_I32],");
const anchor=`        d.if_(d.or(d.ne(d.get('promo'), d.i32(0)),
          d.ge(d.add(d.get('deltaBase'), h.ld32A(M.MG_VAL, d.and(d.shru(d.get('m'), d.i32(15)), d.i32(7)))), d.get('alpha'))), [`;
q=once(q,anchor,`        d.set('deltaOK',d.or(d.ne(d.get('promo'),d.i32(0)),
          d.ge(d.add(d.get('deltaBase'),h.ld32A(M.MG_VAL,d.and(d.shru(d.get('m'),d.i32(15)),d.i32(7)))),d.get('alpha')))),
        d.set('checkingKeep',andThen(d.eqz(d.get('deltaOK')),
          andThen(d.and(d.ge(d.get('qDepth'),d.i32(5)),d.lt(d.abs32(d.get('alpha')),d.i32(MATE_BOUND))),
            andThen(d.ge(d.add(d.get('deltaBase'),d.i32(500)),d.get('alpha')),
              d.call('quietGivesCheckBeforeMake',d.get('m')))))),
        d.if_(d.get('checkingKeep'),[
          d.gset('qCheckDeltaKeeps',d.add(d.gget('qCheckDeltaKeeps'),d.i32(1)))
        ]),
        d.if_(d.or(d.get('deltaOK'),d.get('checkingKeep')),[`);
s=s.slice(0,a)+q+s.slice(z);
s=once(s,"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n    d.gset('qCheckDeltaKeeps',d.i32(0)),");
s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('getQCheckDeltaKeeps',[],T_I32,[],()=>d.gget('qCheckDeltaKeeps'),true);

  // 21. Utility / stats / reset exports`);
fs.writeFileSync(sp,s);
