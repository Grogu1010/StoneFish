'use strict';
// Keep existing main-search quiet check heuristic untouched. For ordinary
// captures the destination stays occupied, so the exact quiet discovered
// check geometry also applies after removing the origin. EP is special.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path'),cp=require('node:child_process');
const sp=path.join(__dirname,'wasm_v64_search.cjs');
let old=fs.readFileSync(sp,'utf8');
cp.execFileSync(process.execPath,[path.join(__dirname,'experiment_v6_5_quiet_check_exact.cjs'),'production'],{stdio:'inherit'});
const exact=fs.readFileSync(sp,'utf8');
const start=exact.indexOf("  b.addFunc('quietGivesCheckBeforeMake'"),end=exact.indexOf('  // 13. qsearch',start);
assert.ok(start>=0&&end>start);
let helper=exact.slice(start,end).replace("b.addFunc('quietGivesCheckBeforeMake'","b.addFunc('ordinaryCaptureGivesCheck'");
const marker='  // 13. qsearch';assert.equal(old.split(marker).length,2);
old=old.replace(marker,()=>helper+marker);
const a=old.indexOf("  b.addFunc('qsearch',"),z=old.indexOf("  // 14. runProbCut",a);
let q=old.slice(a,z);
const anchor="d.call('quietGivesCheckBeforeMake',d.get('m'))";
assert.equal(q.split(anchor).length,2,"Apply QCheckDelta first");
q=q.replace(anchor,()=>`d.ifVal(d.eqz(d.and(d.shru(d.get('m'),d.i32(21)),d.i32(2))),T_I32,
                d.call('ordinaryCaptureGivesCheck',d.get('m')),d.call('quietGivesCheckBeforeMake',d.get('m')))`);
old=old.slice(0,a)+q+old.slice(z);
const exp="  // 21. Utility / stats / reset exports";
assert.equal(old.split(exp).length,2);
old=old.replace(exp,()=>`  b.addFunc('debugOrdinaryCaptureCheck',[['m',T_I32]],T_I32,[],()=>d.call('ordinaryCaptureGivesCheck',d.get('m')),true);
`+exp);
fs.writeFileSync(sp,old);
