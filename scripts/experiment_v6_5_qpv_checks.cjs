'use strict';
// At the initial full-window quiescence horizon, examine legal quiet
// checking moves after captures in tactically relevant positions.
// Limit to one quiet-check layer and keep the original work limits.
// A check is never accepted merely because a pre-move hint says so.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs');
let src=fs.readFileSync(p,'utf8');
const start=src.indexOf("  b.addFunc('qsearch'"),end=src.indexOf('  // 14.',start);
if(start<0||end<0)throw Error('qsearch missing');
let s=src.slice(start,end);
function patch(a,b){if(s.split(a).length!==2)throw Error('QPVChecks anchor '+a);s=s.replace(a,b);}
patch("['legalCount', T_I32], ['bestQScore'", "['qChecks', T_I32], ['legalCount', T_I32], ['bestQScore'");
patch("d.set('usedLazy', d.i32(0)),","d.set('usedLazy', d.i32(0)),\n    d.set('qChecks',d.i32(0)),");
patch("d.if_(d.gt(d.get('standPat'), d.get('alpha')), [d.set('alpha', d.get('standPat'))]),",`d.set('qChecks',d.and(d.and(d.get('isPV'),d.eq(d.get('qDepth'),d.i32(7))),
        d.and(d.ge(d.gget('incPhase'),d.i32(8)),d.and(d.eqz(d.get('usedLazy')),
          d.ge(d.get('standPat'),d.sub(d.get('alpha'),d.i32(100))))))),
      d.if_(d.gt(d.get('standPat'), d.get('alpha')), [d.set('alpha', d.get('standPat'))]),`);
patch("d.if_(d.eqz(d.get('filtered')), [d.ret(d.get('alpha'))])","d.if_(d.and(d.eqz(d.get('filtered')),d.eqz(d.get('qChecks'))), [d.ret(d.get('alpha'))])");
const tail="    d.if_(d.and(d.ne(d.get('inCheck'), d.i32(0)), d.eqz(d.get('legalCount'))),";
patch(tail,`    d.if_(d.get('qChecks'),[
      d.set('count',d.call('generateQuietMoves',d.get('ply'))),
      d.set('base',d.shl(d.get('ply'),d.i32(8))),
      d.for_('i',d.i32(0),d.lt(d.get('i'),d.get('count')),d.add(d.get('i'),d.i32(1)),
        d.set('m',h.ld32A(M.moveBuf,d.add(d.get('base'),d.get('i')))),
        d.if_(d.or(d.call('quietGivesCheckBeforeMake',d.get('m')),d.ne(d.and(d.shru(d.get('m'),d.i32(21)),d.i32(12)),d.i32(0))),[
          d.if_(d.call('makeMove',d.get('m'),d.get('ply'),d.i32(0)),[
            d.if_(checkChild(d.add(d.get('ply'),d.i32(1))),[
              d.set('score',d.neg(d.call('qsearch',d.neg(d.get('beta')),d.neg(d.get('alpha')),d.add(d.get('ply'),d.i32(1)),d.i32(6)))),
              d.call('unmakeMove',d.get('m'),d.get('ply')),
              d.if_(d.gget('abortSearch'),[d.ret(d.get('alpha'))]),
              d.if_(d.ge(d.get('score'),d.get('beta')),[d.ret(d.get('score'))]),
              d.if_(d.gt(d.get('score'),d.get('bestQScore')),[
                d.set('bestQScore',d.get('score')),d.set('bestQMove',d.get('m')),
                d.if_(d.gt(d.get('score'),d.get('alpha')),[d.set('alpha',d.get('score'))])
              ])
            ],[d.call('unmakeMove',d.get('m'),d.get('ply'))])
          ])
        ])
      )
    ]),
`+tail);
fs.writeFileSync(p,src.slice(0,start)+s+src.slice(end));
