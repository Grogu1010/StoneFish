'use strict';
// CI-only opt-in: predict cut nodes for rival proof searches, not incumbent
// searches. All windows, depth, proof gates and limits remain unchanged.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const change=(file,fn)=>{const p=path.join(root,file),s=fs.readFileSync(p,'utf8');fs.writeFileSync(p,fn(s));};
function once(s,a,b){if(s.split(a).length!==2)throw Error('ProofScout anchor: '+a);return s.replace(a,b);}
change('scripts/wasm_v64_search.cjs',s=>{
 const a=s.indexOf("  b.addFunc('evalCandidate',"),z=s.indexOf('  // 21. Utility',a);
 if(a<0||z<0)throw Error('candidate function bounds');
 let rival=s.slice(a,z).replace("b.addFunc('evalCandidate',","b.addFunc('evalRivalCandidate',");
 rival=once(rival,"d.i32(1), d.i32(1), d.get('m'), d.i32(0), d.i32(0)","d.i32(1), d.i32(1), d.get('m'), d.i32(1), d.i32(0)");
 return s.slice(0,z)+rival+s.slice(z);
});
change('scripts/wasm_v65_full_controller.cjs',s=>once(s,"['getNodeCount','searchDepth','evalCandidate']","['getNodeCount','searchDepth','evalCandidate','evalRivalCandidate']"));
change('models/v6_5.js',s=>{
 s=once(s,"const upper = W.evalCandidate(i, depth - 1, -threshold - 1, -threshold, proofLimit);","const upper = W.evalRivalCandidate(i, depth - 1, -threshold - 1, -threshold, proofLimit);");
 return once(s,"const upper = W.evalCandidate(i, probeDepth - 1, -threshold - 1, -threshold, limit);","const upper = W.evalRivalCandidate(i, probeDepth - 1, -threshold - 1, -threshold, limit);");
});
console.log('ProofScout applied. Selective search path may change; no presumed strength gain.');
