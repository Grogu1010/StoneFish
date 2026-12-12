'use strict';
// Isolate the fifty-move clock in TT search keys only. The previous Rule50
// experiment also rescaled evaluations and changed pruning; this one does not.
// Board/repetition hashes, raw eval cache, draw utility and limits stay intact.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b)}
function native() {
 const layout=path.join(__dirname,'wasm_v64_layout.cjs');
 let l=fs.readFileSync(layout,'utf8');
 l=once(l,"ttKey: () => process.env.STONEFISH_V65_RULE50 === '1'","ttKey: () => true");
 // A fixed 40 threshold: use the already tested multiplicative salt.
 // Leave all score-scaling and lazy-pruning flags disabled.
 fs.writeFileSync(layout,l);
 const file=path.join(__dirname,'wasm_v64_search.cjs');
 let s=fs.readFileSync(file,'utf8');
 s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('debugClockKey',[],T_I64,[],()=>h.ttKey(),true);
  // 21. Utility / stats / reset exports`);
 fs.writeFileSync(file,s);
}
function wrapper(parent,rebuilt,output) {
 const marker=/(\/\* __WASM_B64_START__ \*\/\s*')[^']*('\s*\/\* __WASM_B64_END__ \*\/)/;
 const p=fs.readFileSync(parent,'utf8'),n=fs.readFileSync(rebuilt,'utf8'),m=n.match(marker);
 assert.ok(m&&marker.test(p));
 const b64=m[0].slice(m[1].length,-m[2].length);
 const wasm=Buffer.from(b64,'base64');assert.ok(WebAssembly.validate(wasm));
 assert.ok(WebAssembly.Module.exports(new WebAssembly.Module(wasm)).some(x=>x.name==='debugClockKey'));
 fs.writeFileSync(output,p.replace(marker,(_,a,b)=>a+b64+b));
}
if(process.argv[2]==='--native')native();
else if(process.argv[2]==='--wrapper')wrapper(...process.argv.slice(3));
else throw Error('expected --native or --wrapper');
