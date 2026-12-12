'use strict';
// Build-time direct differential contract for DeltaCaptureGen.
// Add debug exports only for a diagnostic kernel, not shipped candidate.
const fs=require('fs'),assert=require('assert');
let p='scripts/wasm_v64_movegen.cjs',s=fs.readFileSync(p,'utf8');
for(const name of ['generateCaptures','generateDeltaCaptures']){
 const a=s.indexOf("  b.addFunc('"+name+"'"),z=s.indexOf("\n  ));",a);
 assert(a>=0&&z>a);s=s.slice(0,z)+s.slice(z).replace("\n  ));","\n  ), true);");
}
fs.writeFileSync(p,s);
p='scripts/build_v6_4.cjs';s=fs.readFileSync(p,'utf8');
const a="  for (const game of checkPositions) {\n    loadWasmPos(game, 1);";
assert.equal(s.split(a).length,2);
const check=`  let deltaChecks=0,deltaEmpty=0,deltaPartial=0;
  for(const game of checkPositions){
    loadWasmPos(game,1);
    const n=w.generateCaptures(0);
    const orig=Array.from(new Int32Array(w.memory.buffer,M.moveBuf,n));
    const values=new Int32Array(w.memory.buffer,M.MG_VAL,7);
    const thresholds=[-1,0,1,100,200,350,500,900,1500,32000,...Array.from(values,v=>[v,v+1]).flat()];
    for(const threshold of new Set(thresholds)){
      const expected=orig.filter(m=>((m>>>18)&7)!==0||values[(m>>>15)&7]>=threshold);
      const got=w.generateDeltaCaptures(0,threshold);
      const expectedCount=expected.length|| (n?-1:0);
      if(got!==expectedCount)throw Error('Delta generator count '+game.fen()+' threshold='+threshold+' '+got+' != '+expectedCount);
      if(got>0){
        const actual=Array.from(new Int32Array(w.memory.buffer,M.moveBuf,got));
        if(actual.some((m,i)=>m!==expected[i]))throw Error('Delta generator ordered move mismatch '+game.fen()+' threshold='+threshold);
      }
      deltaChecks++;if(got===-1)deltaEmpty++;if(got>0&&got<n)deltaPartial++;
    }
  }
  console.log(JSON.stringify({type:'delta-generator-contract',positions:checkPositions.length,checks:deltaChecks,fullyFiltered:deltaEmpty,partiallyFiltered:deltaPartial}));
`;
s=s.replace(a,check+"  if(process.env.STONEFISH_DELTA_CONTRACT_ONLY==='1')return;\n"+a);\nfs.writeFileSync(p,s.replace('module.exports = { buildV64WasmBytes, initV64TablesInWasmMemory };','module.exports = { buildV64WasmBytes, initV64TablesInWasmMemory, verifyV64Wasm };'));
