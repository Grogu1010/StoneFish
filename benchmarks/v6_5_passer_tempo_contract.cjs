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
function read(placement,turn,pawnSide){
 const g=new Chess(placement+' '+turn+' - - 0 1');
 i8.set(g.boardState,M.board);const p=M.params>>>2;
 for(const [j,v] of [[0,g.side],[1,g.castling],[2,g.ep],[3,g.halfmove],[4,g.kingSq[1]],[5,g.kingSq[-1]],
 [7,100],[8,0],[9,1],[10,1],[11,0],[12,2],[13,2],[14,5]])i32[p+j]=v;
 w.preparePosition(0,1);
 let pawns=0n,pieces=0n;
 for(let sq=0;sq<64;sq++){const v=g.boardState[sq];if(v===pawnSide)pawns|=1n<<BigInt(sq);if(v*pawnSide<0&&Math.abs(v)>1&&Math.abs(v)<6)pieces|=1n<<BigInt(sq);}
 return w.debugPasserRacePressure(pawns,pawnSide,g.kingSq[-pawnSide],pieces);
}
let checks=0;
for(const [fen,side,a,b,expected] of [
 ['k7/8/8/4P3/8/8/8/7K',1,'w','b',35],
 ['7k/8/8/8/4p3/8/8/K7',-1,'b','w',35],
 ['1k6/8/8/4P3/8/8/8/7K',1,'w','b',0],
 ['k7/8/8/5P2/8/8/8/7K',1,'w','b',0],
 ['k6n/8/8/4P3/8/8/8/7K',1,'w','b',14],
 ['7k/8/8/8/4p3/8/8/K6N',-1,'b','w',14]
]){
 const x=read(fen,a,side),y=read(fen,b,side);
 assert.equal(x-y,expected,fen);checks++;
}
console.log(JSON.stringify({type:'passer-tempo-contract',checks,mirrored:true}));
