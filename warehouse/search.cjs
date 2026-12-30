'use strict'
const win=g=>g.outcome===g.side
const hits=(f,r)=>r.every(([k,op,v])=>op==='>='?f[k]>=v:f[k]<=v)
function discover(rows,attempt){
  const protectedMoves=rows.filter(win).flatMap(g=>g.trace)
  const unresolved=rows.filter(g=>!win(g)&&g.trace.length)
  const rules=[],wide=[]
  let seed=(attempt+1)*7919
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  for(const g of unresolved){
    if(g.trace.some(f=>rules.some(r=>hits(f,r))))continue
    // Each condition must eliminate at least one remaining protected decision.
    const offset=Math.floor(random()*g.trace.length)
    for(let j=0;j<g.trace.length;j++){
      const anchor=g.trace[(offset+j)%g.trace.length]
      let remaining=protectedMoves, rule=[]
      do{
        let best,merit=0
        for(const [k,v] of Object.entries(anchor)){
          if(!Number.isFinite(v))continue
          let lo=0,hi=0
          for(const f of remaining){if(f[k]<v)lo++;if(f[k]>v)hi++}
          for(const [op,n] of [['>=',lo],['<=',hi]]){
            if(!n&&remaining.length)continue
            const m=(n||1)*(1+random()*(attempt%3)*.25)
            if(m>merit){best=[k,op,v];merit=m}
          }
        }
        if(!best)break
        rule.push(best)
        remaining=remaining.filter(f=>hits(f,[best]))
      }while(remaining.length)
      if(!remaining.length&&rule.length){
        for(let i=rule.length-1;i>=0&&rule.length>1;i--){
          const shorter=rule.filter((_,p)=>p!==i)
          if(!protectedMoves.some(f=>hits(f,shorter)))rule=shorter
        }
        rules.push(rule);wide.push(random()<.5)
        break
      }
    }
  }
  return {rules,wide}
}
module.exports={discover,win,hits}
