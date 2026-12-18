'use strict';
const fs=require('node:fs');
const originalArg=process.argv[2];
process.argv[2]='select';
require('./buildBN.cjs');
process.argv[2]=originalArg;
const source=fs.readFileSync('v6_7.js','utf8');
fs.writeFileSync('select.js',source);
const encoded=source.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
const raw=Buffer.from(encoded,'base64');
function leb(n){const out=[];do{out.push((n&127)|(n>=128?128:0));n>>>=7}while(n);return out}
function read(buf,at){let v=0,k=0,b;do{b=buf[at++];v|=(b&127)<<k;k+=7}while(b&128);return [v,at]}
function patch(buf,minDepth){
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
   if(i===32){
    // The last negative-capture cutoff is immediately before makeMove.
    // Keep it below the chosen q-depth. Else allow the make and check
    // whether the move actually gives check. Unmake before exiting.
    const losing=[0x20,13,0x45,0x20,4,0x41,0,0x48,0x71];
    const make=[0x20,5,0x20,2,0x20,13,0x10,8,0x04,0x40];
    const old=Buffer.from([...losing,0x0d,0,...make]);
    const pos=code.indexOf(old);
    if(pos<0||code.lastIndexOf(old)!==pos)throw Error('Capture gate changed');
    const replacement=Buffer.from([
      ...losing,0x20,3,0x41,minDepth,0x48,0x71,0x0d,0,...make,
      ...losing,0x04,0x40,
        0x20,5,0x10,4,0x45,0x04,0x40,
          0x20,5,0x20,2,0x10,7,0x0c,3,
        0x0b,
      0x0b
    ]);
    code=Buffer.concat([code.subarray(0,pos),replacement,code.subarray(pos+old.length)]);
    found++;
   }
   parts.push(Buffer.from(leb(code.length)),code);
  }
  if(found!==1||ptr!==pos+size)throw Error('Missing capture gate');
  const section=Buffer.concat(parts);
  return Buffer.concat([buf.subarray(0,off+1),Buffer.from(leb(section.length)),section,buf.subarray(ptr)]);
 }
 throw Error('No code section');
}

for(const [name,minDepth] of [['disabled',8],['counter',6]]){
 const kernel=patch(raw,minDepth);
 if(!WebAssembly.validate(kernel))throw Error('Invalid tactical kernel');
 const model=source.replace(encoded,kernel.toString('base64')).replaceAll('ultra-v67-bn-select','ultra-v67-bq-'+name).replace('BN Verify select','BQ '+name);
 fs.writeFileSync(name+'.js',model);
}
