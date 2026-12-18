'use strict';
const fs=require('node:fs'),vm=require('node:vm');
require('./buildBE.cjs');
const source=fs.readFileSync('v6_7.js','utf8');
fs.writeFileSync('sentinel.js',source);
const weights=require('./policyBF.json'),counts=require('./frequencyBF.json');
const vector=function vector(p,a,b,phase){
 if((a&7)>3){a^=7;b^=7}
 const df=(b&7)-(a&7),dr=(b>>3)-(a>>3),k=p*64;
 return [k+a,512+k+b,1024+p*225+15*(dr+7)+df+7,
   2800+phase*512+k+b,3900+phase*512+k+a,5100+Math.round(3*Math.log1p(counts[a*64+b]))];
}
;
const encoded=source.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
const raw=Buffer.from(encoded,'base64');
const page=new WebAssembly.Instance(new WebAssembly.Module(raw),{}).exports.memory.buffer.byteLength;
if(page!==192*65536||weights.length!==5200||counts.length!==4096)throw Error('Unexpected layout');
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
   // Quiet scoring only, below captures, TT, killer and counter moves.
   const anchor=Buffer.from([0x20,5,0x41,...leb(6000),0x6a,0x20,5,0x20,6,0x41,21,0x76]);
   const at=code.indexOf(anchor);
   if(at!==-1){
    if(i!==24||code.lastIndexOf(anchor)!==at)throw Error('Ordering function moved');
    found++;
    // local 6 encodes from, to, piece. Flip ranks when Black moves.
    // Add signed prior to local 5 before the existing castling bonus.
    const add=Buffer.from([
     0x20,5,0x20,6,0x41,...leb(32767),0x71,
     0x41,...leb(3640),0x41,0,0x20,10,0x41,1,0x47,0x1b,0x73,
     0x41,1,0x74,0x2e,1,...leb(page),0x6a,0x21,5]);
    code=Buffer.concat([code.subarray(0,at),add,code.subarray(at)]);
   }
   parts.push(Buffer.from(leb(code.length)),code);
  }
  if(found!==1||ptr!==pos+size)throw Error('Missing quiet scorer');
  const section=Buffer.concat(parts);
  return Buffer.concat([buf.subarray(0,off+1),Buffer.from(leb(section.length)),section,buf.subarray(ptr)]);
 }
 throw Error('No code section');
}
const kernel=patch(raw);
if(!WebAssembly.validate(kernel))throw Error('Bad WebAssembly');
for(const [name,scale] of [['zero',0],['guide',120],['vector',550],['surge',1800]]){
 const tables=[0,1].map(phase=>{
  const table=new Int16Array(32768);
  for(let p=1;p<=6;p++)for(let a=0;a<64;a++)for(let b=0;b<64;b++){
   const value=vector(p,a,b,phase).reduce((sum,k)=>sum+weights[k],0);
   table[(p<<12)|(b<<6)|a]=Math.max(-5000,Math.min(5000,Math.round(scale*value/100)));
  }
  return Buffer.from(table.buffer).toString('base64');
 });
 let code=source.replace(encoded,kernel.toString('base64'));
 function change(a,b){if(code.split(a).length!==2)throw Error(a);code=code.replace(a,b)}
 change('const memBuf = W.memory.buffer;',`const priorPages=W.memory.grow(1);
    if(priorPages!==192)throw Error('Policy memory mismatch');
    const priorTables=${JSON.stringify(tables)}.map(decodeWasmBase64);
    const priorView=new Uint8Array(W.memory.buffer,priorPages*65536,65536);
    let loadedPhase=-1;
    const memBuf = W.memory.buffer;`);
 change('const material = inspectMaterial(game);',`const material = inspectMaterial(game);
      const policyPhase=Number(material.nonKingPieces>12);
      if(loadedPhase!==policyPhase){
        priorView.set(priorTables[policyPhase]);
        loadedPhase=policyPhase;
      }`);
 code=code.replaceAll('ultra-v67-be-sentinel','ultra-v67-bf-'+name).replace('v6.7 BE Sentinel','v6.7 BF '+name);
 fs.writeFileSync(name+'.js',code);
}
