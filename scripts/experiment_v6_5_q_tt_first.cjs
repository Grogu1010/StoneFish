'use strict';
// Qsearch already ranks its cached best move above every other move.
// Try that move after generation and delta filtering, but before scoring
// all alternatives. If it cuts off, avoid those scores entirely. On
// failure, swap it to slot zero exactly as the original picker did,
// score the remaining position's candidates and continue at slot one.
// Recursive qsearch does not update quiet/capture history tables.
const fs=require('node:fs'),path=require('node:path');
const p=path.resolve(__dirname,'wasm_v64_search.cjs');
const s=fs.readFileSync(p,'utf8');
const start=s.indexOf("  b.addFunc('qsearch'"),end=s.indexOf('  // 14. runProbCut',start);
if(start<0||end<0)throw Error('Missing qsearch section');
let q=s.slice(start,end);
function patch(from,to){if(q.split(from).length!==2)throw Error('Q-TT-first anchor mismatch '+from);q=q.replace(from,to);}
const locals="['legalCount', T_I32], ['bestQScore', T_I32], ['bestQMove', T_I32], ['score', T_I32]";
patch(locals,locals+", ['qFirstDone', T_I32]");
const scoreBlock=`    d.if_(d.gt(d.get('filtered'), d.i32(0)), [
      d.call('scoreMoves', d.get('ply'), d.get('filtered'), d.get('ttBestQ'), d.i32(0), d.i32(1))
    ]),
`;
patch(scoreBlock,'');
const moveStart=q.indexOf("        d.if_(d.call('makeMove', d.get('m'), d.get('ply'), d.get('inCheck')), [",q.indexOf("d.blockL('qCapturesDone'"));
const close="\n        ])\n      )\n    ]),";
const moveEnd=q.indexOf(close,moveStart);
if(moveStart<0||moveEnd<0)throw Error('Q capture search body missing');
const moveBody=q.slice(moveStart,moveEnd+"\n        ])".length);
const before="    d.blockL('qCapturesDone', [";
const stage=`    d.set('qFirstDone',d.i32(0)),
    d.if_(d.ne(d.get('ttBestQ'),d.i32(0)),[
      d.blockL('qTTFound',[
        d.for_('i',d.i32(0),d.lt(d.get('i'),d.get('filtered')),d.add(d.get('i'),d.i32(1)),
          d.set('mPtr',d.add(d.get('base'),d.shl(d.get('i'),d.i32(2)))),
          d.if_(d.eq(d.ld32(d.get('mPtr'),0),d.get('ttBestQ')),[
            d.set('m',d.get('ttBestQ')),
            d.st32(d.get('mPtr'),d.ld32(d.get('base'),0),0),
            d.st32(d.get('base'),d.get('m'),0),
            d.set('qFirstDone',d.i32(1)),
`+moveBody+`,
            d.brL('qTTFound')
          ])
        )
      ])
    ]),
    d.if_(d.gt(d.get('filtered'),d.get('qFirstDone')),[
      d.call('scoreMoves',d.get('ply'),d.get('filtered'),d.get('ttBestQ'),d.i32(0),d.i32(1))
    ]),
`;
patch(before,stage+before);
patch("      d.set('mPtr', d.get('base')),\n      d.for_('i', d.i32(0), d.lt(d.get('i'), d.get('filtered'))",
      "      d.set('mPtr', d.add(d.get('base'),d.shl(d.get('qFirstDone'),d.i32(2)))),\n      d.for_('i', d.get('qFirstDone'), d.lt(d.get('i'), d.get('filtered'))");
fs.writeFileSync(p,s.slice(0,start)+q+s.slice(end));
console.log('Qsearch cached move staged before scoring.');
