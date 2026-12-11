'use strict';
// Singular verification searches the position with one candidate excluded.
// A static or quiet-pruning shortcut at that root is not evidence about the
// remaining legal moves. Keep normal depth, reductions and descendants.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs'),s=fs.readFileSync(p,'utf8');
const a=s.indexOf("  b.addFunc('alphaBeta',"),z=s.indexOf("  b.addFunc('searchDepth',",a);
if(a<0||z<0)throw Error('alphaBeta bounds');
let q=s.slice(a,z);
function once(x,y){if(q.split(x).length!==2)throw Error('SingularContext anchor '+x);q=q.replace(x,y);}
once("d.if_(normalClock(d.and(d.get('isNotMopup'), d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND)))), [","d.if_(normalClock(d.and(d.eqz(d.get('excludedMove')),d.and(d.get('isNotMopup'), d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND))))), [");
once("      // RFP\n      d.if_(d.and(d.eqz(d.get('lazyFutility')),","      // RFP\n      d.if_(d.and(d.and(d.eqz(d.get('excludedMove')),d.eqz(d.get('lazyFutility'))),");
once("      // Razoring\n      d.if_(d.eqz(d.get('lazyFutility')), [","      // Razoring\n      d.if_(d.and(d.eqz(d.get('excludedMove')),d.eqz(d.get('lazyFutility'))), [");
once("d.set('canFutility', d.and(\n        d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))),","d.set('canFutility', d.and(\n        d.and(d.and(d.eqz(d.get('excludedMove')),d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV')))),");
once("d.set('lmpLimit', d.ifVal(\n        d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))), d.le(d.get('depth'), d.i32(4))),","d.set('lmpLimit', d.ifVal(\n        d.and(d.eqz(d.get('excludedMove')),d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))), d.le(d.get('depth'), d.i32(4)))),");
once("d.set('histPruneThresh', d.ifVal(\n        d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))), d.le(d.get('depth'), d.i32(3))),","d.set('histPruneThresh', d.ifVal(\n        d.and(d.eqz(d.get('excludedMove')),d.and(d.and(d.eqz(d.get('inCheck')), d.eqz(d.get('isPV'))), d.le(d.get('depth'), d.i32(3)))),");
once("d.if_(d.and(d.and(d.eqz(d.get('isPV')), d.le(d.get('lmrDepthPre'), d.i32(2))),","d.if_(d.and(d.and(d.eqz(d.get('excludedMove')),d.and(d.eqz(d.get('isPV')), d.le(d.get('lmrDepthPre'), d.i32(2)))),");
fs.writeFileSync(p,s.slice(0,a)+q+s.slice(z));
console.log('Preserve legal rival evidence at singular verification root.');
