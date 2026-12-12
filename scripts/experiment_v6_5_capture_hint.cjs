'use strict';
// Enhanced transposition ordering, NOT an early TT cutoff. A promising
// cached opponent upper bound can promote an ordinary legal capture.
// Normal alpha-beta still searches the move and verifies any cutoff.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b)}
function native() {
  const layout=path.join(__dirname,'wasm_v64_layout.cjs');
  let l=fs.readFileSync(layout,'utf8');
  l=once(l,"['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['captureHintProbes', 0], ['captureHints', 0],");
  fs.writeFileSync(layout,l);
  const file=path.join(__dirname,'wasm_v64_search.cjs');
  let s=fs.readFileSync(file,'utf8');
  s=once(s,"  b.addFunc('alphaBeta',",`  b.addFunc('boostTTChildCaptures', [
    ['ply',T_I32],['count',T_I32],['depth',T_I32],['beta',T_I32],['triedTT',T_I32]
  ],T_VOID,[
    ['i',T_I32],['slot',T_I32],['base',T_I32],['m',T_I32],['score',T_I32],
    ['ttBucket',T_I32],['ttPtr',T_I32],['ttPtr2',T_I32],['ttTag',T_I32],
    ['ttHit',T_I32],['w2',T_I32],['fl2',T_I32],['ttWord2',T_I32],['flag',T_I32],
    ['ttVal',T_I32],['probes',T_I32],['found',T_I32]
  ],()=>d.seq(
    d.set('base',d.shl(d.get('ply'),d.i32(8))),
    d.set('probes',d.i32(0)),d.set('found',d.i32(0)),
    d.for_('i',d.i32(0),d.and(d.lt(d.get('i'),d.get('count')),d.and(d.lt(d.get('probes'),d.i32(6)),d.eqz(d.get('found')))),d.add(d.get('i'),d.i32(1)),
      d.set('slot',d.add(d.get('base'),d.get('i'))),
      d.set('m',h.ld32A(M.moveBuf,d.get('slot'))),
      d.set('score',h.ld32A(M.scoreBuf,d.get('slot'))),
      d.if_(d.and(d.ne(d.get('m'),d.get('triedTT')),d.and(d.gt(d.get('score'),d.i32(0)),
        d.ne(d.and(d.shru(d.get('m'),d.i32(15)),d.i32(7)),d.i32(0)))),[
        d.set('probes',d.add(d.get('probes'),d.i32(1))),
        d.gset('captureHintProbes',d.add(d.gget('captureHintProbes'),d.i32(1))),
        d.if_(d.call('makeMove',d.get('m'),d.get('ply'),d.i32(0)),[
          emitTTProbe(),
          d.if_(d.and(d.get('ttHit'),d.and(d.eqz(d.gget('halfmove')),
            d.and(d.eq(d.shru(d.get('ttWord2'),d.i32(16)),d.gget('searchAge')),
              d.and(d.ge(d.shr(d.shl(d.get('ttWord2'),d.i32(24)),d.i32(24)),d.sub(d.get('depth'),d.i32(1))),
                d.or(d.eq(d.get('flag'),d.i32(1)),d.eq(d.get('flag'),d.i32(3))))))),[
            d.set('ttVal',d.ld16s(d.get('ttPtr'),8)),
            d.if_(d.and(d.lt(d.abs32(d.get('ttVal')),d.i32(MATE_BOUND)),
              d.le(d.get('ttVal'),d.neg(d.get('beta')))),[
              h.st32A(M.scoreBuf,d.get('slot'),d.add(d.get('score'),d.i32(30000000))),
              d.set('found',d.i32(1)),
              d.gset('captureHints',d.add(d.gget('captureHints'),d.i32(1)))
            ])
          ]),
          d.call('unmakeMove',d.get('m'),d.get('ply'))
        ])
      ])
    )
  ),true);

  b.addFunc('alphaBeta',`);
  const a=s.indexOf("  b.addFunc('alphaBeta',"),z=s.indexOf("  b.addFunc('searchDepth',",a);
  let q=s.slice(a,z);
  const anchor="      d.call('scoreMoves', d.get('ply'), d.get('capCount'), d.get('triedTT'), d.get('prevMove'), d.i32(0)),";
  q=once(q,anchor,anchor+`\n      d.if_(d.and(d.ge(d.get('depth'),d.i32(8)),d.and(d.gt(d.get('capCount'),d.i32(1)),
        d.and(d.get('cutNode'),d.and(d.eqz(d.get('isPV')),d.and(d.eqz(d.get('inCheck')),
          d.and(d.eqz(d.get('excludedMove')),d.and(d.lt(d.gget('nullPly'),d.i32(0)),
            d.lt(d.abs32(d.get('beta')),d.i32(MATE_BOUND))))))))),[
        d.call('boostTTChildCaptures',d.get('ply'),d.get('capCount'),d.get('depth'),d.get('beta'),d.get('triedTT'))
      ]),`);
  s=s.slice(0,a)+q+s.slice(z);
  const prep=s.indexOf("  b.addFunc('prepareSearch',");
  assert.ok(prep>=0);
  s=s.slice(0,prep)+once(s.slice(prep),"    d.gset('nodeCount', d.i32(0)),","    d.gset('nodeCount', d.i32(0)),\n    d.gset('captureHintProbes',d.i32(0)),d.gset('captureHints',d.i32(0)),");
  s=once(s,"  // 21. Utility / stats / reset exports",`  b.addFunc('getCaptureHints',[],T_I32,[],()=>d.gget('captureHints'),true);
  b.addFunc('getCaptureHintProbes',[],T_I32,[],()=>d.gget('captureHintProbes'),true);

  // 21. Utility / stats / reset exports`);
  fs.writeFileSync(file,s);
}
function wrapper(parent,rebuilt,output) {
 const marker=/(\/\* __WASM_B64_START__ \*\/\s*')[^']*('\s*\/\* __WASM_B64_END__ \*\/)/;
 const p=fs.readFileSync(parent,'utf8'),n=fs.readFileSync(rebuilt,'utf8'),m=n.match(marker);
 assert.ok(m&&marker.test(p));
 const b64=m[0].slice(m[1].length,-m[2].length);
 const wasm=Buffer.from(b64,'base64');assert.ok(WebAssembly.validate(wasm));
 assert.ok(WebAssembly.Module.exports(new WebAssembly.Module(wasm)).some(x=>x.name==='getCaptureHints'));
 let s=p.replace(marker,(_,a,b)=>a+b64+b);
 s=once(s,'        nodes: totalNodes,','        nodes: totalNodes,\n        captureHints: W.getCaptureHints(), captureHintProbes: W.getCaptureHintProbes(),');
 fs.writeFileSync(output,s);
}
if(process.argv[2]==='--native')native();
else if(process.argv[2]==='--wrapper')wrapper(...process.argv.slice(3));
else throw Error('expected --native or --wrapper');
