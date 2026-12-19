'use strict';
const fs=require('node:fs'),run=require('node:child_process').execFileSync,assert=require('node:assert/strict');
module.exports=function expand(src){
 const encoded=src.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
 fs.writeFileSync('small.wasm',Buffer.from(encoded,'base64'));
 run('wasm2wat',['small.wasm','-o','small.wat']);
 let w=fs.readFileSync('small.wat','utf8');
 // Keep the independent eval cache and geometry region untouched.
 // Relocate the main TT above geometry. Use four times as many buckets.
 const offset=193*65536;
 const match=/i32\.const 131071(?=\s+i32\.and\s+(?:local\.tee \d+\s+)?i32\.const 5\s+i32\.shl\s+i32\.const 6291456)/g;
 assert.equal(w.match(match)?.length,5);
 w=w.replace(match,'i32.const 524287');
 function fn(n,func){
  const a=w.indexOf('  (func (;'+n+';)'),b=w.indexOf('  (func (;'+(n+1)+';)');
  assert(a>=0&&b>a);
  const part=w.slice(a,b),next=func(part);assert.notEqual(part,next,'missing change in '+n);
  w=w.slice(0,a)+next+w.slice(b);
 }
 for(const n of [27,32,33,34,37,38,54])fn(n,p=>p.replaceAll('i32.const 6291456','i32.const '+offset)
   .replace('i32.const 4194304','i32.const 16777216'));
 fn(36,p=>p.replace('i32.const 262144','i32.const 1048576').replace('offset=6291469','offset='+(offset+13)));
 fn(18,p=>{
  console.log('Fn18',p.slice(0,1200).replace(/\s+/g,' '));
  return p.replace('local.get 0','local.get 0 i32.const 131071 i32.and local.set 0 local.get 0');
 });
 for(const n of [24,27,32,34]){
  const lines=w.split('  (func (;'+n+';)')[1].split('  (func (;')[0].split('\n').map(x=>x.trim());
  for(let i=0;i<lines.length;i++)if(/12648448|62914|call 27|call 18|524287|1048576/.test(lines[i]))console.log('Inspect',n,lines.slice(i-6,i+10).join(' '));
 }
 assert(!w.includes('i32.const 6291456'));
 fs.writeFileSync('large.wat',w);
 run('wat2wasm',['large.wat','-o','large.wasm']);
 const binary=fs.readFileSync('large.wasm');
 assert(WebAssembly.validate(binary));assert(src.includes('W.memory.grow(1)!==192'));
 return src.replace(encoded,binary.toString('base64')).replace('W.memory.grow(1)!==192','W.memory.grow(257)!==192');
};
