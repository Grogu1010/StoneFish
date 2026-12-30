const assert=require('node:assert/strict')
const {discover,hits}=require('./search.cjs')
const g=(outcome,...trace)=>({side:'white',outcome,trace})
const protected=g('white',{a:0,b:1},{a:1,b:0})
for(let attempt=0;attempt<30;attempt++){
 const targets=[g('draw',{a:1,b:1}),g('black',{a:-1,b:0})]
 const m=discover([protected,...targets],attempt)
 assert.equal(m.rules.length,2)
 assert.equal(m.rules[0].length,2)
 assert.equal(m.rules[1].length,1)
 for(const f of protected.trace)assert(!m.rules.some(r=>hits(f,r)))
 for(const t of targets)assert(m.rules.some(r=>hits(t.trace[0],r)))
 assert.equal(discover([protected,g('draw',...protected.trace)],attempt).rules.length,0)
}
console.log('Rule tests passed')
