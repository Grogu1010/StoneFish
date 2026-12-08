'use strict';
// Combine pin geometry and piece identity up front, preserving the
// original ascending attacker order and shared pinned-piece deduplication.
function streamlinePins(evaluation,block){
  const [a,b]=block(evaluation,'evaluatePins');
  let s=evaluation.slice(a,b);
  function swap(old,next){if(!s.includes(old))throw Error('Missing pin anchor '+old.slice(0,80));s=s.replace(old,next);}
  for(const side of ['w','b']){
    const enemy=side==='w'?'b':'w';
    const king=side==='w'?'wkf0':'bkf0',queen=side+'QueenSq';
    const eligible=square=>"d.i64_or(d.i64_and(h.ld64A(M.DIAG_MASK,d.get('"+square+"')),d.i64_or(d.gget('"+enemy+"Bishops'),d.gget('"+enemy+"Queens'))),d.i64_and(h.ld64A(M.ORTH_MASK,d.get('"+square+"')),d.i64_or(d.gget('"+enemy+"Rooks'),d.gget('"+enemy+"Queens'))))";
    swap("d.set('kingRay', h.ld64A(M.QUEEN_MASK, d.get('"+king+"')))","d.set('kingRay',"+eligible(king)+")");
    swap("h.ld64A(M.QUEEN_MASK, d.get('"+queen+"')), d.i64(0n)))",eligible(queen)+", d.i64(0n)))");
  }
  let candidates=0;
  s=s.replace(/^\s*d\.set\('candidates',.*\),$/gm,()=>{candidates++;return "    d.set('candidates',d.i64_and(d.i64_or(d.get('kingRay'),d.get('queenRay')),d.get('available'))),";});
  if(candidates!==2)throw Error('Expected two pin candidate masks');
  function unwrap(header){
    const start=s.indexOf(header);
    if(start<0)throw Error('Missing pin conditional');
    const open=start+header.length-1;
    if(s[open]!=='[')throw Error('Invalid conditional header');
    let depth=1,end=open+1;
    for(;end<s.length;end++){
      if(s[end]==='[')depth++;
      if(s[end]===']'&&--depth===0)break;
    }
    if(depth!==0||s[end+1]!==')')throw Error('Unbalanced pin conditional');
    s=s.slice(0,start)+s.slice(open+1,end).trim()+s.slice(end+2);
  }
  const typeHeader="d.if_(d.ge(d.get('pt'), d.i32(3)), [";
  unwrap(typeHeader);unwrap(typeHeader);
  const lineHeader="d.if_(d.or(d.and(d.eq(d.get('pt'), d.i32(5)), d.ne(d.get('lt'), d.i32(0))),\n            d.or(d.and(d.eq(d.get('pt'), d.i32(3)), d.eq(d.get('lt'), d.i32(1))),\n              d.and(d.eq(d.get('pt'), d.i32(4)), d.eq(d.get('lt'), d.i32(2))))), [";
  for(let i=0;i<4;i++)unwrap(lineHeader);
  s=s.replace(/^\s*d\.set\('pt',.*\),\n/gm,'').replace(/^\s*d\.set\('lt',.*\),\n/gm,'');
  if(/d\.get\('(pt|lt)'\)/.test(s))throw Error('Unused identity/geometry checks remain');
  return evaluation.slice(0,a)+s+evaluation.slice(b);
}
module.exports={streamlinePins};
