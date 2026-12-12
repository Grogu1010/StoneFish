'use strict';
// Reuse a *depth hint*, never the old move score. If the exact TT entry
// for the current legal first move came from the preceding root search,
// a deeper initial full sweep can avoid redundant shallow iterations.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
function native(){
 const p=path.join(__dirname,'wasm_v64_search.cjs');let s=fs.readFileSync(p,'utf8');
 const a=s.indexOf("  b.addFunc('rootDepthHint',"),z=s.indexOf("  // 19. searchDepth",a);assert.ok(a>=0&&z>a);
 let q=s.slice(a,z).replace("b.addFunc('rootDepthHint'","b.addFunc('rootWarmDepthHint'");
 q=once(q,"    d.if_(d.ne(d.get('flag'),d.i32(1)),[d.ret(d.i32(0))]),",`    d.if_(d.ne(d.get('flag'),d.i32(1)),[d.ret(d.i32(0))]),
    d.if_(d.ne(d.and(d.sub(d.gget('searchAge'),d.shru(d.get('ttWord2'),d.i32(16))),d.i32(65535)),d.i32(1)),[d.ret(d.i32(0))]),
    d.if_(d.or(d.ge(d.gget('halfmove'),d.i32(70)),d.ge(d.abs32(d.ld16s(d.get('ttPtr'),8)),d.i32(MATE_BOUND))),[d.ret(d.i32(0))]),`);
 s=s.slice(0,z)+q+s.slice(z);fs.writeFileSync(p,s);
}
function wrapper(parent,rebuilt,output){
 const marker=/(\/\* __WASM_B64_START__ \*\/\s*')[^']*('\s*\/\* __WASM_B64_END__ \*\/)/;
 const p=fs.readFileSync(parent,'utf8'),n=fs.readFileSync(rebuilt,'utf8'),m=n.match(marker);
 assert.ok(m&&marker.test(p));const b64=m[0].slice(m[1].length,-m[2].length);
 const wasm=Buffer.from(b64,'base64');assert.ok(WebAssembly.validate(wasm));
 assert.ok(WebAssembly.Module.exports(new WebAssembly.Module(wasm)).some(x=>x.name==='rootWarmDepthHint'));
 let s=p.replace(marker,(_,a,b)=>a+b64+b);
 s=once(s,'      const startingDepth = Math.min(targetDepth, Math.max(1, Math.min(6, rootHint - 3)));',`      const warmHint = adaptive && options.depth===undefined && !rootInCheck && rootLen<=48
        ? W.rootWarmDepthHint() : 0;
      const warmStart = warmHint>=12 ? Math.min(10,warmHint-4) : 0;
      const startingDepth = Math.min(targetDepth, Math.max(1, Math.min(6, rootHint - 3),warmStart));`);
 s=once(s,'        startingDepth,\n        rootHint,','        startingDepth,\n        rootHint, warmHint, warmStart,');
 fs.writeFileSync(output,s);
}
if(process.argv[2]==='--native')native();else if(process.argv[2]==='--wrapper')wrapper(...process.argv.slice(3));else throw Error('expected --native or --wrapper');
