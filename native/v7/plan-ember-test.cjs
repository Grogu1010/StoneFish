'use strict';
const assert=require('node:assert/strict');
const {Chess,ctx}=require('./plan-match.cjs').rules(),e=require('./index.cjs');
const b=require('node:fs').readFileSync(__dirname+'/ember.bin');
const w=new Int16Array(b.buffer,b.byteOffset,b.length/2);
function reference(g){
  let value=b.readInt32LE(b.length-4);
  for(let output=0;output<2;output++){
    const black=Number(g.side===-1)^output,flip=black*56;
    const king=g.boardState.indexOf(black?-6:6)^flip;
    const bucket=2*Number(king>=32)+Number((king%8)>=4);
    const bases=[];
    g.boardState.forEach((p,i)=>{
      if(p)bases.push(512*(768*bucket+64*(Math.abs(p)-1+6*Number((p<0)!==Boolean(black)))+(i^flip)));
    });
    for(let j=0;j<512;j++){
      let v=w[1572864+j];
      for(const idx of bases)v+=w[idx+j];
      value+=Math.max(v,0)*w[1573376+output*512+j];
    }
  }
  const raw=Math.trunc(value/8192);
  let phase=0,pawns=0;
  for(const p of g.boardState){phase+=[0,0,1,1,2,4,0][Math.abs(p)];pawns+=Number(Math.abs(p)===1);}
  return (raw+Math.trunc(Math.min(350,Math.max(-350,raw))*(32-Math.min(24,phase)-(pawns>>1))/92))|0;
}
for(let i=0;i<80;i++){
  const g=new Chess();
  for(let p=0;p<10;p++){const m=g.fastMoves();if(!m.length)break;g._applyRaw(m[(i*37+p*13)%m.length],false);}
  for(let k=0;k<3;k++){
    assert.equal(e.evaluate(g),reference(g),g.fen());
    const m=g.fastMoves();if(!m.length)break;
    g._applyRaw(m[(i+7*k)%m.length],false);
  }
}
// Force large feature deltas and alternate both perspectives across all
// king regions. Revisit each position after unrelated accumulator updates.
const stress=[
  'r3k2r/pp3ppp/8/8/8/8/PP3PPP/R3K2R w KQkq - 0 1',
  '1K6/5r2/2P5/8/5p2/8/2R5/6k1 b - - 0 1',
  '6K1/3q4/4R3/8/8/8/1p5P/1k6 w - - 0 1',
  '2k5/1p4P1/8/8/8/8/1P5r/R1K5 b - - 0 1'
];
for(const fen of [...stress,...stress.reverse()]){
  const game=new Chess(fen);
  assert.equal(e.evaluate(game),reference(game),fen);
}
console.log('Ember inference matches independent calculation');
