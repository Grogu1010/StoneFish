'use strict'
const assert=require('node:assert/strict')
const {hard}=require('../native/v7/rule-policy.cjs')
function choose(values,blocked,score=100){
  const roots=values.map((_,i)=>i+1)
  return hard({game:{fastMoves:()=>roots},roots,rows:roots.map(word=>({word,plan:{m:word}})),best:1,score,depth:8,
    probe:(i,d)=>{assert.equal(d,7);return values[i]}},
    {rules:[[['blocked','>=',1]]]},(_,m)=>({f:{blocked:+blocked.includes(m)}}))
}
assert.equal(choose([100,90,80,85],[1,2]).word,4)
assert.equal(choose([100,-134],[1]).word,2)
assert.equal(choose([100,-135],[1]).changed,false)
assert.equal(choose([100,80],[1,2]).changed,false)
assert.equal(choose([100],[1]).changed,false)
assert.equal(choose([-600,-610],[1],-600).word,2)
assert.equal(choose([-28900,-29001],[1],-28900).changed,false)
assert.equal(choose([100,88,88],[1]).word,2)
console.log('Hard rule tests passed')
