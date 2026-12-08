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
// Reduce the per-piece hot loop's conditional king-pressure updates.
// Positive hit counts add the same weight; zero hits contribute zero.
const [ma,mb]=block(evaluation,'evaluateMobility');
let mobility=evaluation.slice(ma,mb),hitBranches=0;
mobility=mobility.replace(/d\.if_\(d\.gt\(d\.get\('hits'\), d\.i32\(0\)\), \[\n\s*d\.set\('([wb]AtkCnt)', d\.add\(d\.get\('\1'\), d\.i32\(1\)\)\),\n\s*d\.set\('([wb]AtkWt)', d\.add\(d\.get\('\2'\), d\.add\(d\.i32\((\d+)\), d\.mul\(d\.get\('hits'\), d\.i32\((\d+)\)\)\)\)\)\n\s*\]\)/g,(_,cnt,wt,c,k)=>{
  hitBranches++;
  return "d.set('"+cnt+"',d.add(d.get('"+cnt+"'),d.gt(d.get('hits'),d.i32(0)))),\n        d.set('"+wt+"',d.add(d.get('"+wt+"'),d.add(d.mul(d.get('hits'),d.i32("+k+")),d.mul(d.gt(d.get('hits'),d.i32(0)),d.i32("+c+")))))";
});
if(hitBranches!==8)throw Error('Expected eight mobility pressure branches, got '+hitBranches);
// Evaluate knight outpost geometry as a single bitboard membership test.
// Pawn attack and enemy pawn threat requirements are unchanged.
for(const side of ['w','b']){
  const rankStart=side==='w'?3:2;
  let mask=0n;
  for(let rank=rankStart;rank<=rankStart+2;rank++)for(let file=1;file<=6;file++)mask|=1n<<BigInt(rank*8+file);
  const start=mobility.indexOf("      // "+(side==='w'?'White':'Black')+" knights");
  const end=mobility.indexOf("      // "+(side==='w'?'White':'Black')+" bishops",start);
  if(start<0||end<start)throw Error('Missing knight loops');
  let body=mobility.slice(start,end);
  const old="d.and(d.and(d.ge(d.get('r'), d.i32("+rankStart+")), d.le(d.get('r'), d.i32("+(rankStart+2)+"))),\n          d.and(d.ge(d.get('f'), d.i32(1)), d.le(d.get('f'), d.i32(6))))";
  body=replace(body,old,"d.i64_ne(d.i64_and(d.bit64(d.get('sq')),d.i64("+mask+"n)),d.i64(0n))");
  mobility=mobility.slice(0,start)+body+mobility.slice(end);
}
// Replace the three-iteration open-file king-danger loop by direct
// tests of the three packed file counts. Off-board neighbors contribute
// nothing, and every nonempty nibble retains the original result.
for(const [side,king,files] of [['w','bk','bFiles'],['b','wk','wFiles']]){
  const start=mobility.indexOf("      d.set('kf', d.and(d.gget('"+king+"'), d.i32(7))),",mobility.indexOf('// King safety danger evaluation'));
  const stop=mobility.indexOf("      d.set('danger', d.min32",start);
  if(start<0||stop<=start)throw Error('Missing king danger loop '+side);
  const emptyFile=f=>"d.eqz(d.and(d.shru(d.get('"+files+"'),d.shl("+f+",d.i32(2))),d.i32(15)))";
  const k="d.get('kf')";
  const center=emptyFile(k),left=emptyFile("d.sub("+k+",d.i32(1))"),right=emptyFile("d.add("+k+",d.i32(1))");
  const bonus="d.add(d.mul(d.i32(12),"+center+"),d.mul(d.i32(8),d.add(d.and(d.gt("+k+",d.i32(0)),"+left+"),d.and(d.lt("+k+",d.i32(7)),"+right+"))))";
  mobility=mobility.slice(0,start)+"      d.set('kf',d.and(d.gget('"+king+"'),d.i32(7))),\n      d.set('"+side+"AtkWt',d.add(d.get('"+side+"AtkWt'),"+bonus+")),\n"+mobility.slice(stop);
}
for(let k=0;k<8;k++)for(let occupied=0;occupied<256;occupied++){
  let ref=0;
  for(let offset=-1;offset<=1;offset++)if(k+offset>=0&&k+offset<8&&!(occupied&(1<<(k+offset))))ref+=offset===0?12:8;
  const fast=12*Number(!(occupied&(1<<k)))+8*(Number(k>0&&!(occupied&(1<<(k-1))))+Number(k<7&&!(occupied&(1<<(k+1)))));
  if(ref!==fast)throw Error('King-danger arithmetic mismatch');
}
// When a side has no queen, its accumulated king-zone pressure is
// never used by the original evaluator. Bypass the hit calculation
// and pressure updates, but retain all mobility and positional scores.
let pressureGuards=0;
mobility=mobility.replace(/(\s*)d\.set\('hits', d\.popcnt64\(d\.i64_and\(d\.get\('att'\), d\.get\('([wb])KZone'\)\)\)\),\n\s*d\.set\('\2AtkCnt',d\.add\(d\.get\('\2AtkCnt'\),d\.gt\(d\.get\('hits'\),d\.i32\(0\)\)\)\),\n\s*d\.set\('\2AtkWt',d\.add\(d\.get\('\2AtkWt'\),d\.add\(d\.mul\(d\.get\('hits'\),d\.i32\(\d+\)\),d\.mul\(d\.gt\(d\.get\('hits'\),d\.i32\(0\)\),d\.i32\(\d+\)\)\)\)\)/g,(all,indent,side)=>{
  pressureGuards++;
  return indent+"d.if_(d.ge(d.get('"+side+"QueenSq'),d.i32(0)),["+all.trim()+"])";
});
if(pressureGuards!==8)throw Error('Expected eight queenless pressure guards, got '+pressureGuards);
evaluation=evaluation.slice(0,ma)+mobility+evaluation.slice(mb);
// Move floating-point trade discipline onto integer arithmetic.
// Only exact half ties require the original floating-point path,
// since the old intermediate rounding can differ at those boundaries.
const [ea,eb]=block(evaluation,'evaluateMiss');
let eBody=evaluation.slice(ea,eb);
let tradeConversions=0;
for(const [factor,coef] of [[2.6,26],[2.8,28]]){
  const raw=factor===2.6?"d.get('rawDiff')":"d.neg(d.get('rawDiff'))";
  const scale="d.f64_min(d.f64(2.2), d.f64_div(d.f64_from_i32(d.sub("+raw+", d.i32(60))), d.f64(180)))";
  const original="d.set('scaleF', "+scale+"),\n"+(factor===2.6?"      ":"        ")+"d.set('adj', mathRoundF64ToI32(d.f64_mul(d.f64_mul(d.f64_from_i32(d.get('tradedPhase')), d.get('scaleF')), d.f64("+factor+")))),";
  const num="d.mul(d.mul(d.get('tradedPhase'),d.min32(d.i32(396),d.sub("+raw+",d.i32(60)))),d.i32("+coef+"))";
  // The existing adj local safely holds the small positive numerator.
  const repl="d.set('adj',"+num+"),\n      d.if_(d.eq(d.rem(d.get('adj'),d.i32(1800)),d.i32(900)),[\n"+original.slice(0,-1)+"\n      ],[d.set('adj',d.div(d.add(d.get('adj'),d.i32(900)),d.i32(1800)))]),";
  if(eBody.includes(original)){eBody=eBody.replace(original,repl);tradeConversions++;}
}
if(tradeConversions!==2)throw Error('Expected both trade arithmetic conversions');
// Exhaustive check for the non-tie integer arithmetic across material
// differences and all possible traded phases (values cap at 396).
for(let raw=120;raw<=1000;raw++)for(let phase=0;phase<=24;phase++)for(const [factor,coef] of [[2.6,26],[2.8,28]]){
  const n=phase*Math.min(396,raw-60)*coef;
  if(n%1800!==900&&Math.round(phase*Math.min(2.2,(raw-60)/180)*factor)!==Math.floor((n+900)/1800))throw Error('Trade arithmetic mismatch');
}
evaluation=evaluation.slice(0,ea)+eBody+evaluation.slice(eb);
console.log('ULTRA_MOBILITY_OPTIMIZATIONS',JSON.stringify({hitBranches,knightOutpostMasks:2}));
console.log('ULTRA_EVAL_OPTIMIZATIONS',JSON.stringify({openingBranches:converted,skipHomeMetadata:true,deferMopupPawnAttacks:true}));
// Co-locate the undo record for each ply. The former arrays require
// separate cache lines for every saved field. Preserve every width,
// value and conditional write, including special and null moves.
const undoOffsets={undoHash:0,undoPawnHash:8,undoState:16,undoHalf:20,undoMg:24,undoEg:28,undoPhases:32,undoWRaw:36,undoBRaw:40,undoNullPly:44,undoCap:48};
// 0x6d000..0x6dfff is outside the 0x64000..0x6bfff king cache
// and below the 0x80000 pawn cache. Each 64-byte record is aligned.
const undoPtr="d.addNoWrap(d.i32(0x6d000),d.shl(d.get('ply'),d.i32(6)))";
let undoLoads=0,undoStores=0;
movegen=movegen.replace(/h\.ld(8s|32|64)A\(M\.(undo\w+), d\.get\('ply'\)\)/g,(_,width,field)=>{
  if(undoOffsets[field]===undefined)throw Error('Unknown undo field '+field);
  undoLoads++;
  return "d.ld"+width+"("+undoPtr+","+undoOffsets[field]+")";
});
const storePattern=/h\.st(8|32|64)A\(M\.(undo\w+), d\.get\('ply'\), /g;
let rebuilt='',cursor=0,m;
while((m=storePattern.exec(movegen))){
  if(undoOffsets[m[2]]===undefined)throw Error('Unknown undo store '+m[2]);
  const start=storePattern.lastIndex;
  let end=start,depth=1;
  for(;end<movegen.length;end++){
    if(movegen[end]==='(')depth++;
    if(movegen[end]===')'&&--depth===0)break;
  }
  if(depth!==0)throw Error('Unbalanced undo store');
  rebuilt+=movegen.slice(cursor,m.index)+"d.st"+m[1]+"("+undoPtr+","+movegen.slice(start,end)+","+undoOffsets[m[2]]+")";
  cursor=end+1;
  storePattern.lastIndex=cursor;
  undoStores++;
}
movegen=rebuilt+movegen.slice(cursor);
if(undoLoads!==15||undoStores<17||/h\.(ld|st)\w+A\(M\.undo/.test(movegen))throw Error('Incomplete packed undo conversion '+undoLoads+'/'+undoStores);
console.log('ULTRA_UNDO_LAYOUT',JSON.stringify({undoLoads,undoStores,recordBytes:64}));
evaluation=require('./wasm_ultra_pins.cjs').streamlinePins(evaluation,block);
search=require('./wasm_ultra_root_order.cjs').applyRootOrdering(search,block);
search=require('./wasm_ultra_qfilter.cjs').fastCaptureFilter(search,block);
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
