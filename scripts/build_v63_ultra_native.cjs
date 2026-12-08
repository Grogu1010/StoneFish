'use strict';
// Build a private v6.3-only ARMX Ultra native kernel. The normal ARMX
// source and all legacy embedded kernels remain untouched.
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const dir='scripts/';
const read=p=>fs.readFileSync(dir+p,'utf8');
const baseline='225aa3a398b005b919e9de513b13b03cb42e6b4b';
const files=['wasm_v61_search.cjs','wasm_v61_movegen.cjs','wasm_armx15_eval.cjs','build_v6_1_armx15_wasm.cjs','build_v6_1_wasm.cjs'];
const saved=Object.fromEntries(files.map(p=>[p,read(p)]));
const old=p=>execFileSync('git',['show',baseline+':'+dir+p],{encoding:'utf8',maxBuffer:8000000});
function replace(s,a,b){if(!s.includes(a))throw Error('Missing native anchor '+a.slice(0,100));return s.replace(a,b);}
function block(s,name){
  const a=s.indexOf("  b.addFunc('"+name+"'");
  const b=s.indexOf("\n  b.addFunc('",a+10);
  if(a<0||b<0)throw Error('Missing function '+name);
  const c=s.lastIndexOf('\n  // ',b);
  return [a,c>a?c:b];
}
function transplant(a,b,name){const [x,y]=block(a,name),[i,j]=block(b,name);return a.slice(0,x)+b.slice(i,j)+a.slice(y);}
const {releasedFoundation}=require('./wasm_v63_ultra_foundation.cjs');
let {search,movegen,evaluation}=releasedFoundation(saved,old,block,transplant);
// Exact analytical interception: at each successive pawn step, the
// king's Chebyshev distance increases by at most one while the available
// time increases by one. Thus the promotion-square test is equivalent
// to scanning every intermediate square for a reachable intercept.
const a=evaluation.indexOf("          d.set('reachable', d.i32(0)),",evaluation.indexOf("b.addFunc('passerRacePressure'"));
const b=evaluation.indexOf("          d.if_(d.eqz(d.get('reachable')),",a);
if(a<0||b<=a)throw Error('Missing passer race loop');
evaluation=evaluation.slice(0,a)+
"          d.set('stepRank',d.ifVal(d.gt(d.get('side'),d.i32(0)),T_I32,d.i32(7),d.i32(0))),\n"+
"          d.set('step',d.add(d.get('tempo'),d.sub(d.abs32(d.sub(d.get('stepRank'),d.get('rank'))),d.i32(1)))),\n"+
"          d.set('reachable',d.le(d.max32(d.get('fileDist'),d.abs32(d.sub(d.get('defenderRank'),d.get('stepRank')))),d.get('step'))),\n"+evaluation.slice(b);
// Verify the analytical identity exhaustively on every possible
// pawn rank, defending king square and relative side-to-move.
for(const side of [1,-1])for(let rank=1;rank<=6;rank++)for(let file=0;file<8;file++)for(let king=0;king<64;king++)for(const tempo of [1,2]){
  const dist=r=>Math.max(Math.abs((king&7)-file),Math.abs((king>>3)-r));
  let scan=false;
  for(let r=rank+side,t=tempo;r>=0&&r<8;r+=side,t++)if(dist(r)<=t)scan=true;
  const end=side===1?7:0;
  if(scan!==(dist(end)<=tempo+Math.abs(end-rank)-1))throw Error('Analytical race mismatch');
}
// Preserve the original scoring terms, with exact early exits for
// empty mobility sets and constant-time queen square lookup.
for(const side of ['w','b']){
  const q=side+'QueensL';
  evaluation=replace(evaluation,"d.ifVal(d.i64_eqz(d.get('"+q+"')), T_I32, d.i32(-1), d.sub(d.i32(63), d.clz64(d.get('"+q+"')))))","d.sub(d.i32(63), d.clz64(d.get('"+q+"'))))");
}
// All one-line conditional score increments are equivalent to
// multiplying their boolean predicate by the existing score constant.
// This reduces hard-to-predict branches in the native opening evaluator.
const [openingA,openingB]=block(evaluation,'evaluateOpeningAndShield');
let opening=evaluation.slice(openingA,openingB),converted=0;
opening=opening.split('\n').map(line=>{
  const m=line.match(/^(\s*)d\.if_\((.+), \[d\.set\('mg', d\.(add|sub)\(d\.get\('mg'\), d\.i32\((\d+)\)\)\)\]\),$/);
  if(!m)return line;
  converted++;
  return m[1]+"d.set('mg',d."+m[3]+"(d.get('mg'),d.mul(d.i32("+m[4]+"),"+m[2]+"))),";
}).join('\n');
if(converted<20)throw Error('Incomplete opening branch removal: '+converted);
evaluation=evaluation.slice(0,openingA)+opening+evaluation.slice(openingB);
// Skip home-square tests when opening terms aren't used.
const h=evaluation.indexOf("    d.set('wMinorsHome',",evaluation.indexOf("b.addFunc('evaluateMiss'"));
const end=evaluation.indexOf("    // Pawn structure TT",h);
if(h<0||end<h)throw Error('Opening metadata anchors');
evaluation=evaluation.slice(0,h)+"    d.if_(d.ge(d.get('phase'),d.i32(12)),[\n"+evaluation.slice(h,end)+"    ]),\n"+evaluation.slice(end);
// Pawn attack shifts are not read on the mopup path.
const p=evaluation.indexOf("    d.set('wPawnAtk',",evaluation.indexOf("b.addFunc('evaluateMiss'"));
const q=evaluation.indexOf("    d.set('wmc',",p),z=evaluation.indexOf("    d.set('wQueensL',",q);
if(p<0||q<=p||z<=q)throw Error('Mopup anchors');
evaluation=evaluation.slice(0,p)+evaluation.slice(q,z)+evaluation.slice(p,q)+evaluation.slice(z);
console.log('ULTRA_EVAL_OPTIMIZATIONS',JSON.stringify({openingBranches:converted,skipHomeMetadata:true,deferMopupPawnAttacks:true}));
const opts={'wasm_v61_search.cjs':search,'wasm_v61_movegen.cjs':movegen,'wasm_armx15_eval.cjs':evaluation,'build_v6_1_armx15_wasm.cjs':old('build_v6_1_armx15_wasm.cjs'),'build_v6_1_wasm.cjs':old('build_v6_1_wasm.cjs')};
let binary;
try{
  for(const [p,s] of Object.entries(opts))fs.writeFileSync(dir+p,s);
  const raw=require('./build_v6_1_armx15_wasm.cjs').buildArmx15WasmBytes(true);
  fs.writeFileSync('/tmp/stonefish-ultra-raw.wasm',raw);
  execFileSync(process.argv[2],['--enable-simd','--enable-bulk-memory','-O3','/tmp/stonefish-ultra-raw.wasm','-o','/tmp/stonefish-ultra.wasm'],{stdio:'inherit'});
  binary=fs.readFileSync('/tmp/stonefish-ultra.wasm');
  if(!WebAssembly.validate(binary))throw Error('Invalid Ultra kernel');
}finally{for(const [p,s] of Object.entries(saved))fs.writeFileSync(dir+p,s);}
const path='models/v6_3.js',src=fs.readFileSync(path,'utf8'),marker=/\/\* __WASM_B64_START__ \*\/ '[^']*'/;
if(!marker.test(src))throw Error('Missing WASM marker');
fs.writeFileSync(path,src.replace(marker,()=> "/* __WASM_B64_START__ */ '"+binary.toString('base64')+"'"));
console.log('ULTRA_NATIVE_BUILD',JSON.stringify({bytes:binary.length,analyticalRace:true,sideToMovePreserved:true}));
