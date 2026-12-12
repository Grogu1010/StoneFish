'use strict';
// Keep existing main-search quiet check heuristic untouched. For ordinary
// captures the destination stays occupied, so the exact quiet discovered
// check geometry also applies after removing the origin. EP is special.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path'),cp=require('node:child_process');
const sp=path.join(__dirname,'wasm_v64_search.cjs');
let old=fs.readFileSync(sp,'utf8');
cp.execFileSync(process.execPath,[path.join(__dirname,'experiment_v6_5_quiet_check_exact.cjs'),'production'],{stdio:'inherit'});
const exact=fs.readFileSync(sp,'utf8');
const start=exact.indexOf("  b.addFunc('quietGivesCheckBeforeMake'"),end=exact.indexOf('\n  ));',start)+7;
assert.ok(start>=0&&end>start);
let helper=(exact.slice(start,end)+'\n\n').replace("b.addFunc('quietGivesCheckBeforeMake'","b.addFunc('ordinaryCaptureGivesCheck'");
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

if(process.argv.includes('--audit')){
 const bp=path.join(__dirname,'build_v6_4.cjs');let b=fs.readFileSync(bp,'utf8');
 function patch(a,z){assert.equal(b.split(a).length,2,a);b=b.replace(a,()=>z);}
 patch('  let checkedMoves = 0;','  let ordinaryCaptureChecks=0;\n  let checkedMoves = 0;');
 patch("      if (!w.makeMove(m, 0, checked))",`      const ordinaryCapture=!!((m>>>15)&7)&&!((m>>>18)&7)&&!((m>>>21)&2)&&!game._isAttacked(game.kingSq[-game.side],game.side);
      const captureHint=ordinaryCapture?w.debugOrdinaryCaptureCheck(m):null;
      if (!w.makeMove(m, 0, checked))`);
 patch('      const expected = Number(game.in_check());',`      const expected = Number(game.in_check());
      if(ordinaryCapture){ordinaryCaptureChecks++;if(captureHint!==expected)throw Error('Ordinary capture-check mismatch '+game.fen());}`);
 patch("  console.log('Check detector parity: '",`  if(ordinaryCaptureChecks<100)throw Error('Insufficient ordinary capture checks');
  console.log(JSON.stringify({type:'ordinary-capture-check-contract',checks:ordinaryCaptureChecks}));
  console.log('Check detector parity: '`);
 fs.writeFileSync(bp,b);
}
