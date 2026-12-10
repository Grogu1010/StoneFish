'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
process.env.STONEFISH_V65_MATERIAL_TEST='1';
const {buildV64WasmBytes,initV64TablesInWasmMemory}=require('../scripts/build_v6_4.cjs');
const {M}=require('../scripts/wasm_v64_layout.cjs');
const w=new WebAssembly.Instance(new WebAssembly.Module(buildV64WasmBytes(true)),{}).exports;
initV64TablesInWasmMemory(w.memory.buffer);
const c=vm.createContext({console,performance});
vm.runInContext(fs.readFileSync('StonefishChess.js','utf8')+'\n;globalThis.Chess=Chess;',c);
function fen(pieces){
 const a=Array(64).fill(null);a[0]='K';a[63]='k';
 for(const [sq,p] of pieces)a[sq]=p;
 const ranks=[];
 for(let r=7;r>=0;r--){let line='',n=0;for(let f=0;f<8;f++){const p=a[r*8+f];if(!p){n++;continue;}if(n){line+=n;n=0;}line+=p;}if(n)line+=n;ranks.push(line);}
 return ranks.join('/')+' w - - 0 1';
}
let cases=0;
function check(pieces){
 const g=new c.Chess(fen(pieces));
 new Int8Array(w.memory.buffer).set(g.boardState,M.board);
 const params=new Int32Array(w.memory.buffer),b=M.params>>>2;
 for(const [i,value] of [g.side,g.castling,g.ep,g.halfmove,g.kingSq[1],g.kingSq[-1]].entries())params[b+i]=value;
 params[b+7]=100;w.preparePosition(0,1);
 assert.equal(w.isInsufficientMaterial(),Number(g._insufficientMaterial()),g.fen());
 cases++;
}
check([]);
for(const p of ['N','n','B','b','R','r','Q','q','P','p'])for(const sq of [10,11,20,21,42,43])check([[sq,p]]);
for(const p of ['N','n','B','b','R','r','Q','q','P','p'])for(const q of ['N','n','B','b'])for(const sq of [10,11,20,21,42,43])check([[9,p],[sq,q]]);
for(const p of ['B','b'])for(const q of ['B','b'])for(const r of ['B','b'])for(const sq of [18,19,20,21,42,43])check([[9,p],[27,q],[sq,r]]);
console.log('Material draw predicate parity: '+cases+' positions, zero mismatches.');
