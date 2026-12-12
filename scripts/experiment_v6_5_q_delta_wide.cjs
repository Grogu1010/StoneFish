'use strict';
// Margin 160 ablation: recover ordinary captures close to the existing delta threshold at
// early quiescence nodes. No checks, SEE or depth rules are changed.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const file=path.join(__dirname,'wasm_v64_search.cjs');
let source=fs.readFileSync(file,'utf8');
const a=source.indexOf("  b.addFunc('qsearch',"),z=source.indexOf("  // 14. runProbCut",a);
assert.ok(a>=0&&z>a);
let q=source.slice(a,z);
const old="d.ge(d.add(d.get('deltaBase'), h.ld32A(M.MG_VAL, d.and(d.shru(d.get('m'), d.i32(15)), d.i32(7)))), d.get('alpha'))";
assert.equal(q.split(old).length,2);
q=q.replace(old,()=>`d.ge(d.add(d.add(d.get('deltaBase'), h.ld32A(M.MG_VAL, d.and(d.shru(d.get('m'), d.i32(15)), d.i32(7)))),
            d.ifVal(d.ge(d.get('qDepth'),d.i32(5)),T_I32,d.i32(160),d.i32(0))),d.get('alpha'))`);
fs.writeFileSync(file,source.slice(0,a)+q+source.slice(z));
