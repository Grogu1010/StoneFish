'use strict';
// Stronger independent leader verification: at the opponent's first node
// of a narrow-window root-leader probe, use PV treatment. Do not reuse
// a selective TT cutoff or singular shortcut at that node. Descendant
// search remains selective; this is not a mathematical chess proof.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
function native() {
  const layout=path.join(__dirname,'wasm_v64_layout.cjs');
  let l=fs.readFileSync(layout,'utf8');
  l=once(l,"['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['strictProofRoot', 0],");
  fs.writeFileSync(layout,l);
  const file=path.join(__dirname,'wasm_v64_search.cjs');
  let s=fs.readFileSync(file,'utf8');
  const a=s.indexOf("  b.addFunc('alphaBeta',"),z=s.indexOf("  b.addFunc('searchDepth',",a);
  assert.ok(a>=0&&z>a);
  let q=s.slice(a,z);
  const strict="d.and(d.gget('strictProofRoot'),d.eq(d.get('ply'),d.i32(1)))";
  q=once(q,"d.set('isPV', d.gt(d.sub(d.get('beta'), d.get('alpha')), d.i32(1))),",
    "d.set('isPV', d.or(d.gt(d.sub(d.get('beta'), d.get('alpha')), d.i32(1)), "+strict+")),");
  q=once(q,"d.if_(d.and(d.i32(singularEnabled ? 1 : 0), d.and(",
    "d.if_(d.and(d.and(d.i32(singularEnabled ? 1 : 0),d.eqz("+strict+")), d.and(");
  s=s.slice(0,a)+q+s.slice(z);
  s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('evalCandidateStrict', [
    ['moveIdx',T_I32],['reviewDepth',T_I32],['alpha',T_I32],['beta',T_I32],['hardLimit',T_I32]
  ],T_I32,[['sc',T_I32]],()=>d.seq(
    d.gset('strictProofRoot',d.i32(1)),
    d.set('sc',d.call('evalCandidate',d.get('moveIdx'),d.get('reviewDepth'),d.get('alpha'),d.get('beta'),d.get('hardLimit'))),
    d.gset('strictProofRoot',d.i32(0)),
    d.get('sc')
  ),true);
  b.addFunc('strictProofActive',[],T_I32,[],()=>d.gget('strictProofRoot'),true);

  // 21. Utility / stats / reset exports`);
  fs.writeFileSync(file,s);
}
function wrapper(parent,rebuilt,output) {
  const marker=/(\/\* __WASM_B64_START__ \*\/\s*')[^']*('\s*\/\* __WASM_B64_END__ \*\/)/;
  const p=fs.readFileSync(parent,'utf8'),n=fs.readFileSync(rebuilt,'utf8');
  const m=n.match(marker);assert.ok(m&&marker.test(p));
  const b64=m[0].slice(m[1].length,-m[2].length);
  const wasm=Buffer.from(b64,'base64');assert.ok(WebAssembly.validate(wasm));
  assert.ok(WebAssembly.Module.exports(new WebAssembly.Module(wasm)).some(x=>x.name==='evalCandidateStrict'));
  let s=p.replace(marker,(_,a,b)=>a+b64+b);
  s=once(s,'      let defensiveProofAttempts = 0, defensiveProofConfirmed = 0;',
    '      let defensiveProofAttempts = 0, defensiveProofConfirmed = 0;\n      let strictProofAttempts=0, strictProofPassed=0, strictProofNodes=0;');
  s=once(s,'const lower = W.evalCandidate(0, depth - 1, -floor, 1 - floor, proofLimit);',`const strict = sharp && !defensive;
          const beforeStrict = W.getNodeCount();
          if (strict) strictProofAttempts++;
          const lower = strict ? W.evalCandidateStrict(0, depth - 1, -floor, 1 - floor, proofLimit)
            : W.evalCandidate(0, depth - 1, -floor, 1 - floor, proofLimit);
          if (strict) {
            strictProofNodes += W.getNodeCount()-beforeStrict;
            if (lower >= floor) strictProofPassed++;
          }`);
  s=once(s,'        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed,',
    '        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed, strictProofAttempts, strictProofPassed, strictProofNodes,');
  fs.writeFileSync(output,s);
}
if(process.argv[2]==='--native')native();
else if(process.argv[2]==='--wrapper')wrapper(...process.argv.slice(3));
else throw Error('expected --native or --wrapper');
