'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {ctx,Chess}=require('./plan-match.cjs').rules();
function load(file){
  const ctx={atob,performance,StonefishV7Kernel:fs.readFileSync('native/v7/king.wasm').toString('base64')};
  vm.runInNewContext(fs.readFileSync(file,'utf8'),ctx);
  return ctx.createStonefishV7Engine();
}
const engines=[load(process.argv[2]||'reference/models/dev/v7.js'),load('models/dev/v7.js')];
const sums=[0,0];
for(const [fen,history,slow,id] of require('./plan-slow.json').concat([[new Chess().fen(),[],[]],[new Chess().fen(),['e2e4','e7e5','g1f3','b8c6'],[]]])){
  const g=new Chess();
  if(id)ctx.applyVariedOpening(g,id);
  assert.equal(g.fen(),fen);
  for(const u of history)assert(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}));
  const before=g.fen();
  const result=engines.map((e,i)=>{
    e.stonefishV7ResetSearch();
    const m=e.getStonefishV7Move(g),s=e.SF7_LAST_SEARCH;
    assert.equal(g.fen(),before);assert(g.move(m));g.undo();
    if(i){assert.equal(s.phase,6);assert(s.autonomous&&!('nodeLimit' in s));}
    sums[i]+=s.ms;
    return [m.from+m.to,s.nodes,s.depth,Math.round(s.ms),s.stopReason];
  });
  console.log(JSON.stringify({slow,result}));
}
console.log('Total ms old / strategic',sums,'ratio',sums[1]/sums[0]);
