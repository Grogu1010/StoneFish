'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {drawPressure,patchSource}=require('../scripts/build_v6_5_antirepeat.cjs');
const context=vm.createContext({});
vm.runInContext(fs.readFileSync(require.resolve('../StonefishChess.js'),'utf8')+'\n;globalThis.Chess=Chess;',context);
test('normal winning and losing positions retain sensible draw incentives',()=>{
  const g=new context.Chess();
  assert.equal(drawPressure(18,0,g),18);
  assert.equal(drawPressure(-12,-200,g),-12);
  assert.equal(drawPressure(18,-30,g),18);
  assert.ok(drawPressure(23,150,g)>23);
  assert.ok(drawPressure(23,300,g)<=90);
});
test('a real reversible cycle increases draw aversion but not when losing',()=>{
  const g=new context.Chess();
  for(const m of [{from:'g1',to:'f3'},{from:'g8',to:'f6'},{from:'f3',to:'g1'},{from:'f6',to:'g8'}])assert.ok(g.move(m));
  const before=g.fen(),counts=JSON.stringify([...g.positionCounts]),length=g.historyStack.length;
  assert.ok(drawPressure(18,0,g)>18);
  assert.equal(drawPressure(-12,-100,g),-12);
  assert.equal(drawPressure(18,-30,g),18);
  assert.equal(g.fen(),before);assert.equal(JSON.stringify([...g.positionCounts]),counts);assert.equal(g.historyStack.length,length);
  assert.ok(g.move({from:'e2',to:'e4'}));
  assert.equal(drawPressure(18,0,g),18);
});
test('patch is single-use and preserves the rest of the source',()=>{
  const anchor="const contempt = armxPlan?.contempt ?? ultraPlan?.drawRecovery ?? (staticScore <= -30 ? -12 : 18);";
  const patched=patchSource('prefix\n'+anchor+'\nsuffix');
  assert.match(patched,/adaptive \?/);
  assert.ok(patched.startsWith('prefix\n')&&patched.endsWith('\nsuffix'));
  assert.throws(()=>patchSource(patched));
  assert.throws(()=>patchSource(anchor+anchor));
});
