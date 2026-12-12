'use strict';
// Exact opening evaluator simplification. Group equal-value board tests
// into popcounts over existing piece bitboards. No evaluation change.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_eval.cjs');
let s=fs.readFileSync(p,'utf8');
function patch(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
const mask=squares=>squares.reduce((m,s)=>m|(1n<<BigInt(s)),0n)+'n';
const count=(bb,squares)=>"d.popcnt64(d.i64_and("+bb+",d.i64("+mask(squares)+")))";
for(const [color,sign,knights,bishops] of [['w',1,[1,6],[2,5]],['b',-1,[57,62],[58,61]]]){
 const a="    d.set('"+color+"MinorsHome', d.add(d.add(d.eq(h.getBoard(d.i32("+knights[0]+")), d.i32("+(2*sign)+")), d.eq(h.getBoard(d.i32("+knights[1]+")), d.i32("+(2*sign)+"))),\n      d.add(d.eq(h.getBoard(d.i32("+bishops[0]+")), d.i32("+(3*sign)+")), d.eq(h.getBoard(d.i32("+bishops[1]+")), d.i32("+(3*sign)+"))))),";
 patch(a,"    d.set('"+color+"MinorsHome',d.ifVal(d.ge(d.get('phase'),d.i32(12)),T_I32,d.add("+count("d.gget('"+color+"Knights')",knights)+","+count("d.gget('"+color+"Bishops')",bishops)+"),d.i32(0))),");
}
const a=s.indexOf("      d.if_(d.eq(h.getBoard(d.i32(18)), d.i32(2))"),z=s.indexOf("      d.if_(d.and(d.ge(d.get('wQueenSq')",a);assert.ok(a>=0&&z>a);
const term=(sqW,sqB,kind,value)=>"      d.set('mg',d.add(d.get('mg'),d.mul(d.i32("+value+"),d.sub("+count("d.gget('w"+kind+"')",sqW)+","+count("d.gget('b"+kind+"')",sqB)+")))),\n";
s=s.slice(0,a)+term([18,21],[42,45],"Knights",16)+term([26,29],[34,37],"Bishops",18)+"\n"+s.slice(z);
const c=s.indexOf("      d.if_(d.eq(h.getBoard(d.i32(27)), d.i32(1))"),e=s.indexOf("      d.if_(d.and(d.eqz(d.and(d.gget('castling')",c);assert.ok(c>=0&&e>c);
const pc=(name,sq)=>count("d.get('"+name+"')",sq);
const center=term([27,28],[35,36],"Pawns",18)+
"      d.set('mg',d.add(d.get('mg'),d.mul(d.i32(5),d.sub("+pc("wPawnAtk",[27,28])+","+pc("bPawnAtk",[35,36])+")))),\n"+
"      d.set('mg',d.add(d.get('mg'),d.mul(d.i32(7),d.sub("+pc("wPawnAtk",[35,36])+","+pc("bPawnAtk",[27,28])+")))),\n\n";
s=s.slice(0,c)+center+s.slice(e);
fs.writeFileSync(p,s);
