'use strict';
// An excluded-move search has a different legal choice set. Its root
// cutoff history should not be mistaken for unrestricted ordering evidence.
// Leave ordinary descendants, TT policy, depth and all budgets unchanged.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const p=path.join(__dirname,'wasm_v64_search.cjs');const s=fs.readFileSync(p,'utf8');
const a=s.indexOf("  b.addFunc('alphaBeta',"),z=s.indexOf("  // 16. preparePosition",a);assert.ok(a>=0&&z>a);
let q=s.slice(a,z);
function once(a,b){assert.equal(q.split(a).length,2,'anchor '+a);q=q.replace(a,b);}
once("d.if_(d.ge(d.get('depth'), d.i32(2)), [\n                        d.call('updateCapCutoffStats', d.get('m'), d.get('depth'), d.get('quietBase'), d.get('capTriedCount'))","d.if_(d.and(d.eqz(d.get('excludedMove')),d.ge(d.get('depth'), d.i32(2))), [\n                        d.call('updateCapCutoffStats', d.get('m'), d.get('depth'), d.get('quietBase'), d.get('capTriedCount'))");
once("d.call('updateQuietCutoffStats', d.get('m'), d.get('ply'), d.get('depth'),\n                    d.get('prevMove'), d.get('sIdxCur'), d.get('contBase'), d.get('quietBase'), d.get('quietCount')),","d.if_(d.eqz(d.get('excludedMove')),[d.call('updateQuietCutoffStats', d.get('m'), d.get('ply'), d.get('depth'),\n                    d.get('prevMove'), d.get('sIdxCur'), d.get('contBase'), d.get('quietBase'), d.get('quietCount'))]),");
once("d.call('updateCapCutoffStats', d.get('m'), d.get('depth'), d.get('quietBase'), d.i32(0)),\n                    d.brL('s5Done')","d.if_(d.eqz(d.get('excludedMove')),[d.call('updateCapCutoffStats', d.get('m'), d.get('depth'), d.get('quietBase'), d.i32(0))]),\n                    d.brL('s5Done')");
fs.writeFileSync(p,s.slice(0,a)+q+s.slice(z));
console.log('Guarded all three possible excluded-root history updates.');
