'use strict';
// Direct native flag and state restoration checks. No match budget changes.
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
function setup(fen) {
 const g=new Chess(fen);
 w.clearSearchTables();w.clearEvalCache();
 i8.set(g.boardState,M.board);
 const p=M.params>>>2;
 for(const [j,v] of [[0,g.side],[1,g.castling],[2,g.ep],[3,g.halfmove],[4,g.kingSq[1]],[5,g.kingSq[-1]],
 [7,100],[8,0],[9,1],[10,1],[11,0],[12,2],[13,2],[14,5]])i32[p+j]=v;
 w.preparePosition(0,1);
 return {g,n:w.prepareSearch()};
}
const state=()=>Array.from({length:32},(_,i)=>w.debugState(i));
const {g,n}=setup('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
const target=g._sq('d1')|(g._sq('d8')<<6);
let idx=-1;
for(let i=0;i<n;i++)if((i32[(M.rootMoveBuf>>>2)+i]&4095)===target)idx=i;
assert.ok(idx>=0);
const before=state();
assert.equal(w.strictProofActive(),0);
const mate=w.evalCandidateStrict(idx,3,-29000,1-29000,32768);
assert.ok(mate>=29000, 'mate '+mate);
assert.equal(w.strictProofActive(),0);assert.deepEqual(state(),before);
setup('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
const original=state();
const limit=w.getNodeCount()+256;
assert.equal(w.evalCandidateStrict(0,18,-10,-9,limit),-32000);
assert.equal(w.strictProofActive(),0);assert.deepEqual(state(),original);
assert.ok(w.evalCandidate(0,2,-32000,32000,w.getNodeCount()+32768)>-32000);
assert.equal(w.strictProofActive(),0);assert.deepEqual(state(),original);
console.log('Strict native mate, abort, flag reset and state restoration passed.');
