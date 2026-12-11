'use strict';
// Pawn-only zugzwang protection. Ordinary forward pruning assumes that
// standing pat or ignoring a quiet move is safe; king opposition can
// violate that assumption. Protect only pure pawn positions with <=6
// pawns. All moves still come from live search, within normal budgets.
const fs=require('node:fs'),path=require('node:path');
const p=path.resolve(__dirname,'wasm_v64_search.cjs');
let src=fs.readFileSync(p,'utf8');
const start=src.indexOf("  b.addFunc('alphaBeta'"),end=src.indexOf('  // 16.',start);
if(start<0||end<0)throw Error('Missing alphaBeta');
let s=src.slice(start,end);
function patch(from,to,n=1){if(s.split(from).length!==n+1)throw Error('PawnGuard anchor mismatch '+from);s=s.replaceAll(from,to);}
patch("['cIdx', T_I32], ['cOld', T_I32],","['pawnCritical', T_I32], ['cIdx', T_I32], ['cOld', T_I32],");
patch("d.set('ttBest', d.i32(0)),",`d.set('pawnCritical',d.and(d.eqz(d.gget('incPhase')),
      d.le(d.popcnt64(d.i64_or(d.gget('wPawns'),d.gget('bPawns'))),d.i32(6)))),
    d.set('ttBest', d.i32(0)),`);
patch("d.if_(normalClock(d.and(d.get('isNotMopup'), d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND)))), [",
      "d.if_(normalClock(d.and(d.eqz(d.get('pawnCritical')),d.and(d.get('isNotMopup'), d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND))))), [");
patch("d.if_(d.and(d.eqz(d.get('lazyFutility')), d.and(d.le(d.get('depth'), d.i32(6)), d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND)))), [",
      "d.if_(d.and(d.eqz(d.get('pawnCritical')),d.and(d.eqz(d.get('lazyFutility')), d.and(d.le(d.get('depth'), d.i32(6)), d.lt(d.abs32(d.get('beta')), d.i32(MATE_BOUND))))), [");
patch("// Razoring\n      d.if_(d.eqz(d.get('lazyFutility')), [","// Razoring\n      d.if_(d.and(d.eqz(d.get('pawnCritical')),d.eqz(d.get('lazyFutility'))), [");
patch("d.set('k1', h.ld32A(M.killer1, d.get('ply'))),",`d.if_(d.get('pawnCritical'),[
        d.set('canFutility',d.i32(0)),d.set('lmpLimit',d.i32(999)),d.set('histPruneThresh',d.i32(-999999))
      ]),
      d.set('k1', h.ld32A(M.killer1, d.get('ply'))),`);
patch("d.set('lmrDepthPre', d.sub(d.sub(d.get('depth'), d.i32(1)), d.get('preRed'))),",
      "d.if_(d.get('pawnCritical'),[d.set('preRed',d.min32(d.get('preRed'),d.i32(1)))]),\n                  d.set('lmrDepthPre', d.sub(d.sub(d.get('depth'), d.i32(1)), d.get('preRed'))),");
patch("d.if_(d.and(d.and(d.eqz(d.get('isPV')), d.le(d.get('lmrDepthPre'), d.i32(2))),",
      "d.if_(d.and(d.and(d.eqz(d.get('pawnCritical')),d.and(d.eqz(d.get('isPV')), d.le(d.get('lmrDepthPre'), d.i32(2)))),");
patch("d.set('score', d.neg(d.call('alphaBeta', d.sub((process.env.STONEFISH_V65_PASSER_EXT",
      "d.if_(d.get('pawnCritical'),[d.set('reduction',d.min32(d.get('reduction'),d.i32(1)))]),\n              d.set('score', d.neg(d.call('alphaBeta', d.sub((process.env.STONEFISH_V65_PASSER_EXT");
src=src.slice(0,start)+s+src.slice(end);
const root="d.set('reduceRootMoves', h.ld32A(M.params, d.i32(11))),";
if(src.split(root).length!==2)throw Error('root guard anchor');
src=src.replace(root,root+"\n    d.if_(d.eqz(d.gget('incPhase')),[d.set('reduceRootMoves',d.i32(0))]),");
fs.writeFileSync(p,src);
console.log('Pawn-only low-material pruning guards enabled.');
