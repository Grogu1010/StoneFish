'use strict';
// Scalar inference from the original serialized network. No packed rows,
// caching, vector intrinsics or native board representation are used.
const net=require('./goblin-net.cjs').readNetwork();
module.exports=function reference(g){
  const board=Array.from(g.boardState);
  const stage=Math.floor((board.filter(Boolean).length-1)/4);
  const both=[];
  let material=0;
  for(const color of [g.side,-g.side]){
    const k=board.indexOf(color*6),kf=k%8,kr=color===1?Math.floor(k/8):7-Math.floor(k/8);
    const base=(4*(7-kr)+Math.min(kf,7-kf))*704;
    const values=Array.from(net.bias);
    board.forEach((pc,sq)=>{
      if(!pc)return;
      const file=kf<4?7-sq%8:sq%8,rank=color===1?Math.floor(sq/8):7-Math.floor(sq/8);
      const plane=Math.min(10,(Math.abs(pc)-1)*2+Number(pc*color<0));
      const idx=base+64*plane+8*rank+file;
      material+=color*g.side*net.table[idx*8+stage];
      for(let j=0;j<3072;j++)values[j]+=net.weights[idx*3072+j];
    });
    const clip=x=>Math.max(0,Math.min(127,x));
    for(let j=0;j<1536;j++)both.push(Math.floor(clip(values[j])*clip(values[j+1536])/128));
  }
  const layer=(x,{bias,weights,outs,ins})=>Array.from({length:outs},(_,j)=>
    x.reduce((v,f,i)=>v+f*weights.readInt8(j*ins+i),bias.readInt32LE(j*4)));
  const [first,second,last]=net.layers[stage];
  const hidden=layer(both,first);
  const residual=Math.trunc(hidden.pop()*9600/8128);
  const relu=v=>Math.max(0,Math.min(127,Math.floor(v/64)));
  const next=hidden.map(v=>Math.min(127,Math.floor(v*v/524288))).concat(hidden.map(relu));
  const value=layer(layer(next,second).map(relu),last)[0]+residual;
  return Math.trunc(material/32)+Math.trunc(value/16);
};
