'use strict';
// Start from the exact Diagonal build and add the field's Development
// evaluator. Reuse the original native transform, including its phase taper.
const fs=require('node:fs'),{execFileSync}=require('node:child_process');
require('./build16.cjs');
const original=fs.readFileSync('v6_7.js','utf8');
fs.writeFileSync('diagonal.js',original);
let wat=fs.readFileSync('strategy.wat','utf8'),found=0;
require('./field/native.cjs')((name,description,family,make)=>{
 if(name==='Development'){wat=make(wat);found++}
});
if(found!==1||!wat.includes('call $structure'))throw Error('Missing evaluator');
fs.writeFileSync('combined.wat',wat);
execFileSync('wat2wasm',['combined.wat','-o','combined.wasm'],{stdio:'inherit'});
const bytes=fs.readFileSync('combined.wasm');
if(!WebAssembly.validate(bytes))throw Error('Invalid combined module');
const before=fs.readFileSync('strategy.wasm').toString('base64');
for(const file of ['v6_7.js','control16.js']){
 const code=fs.readFileSync(file,'utf8');
 if(code.split(before).length!==2)throw Error('Unexpected Diagonal source');
 fs.writeFileSync(file,code.replace(before,bytes.toString('base64'))
  .replaceAll('armx16-v67-diagonal','armx16-v67-diagonal-development')
  .replace('Diagonal ARMX 1.6','Diagonal Development ARMX 1.6'));
}
