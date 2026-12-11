'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict'),os=require('node:os'),{execFileSync}=require('node:child_process'),{performance}=require('node:perf_hooks');
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
Object.assign(process.env,{STONEFISH_V64_CHECK_CACHE:'1',STONEFISH_V64_TYPED_PINS:'1',STONEFISH_V65_DIRECT_ROOT:'1',STONEFISH_V65_PV_IIR:'1',STONEFISH_V64_TT_POLICY:'depth-age',STONEFISH_V64_TT_MIB:'4',STONEFISH_V64_EVAL_MIB:'2',STONEFISH_V65_EVAL_2WAY:'1'});
const {WasmModuleBuilder}=require('./wasm_dsl.cjs');
const {MEM_PAGES,addGlobals}=require('./wasm_v64_layout.cjs');
const {addMovegenFuncs}=require('./wasm_v64_movegen.cjs'),{addEvalFuncs}=require('./wasm_v64_eval.cjs'),{addSearchFuncs}=require('./wasm_v64_search.cjs');
const {T_F64}=require('./wasm_dsl.cjs');
const {addFullController,wrapModel}=require('./wasm_v65_full_controller.cjs');
const source=read('models/v6_5.js');
const variant=process.argv[2]||'fused-cache';
if(!['fused-cache','packed-tables','both','packed-undo','branchless-eval','binary-insert'].includes(variant))throw Error('Unknown speed variant');
function build(candidate){
 const full=true;
 Object.assign(process.env,{
  STONEFISH_FULLWASM_FUSED_CACHE:candidate&&['fused-cache','both'].includes(variant)?'1':'0',
  STONEFISH_V64_PACKED_PST:candidate&&['packed-tables','both'].includes(variant)?'1':'0',
  STONEFISH_V64_PACKED_PAWN:candidate&&['packed-tables','both'].includes(variant)?'1':'0',
  STONEFISH_FULLWASM_PACKED_UNDO:candidate&&variant==='packed-undo'?'1':'0',
  STONEFISH_FULLWASM_BRANCHLESS_EVAL:candidate&&variant==='branchless-eval'?'1':'0',
  STONEFISH_FULLWASM_BINARY_INSERT:candidate&&variant==='binary-insert'?'1':'0'
 });
 const b=new WasmModuleBuilder(MEM_PAGES);
 if(full)b.addImport('hostNow','env','now',[],T_F64);
 addGlobals(b);addMovegenFuncs(b);const flags={correction:true,singular:true,space:true};addEvalFuncs(b,flags);addSearchFuncs(b,true,flags);
 if(full)addFullController(b,source);
 let bytes=b.build();
 if(process.env.WASM_OPT){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'fullwasm-'));
  try{const a=path.join(temp,'in.wasm'),z=path.join(temp,'out.wasm');fs.writeFileSync(a,bytes);execFileSync(process.env.WASM_OPT,['--enable-simd','--enable-bulk-memory','-O4',a,'-o',z]);bytes=fs.readFileSync(z);}
  finally{fs.rmSync(temp,{recursive:true,force:true});}
 }
 assert.ok(WebAssembly.validate(bytes));
 const imports=WebAssembly.Module.imports(new WebAssembly.Module(bytes));
 assert.deepEqual(imports,full?[{module:'env',name:'now',kind:'function'}]:[]);
 console.log(JSON.stringify({type:'build',variant,candidate,full,bytes:bytes.length,imports}));
 return wrapModel(source,bytes,full);
}
const a=build(false),b=build(true);
const baseFiles=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js'];
function context(model,clock){
 const c=vm.createContext({console,performance:clock,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext(baseFiles.map(read).join('\n;\n')+'\n;'+model+'\n;globalThis.Chess=Chess;',c);
 return c;
}
const fens=[
 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
 'rnbqkbnr/ppp2ppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3',
 '8/4P3/8/8/8/8/7k/4K3 w - - 0 1',
 '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
 '4k3/5pp1/8/3R4/8/4K3/5PP1/3r4 w - - 0 1',
 '8/8/4k3/2p5/2P1K3/8/8/8 w - - 0 1',
 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10'
];
function play(c,fen,opts){
 c.stonefishV65ResetSearch();const g=new c.Chess(fen),before=g.fen(),t=performance.now();
 const move=opts===undefined?c.getStonefishV65Move(g):c.getStonefishV65Move(g,opts);
 const ms=performance.now()-t;
 assert.equal(g.fen(),before);assert.ok(move&&g.move(move),'Illegal move '+fen);
 const stats=JSON.parse(JSON.stringify(c.SF65_LAST_SEARCH));delete stats.ms;
 return {move:move.from+move.to+(move.promotion||''),stats,ms};
}
let parity=0;
// Fixed-work and deterministic-clock adaptive are correctness tests only.
// Synthetic clocks are never used in measured natural play.
for(const [name,opts,step] of [['fixed-small',{nodes:16384,depth:8},1],['fixed-large',{nodes:131072,depth:12},1],['adaptive-clock',undefined,70]]){
 const clock=()=>{let n=0;return {now:()=>n+=step};};
 const ca=context(a,clock()),cb=context(b,clock());
 for(const fen of fens){
  const x=play(ca,fen,opts),y=play(cb,fen,opts);
  assert.deepEqual({move:y.move,stats:y.stats},{move:x.move,stats:x.stats},name+' '+fen);parity++;
 }
}
console.log(JSON.stringify({type:'parity',cases:parity}));
// Fixed-work throughput microbenchmark: identical search path, warmed alternating runs.
const fspeed=[context(a,performance),context(b,performance)];
for(let k=0;k<2;k++)for(const fen of fens)play(fspeed[k],fen,{nodes:262144,depth:20});
const fixed=[];
for(let r=0;r<3;r++)for(let i=0;i<fens.length;i++){
 const out=[];for(const k of (r+i)%2?[1,0]:[0,1])out[k]=play(fspeed[k],fens[i],{nodes:524288,depth:24});
 assert.deepEqual(out[0].stats,out[1].stats,'Fixed work mismatch '+i);
 assert.equal(out[0].move,out[1].move);
 fixed.push(out);
}
const total=(k)=>fixed.reduce((s,row)=>s+row[k].ms,0);
console.log(JSON.stringify({type:'fixed-throughput-summary',variant,positions:fixed.length,controlMs:total(0),candidateMs:total(1),speedup:total(0)/total(1)}));
const cs=[context(a,performance),context(b,performance)];
const rows=[];
for(let r=0;r<2;r++)for(let i=0;i<fens.length;i++){
 const out=[];for(const k of (r+i)%2?[1,0]:[0,1])out[k]=play(cs[k],fens[i]);
 const row={type:'natural-position',repeat:r,fen:fens[i],control:out[0],fullwasm:out[1]};rows.push(row);console.log(JSON.stringify(row));
}
const sum=(k,f)=>rows.reduce((s,x)=>s+f(x[k]),0);
console.log(JSON.stringify({type:'natural-position-summary',variant,positions:rows.length,controlMeanMs:sum('control',x=>x.ms)/rows.length,fullWasmMeanMs:sum('fullwasm',x=>x.ms)/rows.length,speedup:sum('control',x=>x.ms)/sum('fullwasm',x=>x.ms),controlNodes:sum('control',x=>x.stats.nodes),fullWasmNodes:sum('fullwasm',x=>x.stats.nodes),agreement:rows.filter(x=>x.control.move===x.fullwasm.move).length}));
fs.mkdirSync(path.join(root,'fullwasm-artifacts'),{recursive:true});
fs.writeFileSync(path.join(root,'fullwasm-artifacts/control.js'),a);fs.writeFileSync(path.join(root,'fullwasm-artifacts/fullwasm.js'),b);
