'use strict';
// Build-time conversion of the pinned CC0 HalfKAv2_hm network. Keep the
// serialized file and its SIMD-friendly layout out of the repository.
const fs=require('node:fs'),assert=require('node:assert/strict');
const expectedBlob='5c8955935dcd4561a8312aa1ed278dceb1fc0b5c';
function readNetwork(){
  const b=fs.readFileSync(__dirname+'/nn-1c0000000000.nnue');
  assert.equal(b.length,74874478);
  const crypto=require('node:crypto');
  assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),expectedBlob);
  assert.equal(crypto.createHash('sha256').update(b).digest('hex'),
    '1c0000000000a67d629999d932d0c373f7450ce43cd12d0562868f4eaf9ae2ad');
  let p=0;
  const bytes=n=>{const s=b.subarray(p,p+n);assert.equal(s.length,n);p+=n;return s;};
  const word=()=>bytes(4).readUInt32LE();
  function decode(n,ArrayType){
    assert.equal(bytes(17).toString(),'COMPRESSED_LEB128');
    const source=bytes(word()),out=new ArrayType(n);
    let j=0;
    for(let i=0;i<n;i++){
      let v=0,shift=0,t;
      do{
        if(j>=source.length||shift>=32)throw Error('Invalid network value');
        t=source[j++];v|=(t&127)<<shift;shift+=7;
      }while(t&128);
      if((t&64)&&shift<32)v|=-1<<shift;
      out[i]=v;
      if(out[i]!==v)throw Error('Network value outside range');
    }
    assert.equal(j,source.length);
    return out;
  }
  assert.equal(word(),0x7af32f20);assert.equal(word(),0x1c1020f2);
  bytes(word());
  assert.equal(word(),0x7f2354b8);
  const n=32*11*64,bias=decode(3072,Int16Array);
  const weights=decode(n*3072,Int16Array),table=decode(n*8,Int32Array);
  const layers=Array.from({length:8},()=>{
    assert.equal(word(),0x6333744a);
    const affine=(ins,outs)=>({ins,outs,bias:bytes(4*outs),weights:bytes(ins*outs)});
    return [affine(3072,16),affine(32,32),affine(32,1)];
  });
  assert.equal(p,b.length);
  return {bias,weights,table,layers,n};
}
function pack(){
  const {n,bias,weights,table,layers}=readNetwork();
  const rows=Buffer.alloc(n*6176),w=Buffer.from(weights.buffer),t=Buffer.from(table.buffer);
  for(let i=0;i<n;i++){
    w.copy(rows,6176*i,6144*i,6144*(i+1));
    t.copy(rows,6176*i+6144,32*i,32*(i+1));
  }
  const out=[Buffer.from(bias.buffer),rows];
  for(const head of layers){
    for(const {ins,outs,bias,weights} of head){
      const data=Buffer.alloc(ins*outs);
      for(let i=0;i<ins;i++)for(let o=0;o<outs;o++)
        data[(i>>2)*outs*4+o*4+(i&3)]=weights[o*ins+i];
      out.push(bias,data);
    }
    out.push(Buffer.alloc(28)); // keep each head aligned
  }
  fs.writeFileSync(__dirname+'/goblin.bin',Buffer.concat(out));
}
module.exports={readNetwork,pack};
