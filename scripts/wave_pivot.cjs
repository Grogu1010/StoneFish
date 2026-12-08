'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {buildArmx15WasmBytes}=require('./build_v6_1_armx15_wasm.cjs');
const name=process.argv[2];
const target=process.argv[3] || 'v6_4';
assert.ok(['v6_3','v6_4'].includes(target));
const file=__dirname+'/wasm_v61_search.cjs';
let src=fs.readFileSync(file,'utf8');
const replace=(a,b)=>{assert.ok(src.includes(a),'Missing expected source: '+a);src=src.replace(a,b)};
const unroll=()=>{
  const a=src.indexOf('function pickHighestScoreScalar() {'),b=src.indexOf('function pickHighestScoreVector()',a);
  assert.ok(a>=0&&b>a);
  src=src.slice(0,a)+`function pickHighestScoreScalar() {
  const pick=offset=>[
    d.set('sc', d.ld32(d.get('p'), 0x10000+offset)),
    d.if_(d.gt(d.get('sc'),d.get('bestSc')),[
      d.set('bestSc',d.get('sc')),
      d.set('bestPtr',d.add(d.get('p'),d.i32(offset)))
    ])
  ];
  return d.seq(
    d.set('p',d.add(d.get('startPtr'),d.i32(4))),
    d.while_(d.leu(d.add(d.get('p'),d.i32(16)),d.get('endPtr')),
      ...pick(0),...pick(4),...pick(8),...pick(12),
      d.set('p',d.add(d.get('p'),d.i32(16)))
    ),
    d.while_(d.ltu(d.get('p'),d.get('endPtr')),
      ...pick(0),d.set('p',d.add(d.get('p'),d.i32(4)))
    )
  );
}
`+src.slice(b);
};
const packed=()=>replace(
"      d.st16(d.get('ptr'), d.get('staticEvalVal'), 8),\n      d.st8(d.get('ptr'), d.get('depth'), 10),\n      d.st8(d.get('ptr'), d.get('flag'), 11),",
"      d.st32(d.get('ptr'), d.or(d.and(d.get('staticEvalVal'),d.i32(65535)),d.or(d.shl(d.and(d.get('depth'),d.i32(255)),d.i32(16)),d.shl(d.and(d.get('flag'),d.i32(255)),d.i32(24)))), 8),");
const threshold=()=>replace("d.ge(d.sub(d.get('count'), d.get('start')), d.i32(16)), [pickHighestScoreVector()]","d.ge(d.sub(d.get('count'), d.get('start')), d.i32(28)), [pickHighestScoreVector()]");
if(name==='unrolled'||name==='combined') unroll();
if(name==='packed'||name==='unrolled'||name==='combined') packed();
if(name==='picker'||name==='combined') threshold();
if(name==='pivot'){
  // A completed fail-high is a valid lower bound, not an exact result.
  // Promote the cutoff move for the retry, but do not sort incomplete bounds.
  replace("d.and(d.gt(d.get('bestSc'), d.get('alpha')), d.lt(d.get('bestSc'), d.get('beta')))), [\n      d.if_(d.and(d.get('rankRoot'), d.ge(d.get('i'), d.get('rLen'))), [","d.gt(d.get('bestSc'), d.get('alpha'))), [\n      d.if_(d.and(d.lt(d.get('bestSc'),d.get('beta')),d.and(d.get('rankRoot'), d.ge(d.get('i'), d.get('rLen')))), [");
}
assert.ok(['compiler','unrolled','packed','picker','combined','pivot'].includes(name));
fs.writeFileSync(file,src);
// Load builder after changing the generated search source.
for(const key of Object.keys(require.cache)) if(key.endsWith('/wasm_v61_search.cjs')||key.endsWith('/build_v6_1_armx15_wasm.cjs')) delete require.cache[key];
let bytes=require('./build_v6_1_armx15_wasm.cjs').buildArmx15WasmBytes(true);
if(name==='compiler'||name==='combined'){
  fs.writeFileSync('/tmp/conservative-in.wasm',bytes);
  execFileSync('wasm-opt',['--enable-simd','--enable-bulk-memory','-O3','/tmp/conservative-in.wasm','-o','/tmp/conservative-out.wasm']);
  bytes=fs.readFileSync('/tmp/conservative-out.wasm');
}
assert.ok(WebAssembly.validate(bytes));
const model=__dirname+'/../models/'+target+'.js';
const original=fs.readFileSync(model,'utf8'), marker=/\/\* __WASM_B64_START__ \*\/ '[^']*'/;
assert.ok(marker.test(original));
fs.writeFileSync(model,original.replace(marker,"/* __WASM_B64_START__ */ '"+Buffer.from(bytes).toString('base64')+"'"));
console.log(name,'optimized kernel',bytes.length,'bytes');
