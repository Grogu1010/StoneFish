'use strict';
// Rank root alternatives using the last completed iteration, without
// changing the legal root set or the maximum search depth.
function applyRootOrdering(search,block){
  const [a,b]=block(search,'searchDepth');
  let s=search.slice(a,b);
  const add=(old,next)=>{if(!s.includes(old))throw Error('Missing root-order anchor '+old.slice(0,80));s=s.replace(old,next);};
  add("['rootInCheck', T_I32]","['rootInCheck', T_I32], ['rankJ',T_I32], ['rankScore',T_I32], ['rankMove',T_I32]");
  add("        d.brIfL('sdDone', d.gget('abortSearch')),","        d.brIfL('sdDone', d.gget('abortSearch')),\n        h.st32A(M.rootScoreBuf,d.get('i'),d.get('sc')),");
  const start=s.indexOf('    // Promote best move to index 0');
  const end=s.indexOf("    d.gget('abortSearch')",start);
  if(start<0||end<=start)throw Error('Missing completed-root ordering');
  s=s.slice(0,start)+`    // Reduced-search bounds are ordering hints, not exact scores.
    d.if_(d.and(d.eqz(d.gget('abortSearch')),d.and(d.gt(d.get('bestSc'),d.get('alpha')),d.lt(d.get('bestSc'),d.get('beta')))),[
      d.for_('ri',d.i32(1),d.lt(d.get('ri'),d.get('rLen')),d.add(d.get('ri'),d.i32(1)),
        d.set('rankMove',h.ld32A(M.rootMoveBuf,d.get('ri'))),
        d.set('rankScore',h.ld32A(M.rootScoreBuf,d.get('ri'))),
        d.set('rankJ',d.sub(d.get('ri'),d.i32(1))),
        d.while_(d.ifVal(d.ge(d.get('rankJ'),d.i32(0)),T_I32,d.lt(h.ld32A(M.rootScoreBuf,d.get('rankJ')),d.get('rankScore')),d.i32(0)),
          h.st32A(M.rootMoveBuf,d.add(d.get('rankJ'),d.i32(1)),h.ld32A(M.rootMoveBuf,d.get('rankJ'))),
          h.st32A(M.rootScoreBuf,d.add(d.get('rankJ'),d.i32(1)),h.ld32A(M.rootScoreBuf,d.get('rankJ'))),
          d.set('rankJ',d.sub(d.get('rankJ'),d.i32(1)))
        ),
        h.st32A(M.rootMoveBuf,d.add(d.get('rankJ'),d.i32(1)),d.get('rankMove')),
        h.st32A(M.rootScoreBuf,d.add(d.get('rankJ'),d.i32(1)),d.get('rankScore'))
      )
    ]),
`+s.slice(end);
  return search.slice(0,a)+s+search.slice(b);
}
module.exports={applyRootOrdering};
