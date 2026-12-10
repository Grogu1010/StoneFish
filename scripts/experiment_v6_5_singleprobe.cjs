'use strict';
// Workspace-only source transformation: keep the original two-way cache
// replacement policy and encode the result of the probe in the pointer sign.
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
function edit(file,from,to,count=1){
 const p=path.join(root,file),s=fs.readFileSync(p,'utf8');
 if(s.split(from).length-1!==count)throw Error('Unexpected anchor count: '+file+' '+from);
 fs.writeFileSync(p,s.replaceAll(from,to));
}
const ev='scripts/wasm_v64_eval.cjs',search='scripts/wasm_v64_search.cjs';
edit(ev,`[['p0', T_I32], ['p1', T_I32]], () => d.seq(
      d.set('p0', h.addr16(M.evalCache, d.get('idx'))),
      d.set('p1', h.addr16(M.evalCache, d.xor(d.get('idx'), d.i32(1)))),
      d.if_(d.ifVal(d.eq(d.ld32(d.get('p0'), 12), d.gget('evalCacheEpochCount')), T_I32,
        d.i64_eq(d.ld64(d.get('p0'), 0), d.gget('hash')), d.i32(0)), [d.ret(d.get('p0'))]),
      d.if_(d.ifVal(d.eq(d.ld32(d.get('p1'), 12), d.gget('evalCacheEpochCount')), T_I32,
        d.i64_eq(d.ld64(d.get('p1'), 0), d.gget('hash')), d.i32(0)), [d.ret(d.get('p1'))]),
      d.if_(d.eq(d.ld32(d.get('p0'), 12), d.gget('evalCacheEpochCount')), [
        d.if_(d.eqz(d.eq(d.ld32(d.get('p1'), 12), d.gget('evalCacheEpochCount'))), [d.ret(d.get('p1'))])
      ]),
      d.get('p0')
    ));`,`[['p0', T_I32], ['p1', T_I32], ['active0', T_I32], ['active1', T_I32]], () => d.seq(
      d.set('p0', h.addr16(M.evalCache, d.get('idx'))),
      d.set('active0', d.eq(d.ld32(d.get('p0'),12),d.gget('evalCacheEpochCount'))),
      d.if_(d.ifVal(d.get('active0'),T_I32,d.i64_eq(d.ld64(d.get('p0'),0),d.gget('hash')),d.i32(0)),[d.ret(d.get('p0'))]),
      d.set('p1', h.addr16(M.evalCache, d.xor(d.get('idx'), d.i32(1)))),
      d.set('active1', d.eq(d.ld32(d.get('p1'),12),d.gget('evalCacheEpochCount'))),
      d.if_(d.ifVal(d.get('active1'),T_I32,d.i64_eq(d.ld64(d.get('p1'),0),d.gget('hash')),d.i32(0)),[d.ret(d.get('p1'))]),
      // A negative pointer identifies the same replacement slot on a miss.
      d.neg(d.select(d.get('p1'),d.get('p0'),d.and(d.get('active0'),d.eqz(d.get('active1')))))
    ));`);
edit(ev,`d.if_(d.ifVal(d.eq(d.ld32(d.get('entryPtr'), 12), d.gget('evalCacheEpochCount')), T_I32,
        d.i64_eq(d.ld64(d.get('entryPtr'), 0), d.gget('hash')), d.i32(0)), [`,`d.if_(evalTwoWay ? d.gt(d.get('entryPtr'),d.i32(0)) : d.ifVal(d.eq(d.ld32(d.get('entryPtr'), 12), d.gget('evalCacheEpochCount')), T_I32,
        d.i64_eq(d.ld64(d.get('entryPtr'), 0), d.gget('hash')), d.i32(0)), [`);
edit(ev,"d.call('evaluateMiss', d.get('entryPtr'))","d.call('evaluateMiss', d.abs32(d.get('entryPtr')))");
edit(search,"d.if_(andThen(d.eq(d.ld32(d.get('ePtr'), 12), d.gget('evalCacheEpochCount')), d.i64_eq(d.ld64(d.get('ePtr'), 0), d.gget('hash'))), [","d.if_(process.env.STONEFISH_V65_EVAL_2WAY === '1' ? d.gt(d.get('ePtr'),d.i32(0)) : andThen(d.eq(d.ld32(d.get('ePtr'), 12), d.gget('evalCacheEpochCount')), d.i64_eq(d.ld64(d.get('ePtr'), 0), d.gget('hash'))), [",2);
edit(search,"d.call('evaluateMiss', d.get('ePtr'))","d.call('evaluateMiss', d.abs32(d.get('ePtr')))",2);
console.log('Single-probe cache transformation applied.');
