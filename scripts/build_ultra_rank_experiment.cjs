'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {buildArmx15WasmBytes} = require('./build_v6_1_armx15_wasm.cjs');
const {execFileSync} = require('node:child_process');
const os = require('node:os');
let bytes = buildArmx15WasmBytes(true);
if (process.env.WASM_OPT) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'ultra-rank-'));
  try {
    const input = path.join(tmp,'in.wasm'), output = path.join(tmp,'out.wasm');
    fs.writeFileSync(input,bytes);
    execFileSync(process.env.WASM_OPT,['--enable-simd','--enable-bulk-memory','-O2',input,'-o',output]);
    bytes = fs.readFileSync(output);
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
}
if (!WebAssembly.validate(bytes)) throw Error('Invalid experimental WASM');
const model = path.join(__dirname,'../models/v6_3.js');
const original = fs.readFileSync(model,'utf8');
const marker = /\/\* __WASM_B64_START__ \*\/ '[^']*'/;
if (!marker.test(original)) throw Error('Missing v6.3 binary marker');
fs.writeFileSync(model,original.replace(marker,"/* __WASM_B64_START__ */ '"+Buffer.from(bytes).toString('base64')+"'"));
console.log('Compiled shared rank-root test kernel:',bytes.length,'bytes');
