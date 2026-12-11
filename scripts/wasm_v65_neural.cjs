'use strict';
// Opt-in native two-perspective 32-wide incremental accumulator.
// Probe mode does not change the evaluation or the search policy.
const fs=require('node:fs'),d=require('./wasm_dsl.cjs');
const {T_I32,T_VOID,T_V128}=d,{M,h}=require('./wasm_v64_layout.cjs');
const H=Number(process.env.STONEFISH_NEURAL_WIDTH||32),F=768,B=F*H,O=B+H,E=O+H,T=E+H,N=T+1;
if(![8,16,32].includes(H))throw Error('Unsupported neural probe width');
const packed=process.env.STONEFISH_NEURAL_PACKED16==='1';
const STRIDE=packed?2:4,LANES=packed?8:4,ROW_SHIFT=Math.log2(H*STRIDE);
const enabled=process.env.STONEFISH_NEURAL_MODE==='probe';
const lazy=process.env.STONEFISH_NEURAL_LAZY==='1';
const simdHead=process.env.STONEFISH_NEURAL_SIMD_HEAD==='1';
const simdSync=process.env.STONEFISH_NEURAL_SIMD_SYNC==='1';
const residual=process.env.STONEFISH_NEURAL_RESIDUAL==='1';
if(packed&&(!residual||!simdHead||!lazy))throw Error('Packed mode requires trained residual, lazy sync, SIMD head');
if(residual&&(!enabled||H!==16||!process.env.STONEFISH_NEURAL_NETWORK))throw Error('Residual requires gated trained 16-channel network');
function weights(){
 if(process.env.STONEFISH_NEURAL_NETWORK){
  const net=JSON.parse(fs.readFileSync(process.env.STONEFISH_NEURAL_NETWORK,'utf8'));
  if(net.format!==(residual?'stonefish-neural-residual-pilot-v4':'stonefish-neural-accumulator-pilot-v1')||(residual&&net.correctionCapCp!==150)||net.hidden!==H||net.features!==F||net.scale!==256||net.gate!==true)throw Error('Incompatible or ungated network');
  if(!Array.isArray(net.weights)||net.weights.length!==N||net.weights.some(x=>!Number.isInteger(x)||Math.abs(x)>1024))throw Error('Invalid weights');
  return net.weights;
 }
 if(process.env.STONEFISH_NEURAL_SYNTHETIC!=='1')throw Error('No network supplied');
 // Deterministic, nonzero test weights; never used for move selection.
 return Array.from({length:N},(_,i)=>i>=B&&i<O?96+((i-B)%11):((Math.imul(i+1,0x9e3779b9)>>>16)%65)-32);
}
function addNeuralFuncs(b){
 if(!enabled)return;
 const q=weights(),buf=Buffer.alloc(N*STRIDE);
 if(packed){
  // Any intermediate accumulator is a bias plus at most one feature per square.
  // Include all 64 squares, arbitrary piece types and either perspective,
  // even impossible material inventories. Removal precedes addition.
  let maximum=0;
  for(let lane=0;lane<H;lane++){
   let bound=Math.abs(q[B+lane]);
   for(let sq=0;sq<64;sq++){
    let m=0;for(let type=0;type<12;type++)m=Math.max(m,Math.abs(q[(type*64+sq)*H+lane]));
    bound+=m;
   }
   if(bound>32767)throw Error('Packed accumulator overflow bound '+bound+' lane '+lane);
   maximum=Math.max(maximum,bound);
  }
  console.log(JSON.stringify({type:'packed-overflow-proof',maximum,limit:32767}));
 }
 for(let i=0;i<N;i++){if(packed)buf.writeInt16LE(q[i],i*2);else buf.writeInt32LE(q[i],i*4);}
 b.addDataSegment(M.neuralWeights,buf);
 if(residual)b.addDataSegment(M.neuralTanh,Buffer.from(Array.from({length:1201},(_,i)=>Math.round(150*Math.tanh(i/150)))));
 const zero=d.i32x4Const(0,0,0,0);
 const sub=(a,b)=>({op:'simd',kind:packed?'i16x8.sub':'i32x4.sub',opcode:packed?0x91:0xb1,args:[[a,T_V128],[b,T_V128]],immediates:[],retType:T_V128});
 const vecOp=(kind,opcode,a,b)=>({op:'simd',kind,opcode,args:[[a,T_V128],[b,T_V128]],immediates:[],retType:T_V128});
 const mul4=(a,b)=>vecOp(packed?'i32x4.dot_i16x8_s':'i32x4.mul',packed?0xba:0xb5,a,b),min4=(a,b)=>vecOp(packed?'i16x8.min_s':'i32x4.min_s',packed?0x96:0xb6,a,b);
 const clip4=a=>packed?min4(d.i32x4Const(0x02000200,0x02000200,0x02000200,0x02000200),vecOp('i16x8.max_s',0x98,zero,a)):min4(d.i32x4Const(512,512,512,512),d.i32x4Max(zero,a));
 const accAdd=(a,b)=>packed?vecOp('i16x8.add',0x8e,a,b):d.i32x4Add(a,b);
 const tempoWeight=()=>packed?d.ld16s(d.i32(M.neuralWeights+T*2),0):h.ld32A(M.neuralWeights,d.i32(T));
 const sum4=name=>[0,1,2,3].map(i=>d.i32x4Extract(d.get(name),i)).reduce((a,b)=>d.add(a,b));
 const store=(addr,val)=>({op:'simd',kind:'v128.store',opcode:11,args:[[addr,T_I32],[val,T_V128]],immediates:[4,0],retType:T_VOID});
 const ptr=(base,i)=>d.add(d.i32(base),d.i32(i*16));
 const at=(name,i)=>d.add(d.get(name),d.i32(i*16));
 b.addFunc('neuralDelta',[['sq',T_I32],['p',T_I32],['add',T_I32]],T_VOID,[['kind',T_I32],['white',T_I32],['wPtr',T_I32],['bPtr',T_I32]],()=>d.seq(
  d.if_(d.eqz(d.get('p')),[d.ret()]),
  d.set('white',d.gt(d.get('p'),d.i32(0))),
  d.set('kind',d.sub(d.abs32(d.get('p')),d.i32(1))),
  d.set('wPtr',d.add(d.i32(M.neuralWeights),d.shl(d.add(d.shl(d.add(d.get('kind'),d.ifVal(d.get('white'),T_I32,d.i32(0),d.i32(6))),d.i32(6)),d.get('sq')),d.i32(ROW_SHIFT)))),
  d.set('bPtr',d.add(d.i32(M.neuralWeights),d.shl(d.add(d.shl(d.add(d.get('kind'),d.ifVal(d.get('white'),T_I32,d.i32(6),d.i32(0))),d.i32(6)),d.xor(d.get('sq'),d.i32(56))),d.i32(ROW_SHIFT)))),
  ...(process.env.STONEFISH_NEURAL_HOIST==='1'?[d.if_(d.get('add'),
   [true,false].flatMap(white=>Array.from({length:H/LANES},(_,i)=>{
    const acc=ptr(white?M.neuralWhite:M.neuralBlack,i),row=at(white?'wPtr':'bPtr',i);
    return store(acc,accAdd(d.v128Load(acc,0),d.v128Load(row,0)));
   })),
   [true,false].flatMap(white=>Array.from({length:H/LANES},(_,i)=>{
    const acc=ptr(white?M.neuralWhite:M.neuralBlack,i),row=at(white?'wPtr':'bPtr',i);
    return store(acc,sub(d.v128Load(acc,0),d.v128Load(row,0)));
   }))
  )]:[true,false].flatMap(white=>Array.from({length:H/LANES},(_,i)=>{
   const acc=ptr(white?M.neuralWhite:M.neuralBlack,i),row=at(white?'wPtr':'bPtr',i);
   const v=d.v128Load(row,0);
   return d.if_(d.get('add'),[store(acc,accAdd(d.v128Load(acc,0),v))],[store(acc,sub(d.v128Load(acc,0),v))]);
  })))
 ));
 b.addFunc('neuralSetBoard',[['sq',T_I32],['p',T_I32]],T_VOID,[['old',T_I32]],()=>d.seq(
  d.set('old',h.getBoard(d.get('sq'))),
  d.if_(d.ne(d.get('old'),d.get('p')),[
   d.call('neuralDelta',d.get('sq'),d.get('old'),d.i32(0)),
   d.call('neuralDelta',d.get('sq'),d.get('p'),d.i32(1)),
   d.st8(d.get('sq'),d.get('p'),0)
  ])
 ));
 b.addFunc('neuralRebuild',[],T_VOID,[['sq',T_I32]],()=>d.seq(
  ...[M.neuralWhite,M.neuralBlack].flatMap(base=>Array.from({length:H/LANES},(_,i)=>store(ptr(base,i),d.v128Load(ptr(M.neuralWeights+B*STRIDE,i),0)))),
  d.for_('sq',d.i32(0),d.lt(d.get('sq'),d.i32(64)),d.add(d.get('sq'),d.i32(1)),d.call('neuralDelta',d.get('sq'),h.getBoard(d.get('sq')),d.i32(1))),
  ...(lazy?Array.from({length:8},(_,i)=>d.st64(d.i32(M.neuralSnapshot+i*8),d.ld64(d.i32(M.board+i*8)))):[])
 ));
 if(lazy&&simdSync)b.addFunc('neuralSync',[],T_VOID,[['old',T_I32],['next',T_I32],['mask',T_I32],['sq',T_I32]],()=>d.seq(
  ...Array.from({length:4},(_,chunk)=>{
   const offset=chunk*16, snapshot=d.i32(M.neuralSnapshot+offset),current=d.i32(M.board+offset);
   return d.seq(d.set('mask',d.xor(d.i8x16Mask(d.i8x16Equal(d.v128Load(snapshot,0),d.v128Load(current,0))),d.i32(65535))),
    d.if_(d.get('mask'),[
     d.while_(d.get('mask'),
      d.set('sq',d.add(d.i32(offset),d.ctz(d.get('mask')))),
      d.set('old',d.ld8s(d.add(d.i32(M.neuralSnapshot),d.get('sq')))),
      d.set('next',h.getBoard(d.get('sq'))),
      d.call('neuralDelta',d.get('sq'),d.get('old'),d.i32(0)),
      d.call('neuralDelta',d.get('sq'),d.get('next'),d.i32(1)),
      d.set('mask',d.and(d.get('mask'),d.sub(d.get('mask'),d.i32(1))))
     ),
     store(snapshot,d.v128Load(current,0))
    ]));
  })
 ));
 if(lazy&&!simdSync)b.addFunc('neuralSync',[],T_VOID,[['old',T_I32],['next',T_I32]],()=>d.seq(
  ...Array.from({length:8},(_,rank)=>{
   const offset=rank*8;
   return d.if_(d.i64_ne(d.ld64(d.i32(M.neuralSnapshot+offset)),d.ld64(d.i32(M.board+offset))),[
    ...Array.from({length:8},(_,file)=>{
     const sq=offset+file;
     return d.seq(d.set('old',d.ld8s(d.i32(M.neuralSnapshot+sq))),d.set('next',h.getBoard(d.i32(sq))),
      d.if_(d.ne(d.get('old'),d.get('next')),[d.call('neuralDelta',d.i32(sq),d.get('old'),d.i32(0)),d.call('neuralDelta',d.i32(sq),d.get('next'),d.i32(1))]));
    }),
    d.st64(d.i32(M.neuralSnapshot+offset),d.ld64(d.i32(M.board+offset)))
   ]);
  })
 ));
 // Output kept scalar for transparent integer reference testing. The
 // accumulator update is SIMD; output can be vectorized independently.
 b.addFunc('neuralEvaluate',[],T_I32,[['i',T_I32],['phase',T_I32],['diff',T_I32],['mg',T_I32],['eg',T_I32],['mat',T_I32],['blend',T_I32],...(simdHead?[['mg4',T_V128],['eg4',T_V128],['diff4',T_V128]]:[])],()=>d.seq(
  ...(lazy?[d.call('neuralSync')]:[]),
  d.set('phase',d.min32(d.i32(24),d.gget('incPhase'))),
  ...(simdHead?[
   d.set('mg4',zero),d.set('eg4',zero),
   ...Array.from({length:H/LANES},(_,i)=>[
    d.set('diff4',sub(clip4(d.v128Load(ptr(M.neuralWhite,i),0)),clip4(d.v128Load(ptr(M.neuralBlack,i),0)))),
    d.set('mg4',d.i32x4Add(d.get('mg4'),mul4(d.get('diff4'),d.v128Load(ptr(M.neuralWeights+O*STRIDE,i),0)))),
    d.set('eg4',d.i32x4Add(d.get('eg4'),mul4(d.get('diff4'),d.v128Load(ptr(M.neuralWeights+E*STRIDE,i),0))))
   ]).flat(),
   d.set('mg',sum4('mg4')),d.set('eg',sum4('eg4'))
  ]:[
  d.set('mg',d.i32(0)),d.set('eg',d.i32(0)),
  d.for_('i',d.i32(0),d.lt(d.get('i'),d.i32(H)),d.add(d.get('i'),d.i32(1)),
   d.set('diff',d.sub(d.min32(d.i32(512),d.max32(d.i32(0),h.ld32A(M.neuralWhite,d.get('i')))),d.min32(d.i32(512),d.max32(d.i32(0),h.ld32A(M.neuralBlack,d.get('i')))))),
   d.set('mg',d.add(d.get('mg'),d.mul(d.get('diff'),h.ld32A(M.neuralWeights+O*STRIDE,d.get('i'))))),
   d.set('eg',d.add(d.get('eg'),d.mul(d.get('diff'),h.ld32A(M.neuralWeights+E*STRIDE,d.get('i')))))
  )
  ]),
  ...(!residual?[d.set('mat',d.i32(0)),
  ...[100,320,330,500,900].map((v,i)=>d.set('mat',d.add(d.get('mat'),d.mul(d.i32(v),d.sub(h.getPCnt(d.i32(i+1)),h.getPCnt(d.i32(i+8)))))))]:[]),
  d.set('blend',d.div(d.add(d.mul(d.get('phase'),d.get('mg')),d.mul(d.sub(d.i32(24),d.get('phase')),d.get('eg'))),d.i32(24))),
  ...(residual?[
   d.set('diff',d.add(d.mul(d.gget('side'),d.div(d.mul(d.get('blend'),d.i32(100)),d.i32(65536))),d.div(d.mul(tempoWeight(),d.i32(100)),d.i32(256)))),
   d.set('mat',d.ld8u(d.add(d.i32(M.neuralTanh),d.min32(d.i32(1200),d.abs32(d.get('diff')))),0)),
   d.ifVal(d.lt(d.get('diff'),d.i32(0)),T_I32,d.neg(d.get('mat')),d.get('mat'))
  ]:[d.add(d.mul(d.gget('side'),d.add(d.get('mat'),d.div(d.mul(d.get('blend'),d.i32(100)),d.i32(65536)))),d.div(d.mul(tempoWeight(),d.i32(100)),d.i32(256)))])
 ),true);
}
module.exports={addNeuralFuncs,weights,H};
