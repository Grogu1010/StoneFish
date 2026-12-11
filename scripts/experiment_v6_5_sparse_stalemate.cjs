'use strict';
// Isolated experiment. Detect sparse non-bare stalemate before stand-pat.
// Diagnostic export is always available in these CI-only builds.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs');
let s=fs.readFileSync(p,'utf8');
function replace(a,b){if(s.split(a).length!==2)throw Error('Stalemate anchor mismatch '+a);s=s.replace(a,b);}
const mode=process.argv[2];
if(mode==='candidate'||mode==='production'){
  const a="  // 5. isPseudoLegal(m) -> i32";
  replace(a,`  // Exact legal-move existence for a suspected sparse stalemate.
  b.addFunc('hasAnyLegalSparseMove',[['ply',T_I32]],T_I32,[
    ['count',T_I32],['base',T_I32],['i',T_I32],['m',T_I32]
  ],()=>d.seq(
    d.set('count',d.call('generatePseudoMoves',d.get('ply'),d.i32(0))),
    d.set('base',d.shl(d.get('ply'),d.i32(8))),
    d.for_('i',d.i32(0),d.lt(d.get('i'),d.get('count')),d.add(d.get('i'),d.i32(1)),
      d.set('m',h.ld32A(M.moveBuf,d.add(d.get('base'),d.get('i')))),
      d.if_(d.call('makeMove',d.get('m'),d.get('ply'),d.i32(0)),[
        d.call('unmakeMove',d.get('m'),d.get('ply')),d.ret(d.i32(1))
      ])
    ),d.i32(0)
  ));
`+a);
  const old="        d.if_(d.call('isStalemateNoMoves', d.get('myKing')), [d.ret(d.i32(0))])\n      ]),";
  replace(old,old.slice(0,-3)+`], [
        d.if_(andThen(d.le(d.popcnt64(d.i64_or(d.gget('wOcc'),d.gget('bOcc'))),d.i32(6)),
          d.call('isStalemateNoMoves',d.get('myKing'))),[
          d.if_(d.eqz(d.call('hasAnyLegalSparseMove',d.get('ply'))),[d.ret(d.i32(0))])
        ])
      ]),`);
}else if(mode!=='control')throw Error('Expected control, candidate or production');
if(mode==='production'){fs.writeFileSync(p,s);process.exit(0);}
const anchor="  b.addFunc('getNodeCount'";
replace(anchor,`  b.addFunc('debugSparseQ',[['alpha',T_I32],['beta',T_I32]],T_I32,[],()=>d.call('qsearch',d.get('alpha'),d.get('beta'),d.i32(0),d.i32(0)),true);
`+anchor);
fs.writeFileSync(p,s);
const model=path.join(__dirname,'..','models','v6_5.js');
let js=fs.readFileSync(model,'utf8');
const key="    function matchRawMove(legalList, m) {";
if(js.split(key).length!==2)throw Error('Missing wrapper audit anchor');
fs.writeFileSync(model,js.replace(key,"    scope.__sparseAudit={W,loadFromGame};\n\n"+key));
