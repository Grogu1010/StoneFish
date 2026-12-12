'use strict';
// Low-pawn trade incentive: not a draw rule or a tablebase.
const fs=require('node:fs'),assert=require('node:assert/strict');
const file=require('node:path').join(__dirname,'wasm_v64_eval.cjs');
let s=fs.readFileSync(file,'utf8');
function once(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
const anchor="  b.addFunc('evaluateMiss',";
once(anchor,`  b.addFunc('reserveTradeBonus', [['adj',T_I32],['winner',T_I32]], T_I32,
    [['n',T_I32]],()=>d.seq(
      d.if_(d.gt(d.gget('incPhase'),d.i32(8)),[d.ret(d.get('adj'))]),
      d.if_(d.eqz(d.ifVal(d.eq(d.get('winner'),d.i32(1)),T_I32,d.gget('incBPhase'),d.gget('incWPhase'))),[d.ret(d.get('adj'))]),
      d.set('n',d.popcnt64(d.ifVal(d.eq(d.get('winner'),d.i32(1)),T_I64,d.gget('wPawns'),d.gget('bPawns')))),
      d.if_(d.ge(d.get('n'),d.i32(3)),[d.ret(d.get('adj'))]),
      d.div(d.mul(d.get('adj'),d.get('n')),d.i32(4))
    ),false,{inline:true});
`+anchor);
for(const [name,sign,color] of [['mg','add',1],['mg','sub',-1],['lazyMg','add',1],['lazyMg','sub',-1]]){
 const a="d.set('"+name+"', d."+sign+"(d.get('"+name+"'), d.get('adj'))),";
 // Restrict replacement to the trade-discipline block, not other adjustments.
 const i=s.indexOf(name==='mg'?'// Trade discipline (integer math matching computeLazyEval)':"d.set('rawDiff', d.sub(d.gget('incWRawMat'), d.gget('incBRawMat'))),");
 assert.ok(i>=0);const z=name==='mg'?s.indexOf('// Opposite-colored bishops endgame scaling',i):s.indexOf("d.set('absEg',",i);
 assert.ok(z>i);let block=s.slice(i,z);
 assert.equal(block.split(a).length,2,a);
 block=block.replace(a,"d.set('adj',d.call('reserveTradeBonus',d.get('adj'),d.i32("+color+"))),\n      "+a);
 s=s.slice(0,i)+block+s.slice(z);
}
fs.writeFileSync(file,s);
