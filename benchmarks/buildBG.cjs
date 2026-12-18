'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const {masks}=require('./geometryBG.cjs');
require('./buildBE.cjs');
const source=fs.readFileSync('v6_7.js','utf8');
fs.writeFileSync('sentinel.js',source);
const weights=[1.579,-3.51,-3.081,4.295,-12.179,29.193,8.649,11.286,-8.309,-6.134,13.796,7.624,3.482,9.377,10.132,0.285];
const encoded=source.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
const raw=Buffer.from(encoded,'base64');
const page=new WebAssembly.Instance(new WebAssembly.Module(raw),{}).exports.memory.buffer.byteLength;
if(page!==192*65536||weights.length!==16)throw Error('Unexpected layout');
// Parse section and body lengths so changing one function cannot shift
// another function's instructions into its body.
function leb(n){const out=[];do{out.push((n&127)|(n>=128?128:0));n>>>=7}while(n);return out}
function read(buf,at){let v=0,k=0,b;do{b=buf[at++];v|=(b&127)<<k;k+=7}while(b&128);return [v,at]}
function patch(buf){
 let off=8;
 while(off<buf.length){
  const [size,pos]=read(buf,off+1);
  if(buf[off]!==10){off=pos+size;continue}
  const [n,start]=read(buf,pos);
  let ptr=start,found=0;
  const parts=[buf.subarray(pos,start)];
  for(let i=0;i<n;i++){
   const [len,body]=read(buf,ptr);
   let code=buf.subarray(body,body+len);
   ptr=body+len;
   // Function 17 computes the tapered score. Insert just before its
   // final divide, preserving early returns and cache semantics.
   const anchor=Buffer.from([0x20,1,0x23,0,0x6c,0x41,12,0x6a,0x22,1]);
   const at=code.indexOf(anchor);
   if(i===17&&at!==-1){
    if(code.lastIndexOf(anchor)!==at)throw Error('Ambiguous score location');
    found++;
    const add=[0x20,1];
    for(let i=0;i<8;i++){
     for(let side=0;side<2;side++){
      // King square, then the correct colour pawn bitboard.
      const pawns=36+(side^(i<4?0:1));
      add.push(0x23,4+side,0x41,3,0x74,0x29,3,...leb(page+512*(2*i+side)),
        0x23,pawns,0x83,0x7b,0xa7);
     }
     // Phase local 19 is clamped by the table constructor.
     add.push(0x6b,0x20,19,0x41,5,0x74,0x2e,1,...leb(page+8192+2*i),0x6c,0x6a);
    }
    add.push(0x21,1);
    code=Buffer.concat([code.subarray(0,at),Buffer.from(add),code.subarray(at)]);
   }
   parts.push(Buffer.from(leb(code.length)),code);
  }
  if(found!==1||ptr!==pos+size)throw Error('Missing evaluation site');
  const section=Buffer.concat(parts);
  return Buffer.concat([buf.subarray(0,off+1),Buffer.from(leb(section.length)),section,buf.subarray(ptr)]);
 }
 throw Error('No code section');
}
const kernel=patch(raw);
if(!WebAssembly.validate(kernel))throw Error('Bad WebAssembly');

const data=new ArrayBuffer(65536),bb=new BigUint64Array(data),terms=new Int16Array(data,8192);
for(let side=0;side<2;side++)for(let k=0;k<64;k++)for(let s=0;s<64;s++){
 masks(side?-1:1,k,s).forEach((hit,i)=>{if(hit)bb[64*(2*i+side)+k]|=1n<<BigInt(s)});
}
for(let phase=0;phase<128;phase++)for(let j=0;j<8;j++){
 const p=Math.min(24,phase);
 terms[phase*16+j]=Math.round((24-p)*weights[j]+p*weights[j+8]);
}
let code=source.replace(encoded,kernel.toString('base64'));
const init='const memBuf = W.memory.buffer;';
if(code.split(init).length!==2)throw Error('Missing memory setup');
code=code.replace(init,`if(W.memory.grow(1)!==192)throw Error('Geometry layout changed');
    const memBuf=W.memory.buffer;
    new Uint8Array(memBuf,192*65536).set(decodeWasmBase64('${Buffer.from(data,0,16384).toString('base64')}'));`);
fs.writeFileSync('v6_7.js',code.replaceAll('ultra-v67-be-sentinel','ultra-v67-bg-harbor').replace('v6.7 BE Sentinel','v6.7 BG Harbor'));
module.exports={weights};
