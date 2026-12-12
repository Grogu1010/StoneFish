'use strict';
// Apply after RazorRescue. When a shallow razor scout failed high and
// the original main node had no TT leader, try its newly cached tactical
// move first. It must still pass ordinary legality and real depth search.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const lp=path.join(__dirname,'wasm_v64_layout.cjs'),sp=path.join(__dirname,'wasm_v64_search.cjs');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b);}
let l=fs.readFileSync(lp,'utf8'),s=fs.readFileSync(sp,'utf8');
l=once(l,"['razorOneProbes',0], ['razorOneRescues',0],","['razorOneProbes',0], ['razorOneRescues',0], ['razorScoutHints',0],");
fs.writeFileSync(lp,l);
s=once(s,"  b.addFunc('alphaBeta',",`  b.addFunc('razorScoutMove',[],T_I32,[
    ['ptr',T_I32],['tag',T_I32],['word',T_I32],['move',T_I32],['i',T_I32]
  ],()=>d.seq(
    d.set('ptr',h.ttBucketPtr(h.ttBucketIdx())),d.set('tag',h.ttTag()),
    d.for_('i',d.i32(0),d.lt(d.get('i'),d.i32(2)),d.add(d.get('i'),d.i32(1)),
      d.if_(d.eq(d.ld32(d.get('ptr'),0),d.get('tag')),[
        d.set('word',d.ld32(d.get('ptr'),12)),
        d.if_(d.and(d.eq(d.and(d.shru(d.get('word'),d.i32(8)),d.i32(255)),d.i32(2)),
          d.and(d.eq(d.shru(d.get('word'),d.i32(16)),d.gget('searchAge')),
            d.le(d.shr(d.shl(d.get('word'),d.i32(24)),d.i32(24)),d.i32(0)))),[
          d.set('move',d.ld32(d.get('ptr'),4)),
          d.if_(andThen(d.ne(d.and(d.get('move'),d.i32(0x1f8000)),d.i32(0)),d.call('isPseudoLegal',d.get('move'))),[
            d.ret(d.get('move'))
          ])
        ])
      ]),
      d.set('ptr',d.add(d.get('ptr'),d.i32(16)))
    ),d.i32(0)
  ));
  b.addFunc('alphaBeta',`);
const a="d.gset('razorOneRescues',d.add(d.gget('razorOneRescues'),d.i32(1)))";
assert.equal(s.split(a).length,3);
s=s.replaceAll(a,()=>a+`,d.if_(d.and(d.eqz(d.get('ttBest')),d.eqz(d.get('excludedMove'))),[
                d.set('ttBest',d.call('razorScoutMove')),
                d.if_(d.ne(d.get('ttBest'),d.i32(0)),[
                  d.set('ttFlag',d.i32(0)),d.set('ttDepth',d.i32(-128)),
                  d.gset('razorScoutHints',d.add(d.gget('razorScoutHints'),d.i32(1)))
                ])
              ])`);
s=once(s,"d.gset('razorOneProbes',d.i32(0)),d.gset('razorOneRescues',d.i32(0)),","d.gset('razorOneProbes',d.i32(0)),d.gset('razorOneRescues',d.i32(0)),d.gset('razorScoutHints',d.i32(0)),");
s=once(s,"  // 21. Utility / stats / reset exports","  b.addFunc('getRazorScoutHints',[],T_I32,[],()=>d.gget('razorScoutHints'),true);\n\n  // 21. Utility / stats / reset exports");
fs.writeFileSync(sp,s);
