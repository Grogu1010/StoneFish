'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),run=require('node:child_process').execFileSync;
const base=fs.readFileSync('field/2.js','utf8');
const token=base.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
fs.writeFileSync('base.wasm',Buffer.from(token,'base64'));
run('wasm2wat',['base.wasm','-o','base.wat']);
const wat=fs.readFileSync('base.wat','utf8');
function edit(s,n,fn){
 const a=s.indexOf('  (func (;'+n+';)'),b=s.indexOf('  (func (;'+(n+1)+';)');
 assert(a>=0&&b>a);
 const p=s.slice(a,b).replace(/;;[^\n]*/g,'').replace(/\s+/g,' ');
 const q=fn(p);
 assert.notEqual(q,p);
 return s.slice(0,a)+'  '+q.trim()+'\n'+s.slice(b);
}
function binary(w,opt){
 fs.writeFileSync('trial.wat',w);
 run('wat2wasm',['trial.wat','-o','trial.wasm']);
 if(opt)run('wasm-opt',['trial.wasm','--all-features','-O3','-o','opt.wasm']);
 const buf=fs.readFileSync(opt?'opt.wasm':'trial.wasm');
 assert(WebAssembly.validate(buf));return base.replace(token,buf.toString('base64'));
}

function replace(p,a,b){assert.equal(p.split(a).length,2,a);return p.replace(a,b)}
function bounds(w){
 return edit(w,32,p=>{
  // A full-window completed tactical search can produce an interior value.
  // Never replace a matching entry of higher depth or cache lazy bounds as exact.
  const end='end local.get 0)';
  assert(p.trimEnd().endsWith(end));
  const at=p.lastIndexOf(end);
  return p.slice(0,at)+'end '+[
   'local.get 18 local.get 14 i32.eqz i32.and global.get 15 i32.eqz i32.and',
   'local.get 1 local.get 21 i32.gt_s i32.and local.get 1 local.get 8 i32.lt_s i32.and',
   'local.get 1 i32.const -29000 i32.gt_s i32.and local.get 1 i32.const 29000 i32.lt_s i32.and',
   'local.get 15 i32.eqz local.get 20 i32.extend8_s local.get 16 i32.le_s i32.or i32.and',
   'if local.get 19 local.get 16 local.get 1 local.get 9 local.get 2 i32.const 1',
   'i32.const 32767 local.get 7 local.get 13 select call 27 end local.get 0)'
  ].join(' ');
 });
}
function soft(w){
 return edit(w,32,p=>replace(p,'call 27 end local.get 8 return end local.get 1 local.get 4 i32.lt_s',
  'call 27 end local.get 4 return end local.get 1 local.get 4 i32.lt_s'));
}
function protect(w){
 return edit(w,34,p=>{
  // A weak history count alone should not discard a plausible late quiet
  // near the principal line. Scale extra pruning by accumulated evidence.
  const a='local.tee 12 i32.const 2 i32.add local.get 12 local.get 8 i32.const 8 i32.ge_s';
  p=replace(p,a,'local.tee 12 i32.const 2 i32.const 1 local.get 13 i32.const -2048 i32.lt_s select i32.add local.get 12 local.get 8 i32.const 8 i32.ge_s');
  const start='end end local.set 10 end i32.const 0 local.get 8 i32.const 1 i32.sub local.tee 18 local.get 10 i32.sub';
  return replace(p,start,'end end local.set 10 end '+
   'local.get 16 local.get 15 i32.const 4 i32.le_s i32.and local.get 10 i32.const 1 i32.gt_s i32.and if local.get 10 i32.const 1 i32.sub local.set 10 end '+
   'i32.const 0 local.get 8 i32.const 1 i32.sub local.tee 18 local.get 10 i32.sub');
 });
}
function exchange(w){
 return edit(w,34,p=>{
  // Check an apparently losing capture one more time when it recaptures
  // on the opponent's last destination at a principal node.
  p=replace(p,'i64) local.get 0 i32.const 0 i32.le_s if local.get 1 local.get 2 local.get 3 i32.const 7 call 32','i64) (local $replyTo i32) local.get 5 local.set $replyTo local.get 0 i32.const 0 i32.le_s if local.get 1 local.get 2 local.get 3 i32.const 7 call 32');
  const a='i32.load offset=131072 i32.const -50000 i32.const 40 i32.const 95 local.get 8';
  return replace(p,a,'i32.load offset=131072 i32.const -50600 i32.const -50000 local.get 16 local.get $replyTo i32.eqz i32.eqz i32.and local.get $replyTo local.get 0 i32.xor i32.const 4032 i32.and i32.eqz i32.and select i32.const 40 i32.const 95 local.get 8');
 });
}
const configurations=[
 ['Ledger',bounds(wat)],['Margin',soft(bounds(wat))],
 ['Shield',protect(wat)],['Return',exchange(protect(soft(bounds(wat))))]
];
const {build,fens}=require('./bench.cjs');
const models=[];
const original=build(base);
const target=fens.slice(0,80).map(f=>original.engine.stonefishV67EvaluateRaw(new original.Chess(f)));
for(const [name,w] of configurations){
 const id=models.length+1;
 // A conservative common pace keeps the strength tests within reach of 3x.
 let code=replace(binary(w,false),'const pace=riskFactor*','const pace=(natural && !critical && !race && !rootInCheck ? 0.94 : 1)*riskFactor*');
 const {engine:e,Chess}=build(code);
 let depth=0,nodes=0;
 for(let i=0;i<80;i++){
  const g=new Chess(fens[i]);
  assert.equal(e.stonefishV67EvaluateRaw(g),target[i]);
  if(i%4)continue;
  const fen=g.fen(),m=e.getStonefishV67Move(g,{nodes:131072});
  assert.equal(g.fen(),fen);assert(g.move(m));depth+=e.SF67_LAST_SEARCH.fullRootDepth;nodes+=e.SF67_LAST_SEARCH.nodes;
 }
 const mate=new Chess('7k/5Q2/6K1/8/8/8/3P4/2B5 w - - 0 1');
 assert(mate.move(e.getStonefishV67Move(mate,{nodes:131072})));assert(mate.in_checkmate());
 const fresh=new Chess();assert(fresh.move(e.getStonefishV67Move(fresh)));
 const hash=require('node:crypto').createHash('sha256').update(code).digest('hex');
 models.push({id,name,hash,meanDepth:depth/20,nodes});
 fs.writeFileSync('field/'+id+'.js',code);
 console.log('Verified',JSON.stringify(models.at(-1)));
}
assert.equal(new Set(models.map(x=>x.hash)).size,4);
fs.writeFileSync('field/models.json',JSON.stringify(models));
