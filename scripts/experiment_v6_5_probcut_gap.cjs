'use strict';
// Avoid speculative tactical probes from very weak static positions.
// Normal alpha-beta and legal move generation still run; no move banned.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const file=path.join(__dirname,'wasm_v64_search.cjs');
let s=fs.readFileSync(file,'utf8');
const a="d.ge(d.add(d.get('staticEval'), d.i32(900)), d.add(d.get('beta'), d.i32(150)))";
const b="d.ge(d.add(d.get('staticEval'), d.i32(450)), d.add(d.get('beta'), d.i32(150)))";
assert.equal(s.split(a).length,2);s=s.replace(a,()=>b);
fs.writeFileSync(file,s);
