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
function root(side,c){
 const g=new Chess('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR '+side+' KQkq - 0 1');
 i8.set(g.boardState,M.board);const p=M.params>>>2;
 for(const [j,v] of [[0,g.side],[1,g.castling],[2,g.ep],[3,g.halfmove],[4,g.kingSq[1]],[5,g.kingSq[-1]],
 [7,100],[8,0],[9,1],[10,1],[11,0],[12,2],[13,2],[14,5]])i32[p+j]=v;
 w.preparePosition(0,1);assert.ok(w.prepareSearch()>1);w.setContempt(c);
 return w.getDrawAge();
}
function check(age,compatible){
 for(const score of [-65,-64,-23,0,23,64,65,1000]){
  assert.equal(w.drawAgeContextOK(age,score),Math.abs(score)>64||compatible?1:0);
  checks++;
 }
}
const a=root('w',18);check(a,true);
const b=root('w',-12);check(a,false);check(b,true);
const c=root('b',-18);check(a,true);check(b,false);check(c,true);
const d=root('b',12);check(a,false);check(b,true);check(d,true);
for(let i=0;i<256;i++)root('w',18);
check(a,false);check(b,false);check(w.getDrawAge(),true);
w.clearSearchTables();const e=root('w',18);check(a,false);check(e,true);
console.log(JSON.stringify({type:'draw-age-contract',checks,ageWrapSlotAndSignedContext:true}));
