'use strict';
const assert=require('node:assert/strict');
const {Chess,ctx}=require('./plan-match.cjs').rules(),e=require('./index.cjs');
const b=require('node:fs').readFileSync(__dirname+'/ember.bin');
const w=new Int16Array(b.buffer,b.byteOffset,b.length/2);
function routes(g,s){
  const b=g.boardState,q=b.indexOf(s*5),k=b.indexOf(-s*6);
  if(q<0)return 0;
  function rays(start){
    const squares=new Set();
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
      if(!dx&&!dy)continue;
      for(let x=(start&7)+dx,y=(start>>3)+dy;x>=0&&x<8&&y>=0&&y<8;x+=dx,y+=dy){
        squares.add(y*8+x);
        if(b[y*8+x])break;
      }
    }
    return squares;
  }
  const targets=rays(k);
  return Math.min(5,[...rays(q)].filter(i=>targets.has(i)&&b[i]*s<=0&&
    Math.max(Math.abs((k&7)-(i&7)),Math.abs((k>>3)-(i>>3)))>1&&
    !b.some((p,j)=>p===-s&&Math.abs((j&7)-(i&7))===1&&(j>>3)-(i>>3)===s)).length);
}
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
  const result=(raw+Math.trunc(Math.min(350,Math.max(-350,raw))*(32-Math.min(24,phase)-(pawns>>1))/92))|0;
  let adjusted=result;
  if(phase<=10){
    let sum=0;
    g.boardState.forEach((p,i)=>{
      if(Math.abs(p)!==1)return;
      const flip=p>0?0:56, rank=(i^flip)>>3;
      if(rank<4||rank>6)return;
      if(g.boardState.some((q,j)=>((j^flip)>>3)>rank &&
        (q===p && (j&7)===(i&7) || q===-p && Math.abs((j&7)-(i&7))<=1)))return;
      const distance=c=>{
        const sq=g.boardState.indexOf(c*6)^flip;
        return Math.max(Math.abs((sq&7)-(i&7)),7-(sq>>3));
      };
      sum+=p*(rank-3)*(5+Math.max(-3,Math.min(3,distance(-p)-distance(p)))+
        (g.boardState[i+8*p]?0:4));
    });
    adjusted+=Math.trunc(g.side*sum*(11-phase)/9);
  }
  const own=Array.from(g.boardState).flatMap((p,i)=>p===g.side?[i]:[]);
  if(phase<=10&&result<320){
    const reserve=6*Math.min(5,own.length)+10*new Set(own.map(i=>(i&7)<4)).size;
    adjusted+=Math.trunc((reserve-(!own.length&&phase<=4?64:0))*Math.min(200,320-result)/200);
  }
  if(result>=220||phase<3)return adjusted;
  const king=g.boardState.indexOf(-6*g.side);
  let attack=0,cover=0;
  g.boardState.forEach((p,sq)=>{
    if(Math.abs((king&7)-(sq&7))>2||Math.abs((king>>3)-(sq>>3))>2)return;
    if(p*g.side>1)attack++;
    if(p*g.side===-1)cover++;
  });
  let levers=0;
  g.boardState.forEach((p,i)=>{
    if(p!==-g.side||Math.abs((king&7)-(i&7))>2||Math.abs((king>>3)-(i>>3))>2)return;
    if(own.some(j=>Math.abs((i&7)-(j&7))===1 && (i>>3)-(j>>3)===g.side))levers++;
  });
  const pressure=g.boardState.includes(5*g.side)?
    42+14*Math.min(3,attack)+8*Math.max(0,4-cover)+12*levers:0;
  return adjusted+Math.trunc(Math.min(512,220-result)*(2*Math.min(24,phase)+pawns+pressure+12*routes(g,g.side)-9*routes(g,-g.side))/512);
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
  // Asymmetric checking lanes with a pawn guard, mirrored by colour.
  '6k1/4q1pp/4p3/8/2Q5/8/5PPP/6K1 w - - 0 1',
  '6k1/5ppp/8/2q5/8/4P3/4Q1PP/6K1 b - - 0 1',
  '3r2k1/5pp1/3p4/2p5/8/3Q4/6PP/6K1 b - - 0 1',
  // Split and single wings, pawnless rooks, and mirrored shelter levers.
  '4k2r/2p5/8/8/8/8/P6P/R3K3 w - - 0 1',
  '4k2r/pp6/8/8/8/8/2P5/R3K3 b - - 0 1',
  '4k2r/8/8/8/8/8/8/R3K3 w - - 0 1',
  '3q2k1/5ppp/4P1P1/8/8/8/5PPP/3Q2K1 w - - 0 1',
  '3q2k1/5ppp/8/8/8/4p1p1/5PPP/3Q2K1 b - - 0 1',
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
