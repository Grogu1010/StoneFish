'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),run=require('node:child_process').execFileSync;
const base=fs.readFileSync('field/2.js','utf8');
const token=base.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
fs.writeFileSync('base.wasm',Buffer.from(token,'base64'));
run('wasm2wat',['base.wasm','-o','base.wat']);
const wat=fs.readFileSync('base.wat','utf8');
function edit(s,n,fn){
 const a=s.indexOf('  (func (;'+n+';)'),b=s.indexOf('  (func (;'+(n+1)+';)');
 assert(a>=0&&b>a);
 const p=s.slice(a,b).replace(/;;[^\n]*/g,'').replace(/\s+/g,' ');
 const q=fn(p);
 assert.notEqual(q,p);
 return s.slice(0,a)+q+'\n'+s.slice(b);
}
function clamp(s){
 for(const [n,x] of [[32,4],[34,20]])s=edit(s,n,p=>{
  const a=p.indexOf('global.get 41 global.get 41'),b=p.indexOf('end end local.set '+x+' ',a);
  assert.equal(b-a,1140);
  // Read correction history once then clamp the signed result in a local.
  const term=p.slice(a,p.indexOf(' i32.const 120',a));
  const t='local.get '+x+' ';
  return p.slice(0,a)+term+' local.set '+x+' i32.const 120 '+t+t+'i32.const 120 i32.gt_s select local.set '+x+' i32.const -120 '+t+t+'i32.const -120 i32.lt_s select '+p.slice(b+8);
 });
 return s;
}
function memo(s){
 // Last geometry page uses 16 KiB. Place 1024 24-byte entries after it.
 // Check both bitboards and the full phase and king key before reusing.
 return edit(s,17,p=>{
  const a=p.indexOf('local.get 1 global.get 4 i32.const 3 i32.shl i64.load offset=12582912');
  const b=p.indexOf('local.set 1 local.get 1 global.get 0 i32.mul',a);
  assert(a>0&&b>a);
  const terms=p.slice(a+11,b);
  assert.equal((terms.match(/i64.popcnt/g)||[]).length,16);
  const extra='(local $key i32) (local $ptr i32) (local $v i32) ';
  const body='global.get 4 global.get 5 i32.const 6 i32.shl i32.or local.get 19 i32.const 12 i32.shl i32.or i32.const 1048576 i32.or local.tee $key global.get 41 i32.wrap_i64 i32.xor i32.const 1640531527 i32.mul i32.const 22 i32.shr_u i32.const 24 i32.mul i32.const 12599296 i32.add local.set $ptr '+
   'local.get 1 local.get $ptr i32.load offset=16 local.get $key i32.eq local.get $ptr i64.load global.get 36 i64.eq i32.and local.get $ptr i64.load offset=8 global.get 37 i64.eq i32.and if (result i32) local.get $ptr i32.load offset=20 else '+
   'local.get $ptr global.get 36 i64.store local.get $ptr global.get 37 i64.store offset=8 local.get $ptr local.get $key i32.store offset=16 local.get $ptr i32.const 0 '+terms+'local.tee $v i32.store offset=20 local.get $v end i32.add ';
  return p.slice(0,a).replace('global.get 17 if',extra+'global.get 17 if')+body+p.slice(b);
 });
}
function binary(w,opt){
 fs.writeFileSync('trial.wat',w);
 run('wat2wasm',['trial.wat','-o','trial.wasm']);
 if(opt)run('wasm-opt',['trial.wasm','--all-features','-O3','-o','opt.wasm']);
 const buf=fs.readFileSync(opt?'opt.wasm':'trial.wasm');
 assert(WebAssembly.validate(buf));return base.replace(token,buf.toString('base64'));
}
const fast=clamp(wat),both=memo(fast);
const codes=[base,binary(fast),binary(both),binary(fast,true),binary(both,true)];
const {compare}=require('./bench.cjs');
const stats=compare(codes);
for(const r of stats)console.log('Probe variant',JSON.stringify(r));
const best=stats.filter(x=>x.median>=1&&x.ratio>=1).sort((a,b)=>b.ratio-a.ratio)[0];
fs.writeFileSync('core.js',codes[best.i]);
fs.writeFileSync('stats.json',JSON.stringify({stats,best}));
console.log('Verified',best.i);
