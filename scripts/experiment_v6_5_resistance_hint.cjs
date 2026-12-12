'use strict';
// Extend existing opponent-resistance evidence, not a TT cutoff.
// A near-depth same-search exact/upper result sufficiently below beta
// is a reason to avoid speculative forward pruning at this node.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const file=path.join(__dirname,'wasm_v64_search.cjs');
let s=fs.readFileSync(file,'utf8');
const a="        // Optional exact PV reuse.";
assert.equal(s.split(a).length,2);
s=s.replace(a,()=>`        // In addition to original near-depth upper-bound evidence,
        // respect a strong opposing result one iteration further back.
        // No cached score is returned by this condition.
        d.if_(andThen(d.eqz(d.get('oppEvidence')),
          andThen(d.eqz(d.get('isPV')),
            andThen(d.and(d.ge(d.get('depth'),d.i32(5)),d.lt(d.gget('nullPly'),d.i32(0))),
              andThen(d.and(d.lt(d.gget('halfmove'),d.i32(80)),d.lt(d.abs32(d.get('ttVal')),d.i32(MATE_BOUND))),
                andThen(d.and(d.or(d.eq(d.get('ttFlag'),d.i32(1)),d.eq(d.get('ttFlag'),d.i32(3))),
                  d.eq(d.shru(d.get('ttWord2'),d.i32(16)),d.gget('searchAge'))),
                  d.and(d.ge(d.get('ttDepth'),d.sub(d.get('depth'),d.i32(2))),
                    d.le(d.get('ttVal'),d.sub(d.get('beta'),d.i32(24))))))))),[
          d.set('oppEvidence',d.i32(1))
        ]),
        // Optional exact PV reuse.`);
fs.writeFileSync(file,s);
