'use strict';
// Adaptive extra LMR penalty: distinguish unknown history from proven
// poor history. All original gates and full-depth verification remain.
const fs=require('node:fs'),path=require('node:path');
const p=path.resolve(__dirname,'wasm_v64_search.cjs');
let s=fs.readFileSync(p,'utf8');
const from="d.set('preRed', d.add(d.get('preRed'), d.i32(process.env.STONEFISH_V65_LMR_GUARD === '1' ? 1 : 2)))";
const to="d.set('preRed', d.add(d.get('preRed'), d.ifVal(d.and(d.eqz(d.get('improving')),d.lt(d.get('hCur'),d.i32(-1024))), T_I32,d.i32(2),d.i32(1))))";
if(s.split(from).length!==2)throw Error('LMR anchor mismatch');
fs.writeFileSync(p,s.replace(from,to));
console.log('Evidence-sensitive late move reduction applied.');
