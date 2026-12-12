'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
Object.assign(process.env,{STONEFISH_V64_TT_MIB:'4',STONEFISH_V64_EVAL_MIB:'2',STONEFISH_V65_EVAL_2WAY:'1'});
const {M}=require('../scripts/wasm_v64_layout.cjs');
const {initV64TablesInWasmMemory}=require('../scripts/build_v6_4.cjs');
const src=fs.readFileSync(process.argv[2],'utf8');
const b64=src.match(/\/\* __WASM_B64_START__ \*\/\s*'([^']+)'/)[1];
const w=new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(b64,'base64')),{}).exports;
initV64TablesInWasmMemory(w.memory.buffer);
const i8=new Int8Array(w.memory.buffer),i32=new Int32Array(w.memory.buffer);
const Chess=vm.runInNewContext(fs.readFileSync(require.resolve('../StonefishChess.js'),'utf8')+'\nChess');
let checks=0;
for(const placement of ['8/5k2/8/3R4/8/4K3/8/3r4','8/5k2/8/3Q4/8/4K3/6n1/3n4','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR']){
 let hash,score,key0;const keys=new Set();
 for(let clock=0;clock<=100;clock++){
  const g=new Chess(placement+' w - - '+clock+' 51');
  i8.set(g.boardState,M.board);
  const p=M.params>>>2;
  for(const [j,v] of [[0,g.side],[1,g.castling],[2,g.ep],[3,g.halfmove],[4,g.kingSq[1]],[5,g.kingSq[-1]],
  [7,100],[8,0],[9,1],[10,1],[11,0],[12,2],[13,2],[14,5]])i32[p+j]=v;
  w.preparePosition(0,1);
  const h=w.debugState(14),key=w.debugClockKey(),value=w.evaluate();
  if(clock===0){hash=h;score=value;key0=key;keys.add(key);}
  assert.equal(h,hash);assert.equal(value,score);
  if(clock<=40)assert.equal(key,key0);
  else {assert.ok(!keys.has(key));keys.add(key);}
  checks++;
 }
}
console.log(JSON.stringify({type:'clock-key-contract',checks,rawHashAndEvalInvariant:true}));
