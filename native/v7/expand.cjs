'use strict';
// Use the frozen reference, never a candidate's own test results.
const fs=require('node:fs'),assert=require('node:assert/strict');
const w=require('../../reference/native/v7/engine.node');
const {M}=require('../../reference/scripts/wasm_v67_layout.cjs');
require('../../reference/scripts/build_v6_7.cjs').initV67TablesInWasmMemory(w.memory.buffer);
const board=new Int8Array(w.memory.buffer,M.board,64);
const params=new Int32Array(w.memory.buffer,M.params,16);
const root=new Int32Array(w.memory.buffer,M.rootMoveBuf,256);
const shard=Number(process.argv[2]);
const data=fs.readFileSync('positions-'+shard+'.bin');
const out=Buffer.alloc(72*8192),file=fs.openSync('extra-'+shard+'.bin','w');
let n=0,used=0,skipped=0,parents=0;
function flush(){if(used)fs.writeSync(file,out,0,used);used=0;}
assert(data.length%72===0&&shard>=0&&shard<15);
for(let off=0;off<data.length;off+=72){
  const side=data.readInt8(off+64);
  board.set(data.subarray(off,off+64));
  if(data[off+65]===0)continue;
  // Source records do not encode castling or en passant rights.
  params.set([side,0,-1,0,board.indexOf(6),board.indexOf(-6),0,115,1,1,1,0,2,2,6,0]);
  if(parents++%64===0){w.clearSearchTables();w.clearEvalCache();}
  w.preparePosition(0,1);
  const len=w.prepareSearch();
  for(let k=0;k<Math.min(26,len);k++){
    const i=(k+parents)%len,m=root[i];
    if(((m>>>15)&7)===6)throw Error('invalid teacher position');
    const score=-w.evalCandidate(i,1,-32000,32000,w.getNodeCount()+1024);
    if(Math.abs(score)>1300){skipped++;continue;}
    assert(w.makeMove(m,0,1));
    out.set(board,used);
    out.writeInt8(-side,used+64);
    out[used+65]=Math.min(24,w.getPhaseInfo()&255);
    out.writeInt16LE(Math.round(score/1.10),used+68);
    w.unmakeMove(m,0);
    n++;used+=72;if(used===out.length)flush();
  }
}
flush();fs.closeSync(file);
console.log('METRIC',JSON.stringify({shard,parents,n,skipped}));
assert(n>100000);
