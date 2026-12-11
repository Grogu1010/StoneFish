'use strict';
// Experimental native root-only policy: trained V4 residual arithmetic is
// available at root ordering, but leaf evaluation and lazy margins stay classical.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
function edit(file,fn){const p=path.join(__dirname,file);let s=fs.readFileSync(p,'utf8');const once=(a,b)=>{assert.equal(s.split(a).length,2,'anchor '+file+' '+a);s=s.replace(a,b);};fn(once);fs.writeFileSync(p,s);}
if(process.argv[2]==='wrapper'){
  const file=process.argv[3];assert.ok(file);let s=fs.readFileSync(file,'utf8');
  function once(a,b){assert.equal(s.split(a).length,2,'wrapper anchor '+a);s=s.replace(a,b);}
  once('      W.orderRootMoves(phase);',`      W.orderRootMoves(phase);
      let rootGuideMs=0,rootGuideCount=0,rootGuideChanged=false;
      if (adaptive && !rootInCheck && phase>6 && Math.abs(staticScore)<=1000) {
        const t=performance.now(), guide=W.neuralOrderQuietRoot();
        rootGuideCount=guide&65535;rootGuideChanged=!!(guide>>>16);rootGuideMs=performance.now()-t;
      }`);
  once('      const startTime = performance.now();','      const startTime = performance.now() - rootGuideMs;');
  once('        sharpContext: sharp,','        sharpContext: sharp, rootGuideCount, rootGuideChanged, rootGuideMs,');
  fs.writeFileSync(file,s);process.exit(0);
}
edit('wasm_v65_neural.cjs',once=>once("const residual=process.env.STONEFISH_NEURAL_RESIDUAL==='1';","const residual=process.env.STONEFISH_NEURAL_RESIDUAL==='1'||process.env.STONEFISH_NEURAL_ROOT_GUIDE==='1';"));
edit('build_v6_4.cjs',once=>once("const residual=process.env.STONEFISH_NEURAL_RESIDUAL==='1';","const residual=process.env.STONEFISH_NEURAL_RESIDUAL==='1'||process.env.STONEFISH_NEURAL_ROOT_GUIDE==='1';"));
edit('wasm_v64_search.cjs',once=>once("  // Return only a depth hint from a previous exact TT result whose move",`  // Reuse native legal root moves; only quiet slots can change order.
  if(process.env.STONEFISH_NEURAL_ROOT_GUIDE==='1'){
    const quiet=(m,s)=>d.and(d.lt(s,d.i32(100000000)),d.eqz(d.and(m,d.i32(0x1dc7800))));
    b.addFunc('neuralOrderQuietRoot',[],T_I32,[
      ['len',T_I32],['i',T_I32],['j',T_I32],['prev',T_I32],['m',T_I32],['s',T_I32],['pm',T_I32],['ps',T_I32],['count',T_I32],['changed',T_I32],['swap',T_I32]
    ],()=>d.seq(
      d.set('len',d.gget('rootLen')),
      d.for_('i',d.i32(0),d.lt(d.get('i'),d.get('len')),d.add(d.get('i'),d.i32(1)),
        d.set('m',h.ld32A(M.rootMoveBuf,d.get('i'))),d.set('s',h.ld32A(M.rootScoreBuf,d.get('i'))),
        d.if_(quiet(d.get('m'),d.get('s')),[
          d.if_(d.call('makeMove',d.get('m'),d.i32(0),d.i32(1)),[
            d.set('s',d.sub(d.get('s'),d.div(d.call('neuralEvaluate'),d.i32(2)))),
            d.call('unmakeMove',d.get('m'),d.i32(0)),
            h.st32A(M.rootScoreBuf,d.get('i'),d.get('s')),
            d.set('count',d.add(d.get('count'),d.i32(1)))
          ])
        ])
      ),
      // Stable bubble passes over eligible slots; never move protected slots.
      d.for_('j',d.i32(0),d.lt(d.get('j'),d.get('count')),d.add(d.get('j'),d.i32(1)),
        d.set('prev',d.i32(-1)),d.set('swap',d.i32(0)),
        d.for_('i',d.i32(0),d.lt(d.get('i'),d.get('len')),d.add(d.get('i'),d.i32(1)),
          d.set('m',h.ld32A(M.rootMoveBuf,d.get('i'))),d.set('s',h.ld32A(M.rootScoreBuf,d.get('i'))),
          d.if_(quiet(d.get('m'),d.get('s')),[
            d.if_(d.ge(d.get('prev'),d.i32(0)),[
              d.set('ps',h.ld32A(M.rootScoreBuf,d.get('prev'))),
              d.if_(d.gt(d.get('s'),d.get('ps')),[
                d.set('pm',h.ld32A(M.rootMoveBuf,d.get('prev'))),
                h.st32A(M.rootMoveBuf,d.get('prev'),d.get('m')),h.st32A(M.rootScoreBuf,d.get('prev'),d.get('s')),
                h.st32A(M.rootMoveBuf,d.get('i'),d.get('pm')),h.st32A(M.rootScoreBuf,d.get('i'),d.get('ps')),
                d.set('swap',d.i32(1)),d.set('changed',d.i32(1))
              ])
            ]),d.set('prev',d.get('i'))
          ])
        ),
        d.if_(d.eqz(d.get('swap')),[d.set('j',d.get('count'))])
      ),
      d.or(d.get('count'),d.shl(d.get('changed'),d.i32(16)))
    ),true);
  }

  // Return only a depth hint from a previous exact TT result whose move`.replace('0x1dc7800','0x1df8000')));
console.log('Native root-only neural guide installed; residual leaf flag must remain disabled.');
