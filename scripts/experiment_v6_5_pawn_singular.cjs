'use strict';
// Apply after PawnGuard: combine its low-material guards with the measured
// SingularStatic excluded-root guards, preserving both conditions.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const p=path.join(__dirname,'wasm_v64_search.cjs');const s=fs.readFileSync(p,'utf8');
const a=s.indexOf("  b.addFunc('alphaBeta',"),z=s.indexOf("  b.addFunc('searchDepth',",a);assert.ok(a>=0&&z>a);
let q=s.slice(a,z);
function once(x,y){assert.equal(q.split(x).length,2,'anchor '+x);q=q.replace(x,y);}
once("normalClock(d.and(d.eqz(d.get('pawnCritical')),d.and(d.get('isNotMopup'), d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND))))", "normalClock(d.and(d.and(d.eqz(d.get('pawnCritical')),d.eqz(d.get('excludedMove'))),d.and(d.get('isNotMopup'), d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND))))");
once("// RFP\n      d.if_(d.and(d.eqz(d.get('pawnCritical')),","// RFP\n      d.if_(d.and(d.and(d.eqz(d.get('pawnCritical')),d.eqz(d.get('excludedMove'))),");
once("// Razoring\n      d.if_(d.and(d.eqz(d.get('pawnCritical')),d.eqz(d.get('lazyFutility'))),","// Razoring\n      d.if_(d.and(d.and(d.eqz(d.get('pawnCritical')),d.eqz(d.get('excludedMove'))),d.eqz(d.get('lazyFutility'))),");
fs.writeFileSync(p,s.slice(0,a)+q+s.slice(z));console.log('PawnGuard + SingularStatic guards composed.');
