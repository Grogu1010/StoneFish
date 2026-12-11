'use strict';
// Carry the exact-key hit decision out of TT slot selection, rather than
// repeating the same tag/validity probe. No writes occur between the probes.
// Preserve primary precedence, replacement quality and all overwrite rules.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs');
const s=fs.readFileSync(p,'utf8');
const start=s.indexOf("  b.addFunc('storeTT',"),end=s.indexOf('  // 10. updateQuietCutoffStats',start);
if(start<0||end<0)throw Error('storeTT bounds');
let q=s.slice(start,end);
function once(a,b){if(q.split(a).length!==2)throw Error('TT-store anchor: '+a);q=q.replace(a,b);}
once("['ptr', T_I32], ['storeVal', T_I32],","['ptr', T_I32], ['storeVal', T_I32], ['sameKey', T_I32],");
once("      d.set('ptr', d.get('p0'))\n    ], [","      d.set('ptr', d.get('p0')),\n      d.set('sameKey', d.i32(1))\n    ], [");
once("        d.set('ptr', d.get('p1'))\n      ], [","        d.set('ptr', d.get('p1')),\n        d.set('sameKey', d.i32(1))\n      ], [");
once("    d.if_(andThen(d.ne(d.get('oldFlag'), d.i32(0)), d.eq(d.ld32(d.get('ptr'), 0), d.get('tag'))), [","    d.if_(d.get('sameKey'), [");
fs.writeFileSync(p,s.slice(0,start)+q+s.slice(end));
console.log('Reuse exact-key TT store probe; preserve all replacement rules.');
