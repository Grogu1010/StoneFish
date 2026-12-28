'use strict';
const assert=require('node:assert/strict');
const {Chess,ctx}=require('./plan-match.cjs').rules(),e=require('./index.cjs');
const b=require('node:fs').readFileSync(__dirname+'/ak.bin');
const w=new Int16Array(b.buffer,b.byteOffset,b.length/2);
function reference(g){
  let value=0;
  for(let output=0;output<2;output++){
    const black=Number(g.side===-1)^output,flip=black*56;
    const king=g.boardState.indexOf(black?-6:6)^flip;
    const mirror=king%8>=4?7:0;
    const bucket=king>=16?3:king>=8?2:(king^mirror)<2?0:1;
    const bases=[];
    g.boardState.forEach((p,i)=>{
      if(p)bases.push(1024*(768*bucket+64*(Math.abs(p)-1+6*Number((p<0)!==Boolean(black)))+(i^flip^mirror)));
    });
    for(let j=0;j<1024;j++){
      let v=w[3145728+j];
      for(const idx of bases)v+=w[idx+j];
      value+=Math.min(255,Math.max(v,0))**2*w[3146752+output*1024+j];
    }
  }
  return Math.trunc((Math.trunc(value/255)+w[3148800])*400/(255*64))|0;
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
console.log('Ember inference matches independent calculation');
