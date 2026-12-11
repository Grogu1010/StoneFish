'use strict';
// A disjoint development screen. Never import or consume the final holdout.
const assert=require('node:assert/strict');
const {games}=require('./v6_2_zero_100.cjs');
const pairs=[...new Set(games.map(g=>g.opening))].map(o=>games.filter(g=>g.opening===o));
assert.ok(pairs.every(p=>p.length===2&&p[0].zeroSide===-p[1].zeroSide));
const eligible=pairs.filter((_,i)=>i%4!==3);
const pick=(pool,n)=>Array.from({length:n},(_,i)=>pool[Math.floor((i+0.5)*pool.length/n)]);
const primary=pick(eligible,8);
const unused=eligible.filter(p=>!primary.includes(p));
const secondary=pick(unused,8);
assert.equal(new Set(secondary.flat().map(g=>g.id)).size,16);
assert.ok(secondary.every(p=>!primary.includes(p)));
function ids(shard=null){
 if(shard===null)return secondary.flat().map(g=>g.id);
 assert.ok(Number.isInteger(shard)&&shard>=0&&shard<4);
 return secondary.filter((_,i)=>i%4===shard).flat().map(g=>g.id);
}
if(require.main===module)console.log(ids(process.argv[2]===undefined?null:Number(process.argv[2])).join(' '));
module.exports={ids,primary:primary.flat().map(g=>g.id),secondary:ids()};
