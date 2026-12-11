'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js','models/v6_5.js'];
const code=files.map(f=>fs.readFileSync(path.join(root,f),'utf8')).join('\n;\n')+'\n;globalThis.Chess=Chess;';
function ctx(clock=performance){const c=vm.createContext({console,performance:clock,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(code,c);return c;}
test('narrow static fortress scaling preserves live search',()=>{
 const c=ctx();
 const drawish=[
 'k7/P7/2K5/8/8/8/8/8 w - - 0 1',
 'k7/P7/2K5/8/8/4B3/8/8 w - - 0 1',
 '8/8/4b3/8/8/2k5/p7/K7 b - - 0 1',
 '8/8/4k3/8/8/2N1N3/8/4K3 w - - 0 1',
 '4k3/8/2n1n3/8/8/4K3/8/8 b - - 0 1'
 ];
 for(const f of drawish){
  const g=new c.Chess(f);assert.equal(c.stonefishV65EvaluateRaw(g),8,f);
  assert.equal(g.game_over(),false,'Static scaling must not declare terminal draw');
  assert.ok(c.stonefishV64EvaluateRaw(new c.Chess(f))>100,f);
 }
 const unchanged=[
  'k7/P7/2K5/8/4B3/8/8/8 w - - 0 1',
  '8/4P3/8/8/8/8/7k/4K3 w - - 0 1',
  '8/8/8/4k3/8/8/3Q4/4K3 w - - 0 1',
  '8/8/4k3/8/8/2B1N3/8/4K3 w - - 0 1'
 ];
 for(const f of unchanged)assert.equal(c.stonefishV65EvaluateRaw(new c.Chess(f)),c.stonefishV64EvaluateRaw(new c.Chess(f)),f);
 const g=new c.Chess('7k/4NK2/5N2/8/8/8/8/8 w - - 0 1');
 assert.equal(c.stonefishV65EvaluateRaw(g),8);
 const m=c.getStonefishV65Move(g,{nodes:32768,depth:12});
 assert.ok(m&&g.move(m));assert.ok(g.in_checkmate(),'Two-knight tactical mate must remain available');
});
