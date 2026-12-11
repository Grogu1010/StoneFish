'use strict';
// Use previous-root exact child TT scores only as a bounded move-order
// prior. Never accept them as new search results or alter cached scores.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
function edit(file,fn){let s=fs.readFileSync(file,'utf8');function once(a,b){assert.equal(s.split(a).length,2,'anchor '+a);s=s.replace(a,b);}fn(once);fs.writeFileSync(file,s);}
if(process.argv[2]==='wrapper'){
 edit(process.argv[3],once=>{
  once('      W.orderRootMoves(phase);',`      W.orderRootMoves(phase);
      let ttRootHints=0,ttRootChanged=false,ttRootMs=0;
      if(adaptive&&!rootInCheck&&phase>6&&Math.abs(staticScore)<=1000&&game.halfmove<60){
        const t=performance.now(),hints=W.orderQuietRootTT(staticScore);
        ttRootHints=hints&65535;ttRootChanged=!!(hints>>>16);ttRootMs=performance.now()-t;
      }`);
  once('      const startTime = performance.now();','      const startTime = performance.now() - ttRootMs;');
  once('        sharpContext: sharp,','        sharpContext: sharp, ttRootHints, ttRootChanged, ttRootMs,');
 });
 process.exit(0);
}
edit(path.join(__dirname,'wasm_v64_search.cjs'),once=>once("  // Return only a depth hint from a previous exact TT result whose move",`  // Exact cached child scores are stale hints only. Keep all tactical
  // slots and the root TT leader fixed; use no score in alpha-beta.
  {
    const quiet=(m,s)=>d.and(d.lt(s,d.i32(100000000)),d.eqz(d.and(m,d.i32(0x1df8000))));
    b.addFunc('orderQuietRootTT',[['rootStatic',T_I32]],T_I32,[
      ['len',T_I32],['i',T_I32],['j',T_I32],['prev',T_I32],['m',T_I32],['s',T_I32],['pm',T_I32],['ps',T_I32],['count',T_I32],['changed',T_I32],['swap',T_I32],
      ['ttBucket',T_I32],['ttPtr',T_I32],['ttPtr2',T_I32],['ttTag',T_I32],['ttHit',T_I32],['w2',T_I32],['fl2',T_I32],['ttWord2',T_I32],['flag',T_I32],['oldScore',T_I32],['oldDepth',T_I32]
    ],()=>d.seq(
      d.set('len',d.gget('rootLen')),
      d.for_('i',d.i32(0),d.lt(d.get('i'),d.get('len')),d.add(d.get('i'),d.i32(1)),
        d.set('m',h.ld32A(M.rootMoveBuf,d.get('i'))),d.set('s',h.ld32A(M.rootScoreBuf,d.get('i'))),
        d.if_(quiet(d.get('m'),d.get('s')),[
          d.if_(d.call('makeMove',d.get('m'),d.i32(0),d.i32(1)),[
            emitTTProbe(),
            d.if_(d.and(d.get('ttHit'),d.eq(d.get('flag'),d.i32(1))),[
              d.set('oldDepth',d.shr(d.shl(d.get('ttWord2'),d.i32(24)),d.i32(24))),
              d.set('oldScore',d.ld16s(d.get('ttPtr'),8)),
              d.if_(d.and(d.ge(d.get('oldDepth'),d.i32(6)),d.and(d.eq(d.shru(d.get('ttWord2'),d.i32(16)),d.sub(d.gget('searchAge'),d.i32(1))),d.le(d.abs32(d.get('oldScore')),d.i32(1000)))),[
                d.set('s',d.add(d.get('s'),clamp32(d.div(d.sub(d.neg(d.get('oldScore')),d.get('rootStatic')),d.i32(2)),-100,100))),
                d.set('count',d.add(d.get('count'),d.i32(1)))
              ])
            ]),
            d.call('unmakeMove',d.get('m'),d.i32(0)),
            h.st32A(M.rootScoreBuf,d.get('i'),d.get('s'))
          ])
        ])
      ),
      d.if_(d.eqz(d.get('count')),[d.ret(d.i32(0))]),
      // Stable sorting only within the quiet slots.
      d.for_('j',d.i32(0),d.lt(d.get('j'),d.get('len')),d.add(d.get('j'),d.i32(1)),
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
        d.if_(d.eqz(d.get('swap')),[d.set('j',d.get('len'))])
      ),
      d.or(d.get('count'),d.shl(d.get('changed'),d.i32(16)))
    ),true);
  }

  // Return only a depth hint from a previous exact TT result whose move`));
console.log('Previous-search quiet child TT hints installed.');
