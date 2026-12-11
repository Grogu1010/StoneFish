'use strict';
// Exact shortcut for single aligned sliding attacker. The square pair
// already passed the diagonal/orthogonal alignment mask. An unobstructed
// between mask is equivalent to the magic ray reaching that attacker.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_movegen.cjs');
let s=fs.readFileSync(p,'utf8');
const start=s.indexOf("  b.addFunc('isSquareAttacked'"),end=s.indexOf('  // In check,',start);
if(start<0||end<0)throw Error('Missing attack function');
let f=s.slice(start,end);
for(const [name,magic] of [['diagSliders','bishopAttacks'],['orthSliders','rookAttacks']]){
 const anchor="d.i64_ne(d.i64_and(d.call('"+magic+"', d.get('sq'), d.get('allOcc')), d.get('"+name+"')), d.i64(0n))";
 if(f.split(anchor).length!==2)throw Error('Attack shortcut anchor '+name);
 const single="d.i64_eqz(d.i64_and(d.get('"+name+"'),d.i64_sub(d.get('"+name+"'),d.i64(1n))))";
 const between="h.ld64A(M.BETWEEN_BB,d.or(d.shl(d.get('sq'),d.i32(6)),d.ctz64(d.get('"+name+"'))))";
 f=f.replace(anchor,"d.ifVal("+single+",T_I32,d.i64_eqz(d.i64_and(d.get('allOcc'),"+between+")),"+anchor+")");
}
s=s.slice(0,start)+f+s.slice(end);
fs.writeFileSync(p,s);
