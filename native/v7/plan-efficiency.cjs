'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {ctx,Chess}=require('./plan-match.cjs').rules();
const planners=[process.argv[2]||'native/v7/old.cjs','native/v7/planner.cjs'].map(file=>
  vm.runInNewContext(fs.readFileSync(file,'utf8')+';Planner'));
const games=[new Chess()];
for(const [fen,line,,id] of require('./plan-slow.json')){
  const g=new Chess();
  if(id)ctx.applyVariedOpening(g,id);
  assert.equal(g.fen(),fen);
  for(const u of line)assert(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}));
  games.push(g);
}
let ms=[0,0],count=0;
for(let pass=-2;pass<6;pass++)for(const g of games){
  const fen=g.fen();
  let ref;
  for(const i of pass%2?[1,0]:[0,1]){
    const t=performance.now();
    const rows=planners[i].evaluate(g,6);
    if(pass>=0)ms[i]+=performance.now()-t;
    assert.equal(g.fen(),fen);
    const sig=JSON.stringify(rows);
    if(ref!==undefined)assert(sig===ref,'Planner mismatch at '+fen);
    ref=sig;
  }
  if(pass>=0)count++;
}
console.log({count,ms,speedup:ms[0]/ms[1]});
