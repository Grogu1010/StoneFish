const fs=require('node:fs'),run=require('node:child_process').execFileSync;
for(const d of fs.readdirSync('summary'))for(const r of require('../../summary/'+d+'/screen.json'))console.log('Audit',r.name,r.w,r.d,r.l,r.points,r.speed);
const code=fs.readFileSync('field/1.js','utf8');
fs.writeFileSync('core.wasm',Buffer.from(code.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1],'base64'));
run('wasm2wat',['core.wasm','-o','core.wat']);
const w=fs.readFileSync('core.wat','utf8'),fn=w.split('  (func (;24;)')[1].split('  (func (;25;)')[0];
const at=fn.indexOf('i32.const 6000');
console.log('Quiet',fn.slice(0,1000).replace(/\s+/g,' '),fn.slice(at-3000,at+700).replace(/\s+/g,' '));
console.log('Search',w.split('  (func (;34;)')[1].split('  (func (;35;)')[0].split('offset=8192').map((s,i)=>i?s.slice(0,850):s.slice(-650)).join(' ... ').replace(/\s+/g,' '));