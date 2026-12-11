'use strict';
// At the first two quiescence layers in small pure pawn endings,
// do not assume that passing is legal. Search actual legal moves.
// No solved positions, no tablebase, no change to game termination rules.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs');
let src=fs.readFileSync(p,'utf8');
const start=src.indexOf("  b.addFunc('qsearch'"),end=src.indexOf('  // 14.',start);
if(start<0||end<0)throw Error('Missing qsearch');
let s=src.slice(start,end);
function patch(a,b){if(s.split(a).length!==2)throw Error('PawnHorizon anchor '+a);s=s.replace(a,b);}
const key="    d.set('rawStandPat', d.i32(32767)),";
const expansion=`    // A quiet king or pawn move can be compulsory in a zugzwang.
    d.if_(d.and(d.and(d.ge(d.get('qDepth'),d.i32(6)),d.eqz(d.gget('incPhase'))),
      d.le(d.popcnt64(d.i64_or(d.gget('wPawns'),d.gget('bPawns'))),d.i32(4))),[
      d.set('count',d.call('generatePseudoMoves',d.get('ply'),d.i32(0))),
      d.call('scoreMoves',d.get('ply'),d.get('count'),d.get('ttBestQ'),d.i32(0),d.i32(0)),
      d.set('base',d.shl(d.get('ply'),d.i32(8))),
      d.set('legalCount',d.i32(0)),
      d.set('bestQScore',d.i32(-INF)),
      h.st64A(M.repPathHash,d.get('ply'),d.gget('hash')),
      d.for_('i',d.i32(0),d.lt(d.get('i'),d.get('count')),d.add(d.get('i'),d.i32(1)),
        d.set('m',d.ifVal(d.lt(d.add(d.get('i'),d.i32(1)),d.get('count')),T_I32,
          d.call('pickNextMove',d.get('ply'),d.get('i'),d.get('count')),
          h.ld32A(M.moveBuf,d.add(d.get('base'),d.get('i'))))),
        d.if_(d.call('makeMove',d.get('m'),d.get('ply'),d.get('inCheck')),[
          d.set('legalCount',d.add(d.get('legalCount'),d.i32(1))),
          d.set('score',d.neg(d.call('qsearch',d.neg(d.get('beta')),d.neg(d.get('alpha')),
            d.add(d.get('ply'),d.i32(1)),d.sub(d.get('qDepth'),d.i32(1))))),
          d.call('unmakeMove',d.get('m'),d.get('ply')),
          d.if_(d.gget('abortSearch'),[d.ret(d.get('alpha'))]),
          d.if_(d.ge(d.get('score'),d.get('beta')),[d.ret(d.get('score'))]),
          d.set('bestQScore',d.max32(d.get('bestQScore'),d.get('score'))),
          d.set('alpha',d.max32(d.get('alpha'),d.get('score')))
        ])
      ),
      d.if_(d.eqz(d.get('legalCount')),[d.ret(d.ifVal(d.get('inCheck'),T_I32,d.add(d.i32(-MATE_SCORE),d.get('ply')),d.i32(0)))]),
      d.ret(d.get('bestQScore'))
    ]),
`;
patch(key,expansion+key);
fs.writeFileSync(p,src.slice(0,start)+s+src.slice(end));
