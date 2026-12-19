const fs=require('node:fs'),run=require('node:child_process').execFileSync;
const code=fs.readFileSync('field/1.js','utf8');
fs.writeFileSync('core.wasm',Buffer.from(code.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1],'base64'));
run('wasm2wat',['core.wasm','-o','core.wat']);
const w=fs.readFileSync('core.wat','utf8');
for(const line of w.split('\n'))if(/\(memory |export .*func/.test(line))console.log('Export',line.slice(0,110));
for(const p of w.split('  (func (;').slice(1)){
 const l=p.split('\n').map(s=>s.trim());
 const big=l.filter(x=>/i32.const \d{6,}|offset=\d{6,}/.test(x));
 if(big.length)console.log('Size',l[0].slice(0,20),[...new Set(big)].slice(0,30).join(','));
 for(let i=0;i<l.length;i++)if(/const (131071|262143|524287|1048575|838860[78]|4194[23]\d\d|167772\d\d|20971\d\d)$/.test(l[i]))console.log('TT',l[0].slice(0,3),l.slice(i-5,i+9).join(' '));
}
