'use strict';
// CI-only patch: audit ordinary quiet-move checks, optionally fix the
// discovered-check hint using post-move occupancy and actual sliders.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs'),bp=path.join(__dirname,'build_v6_4.cjs');
let s=fs.readFileSync(p,'utf8'),b=fs.readFileSync(bp,'utf8');
function patch(src,a,c){if(src.split(a).length!==2)throw Error('QuietCheck anchor '+a);return src.replace(a,c);}
const start=s.indexOf("  b.addFunc('quietGivesCheckBeforeMake'"),end=s.indexOf('  // 13. qsearch',start);
if(start<0||end<0)throw Error('quiet check bounds');
let q=s.slice(start,end);
const mode=process.argv[2];
if(!['control','candidate','production'].includes(mode))throw Error('mode');
if(mode!=='control'){
 const a=q.indexOf("      d.set('myNp',");
 const z=q.indexOf("    ]),\n    d.i32(0)",a);
 if(a<0||z<0)throw Error('discovery block');
 q=q.slice(0,a)+`      // Only a real same-side slider can give a discovered check.
      // Remove the moving piece from the slider set (direct check was
      // handled above) and include the destination as a possible blocker.
      d.set('myNp',d.i64_and(
        d.ifVal(d.eq(d.gget('side'),d.i32(1)),T_I64,
          d.ifVal(d.eq(d.get('lt'),d.i32(1)),T_I64,d.i64_or(d.gget('wBishops'),d.gget('wQueens')),d.i64_or(d.gget('wRooks'),d.gget('wQueens'))),
          d.ifVal(d.eq(d.get('lt'),d.i32(1)),T_I64,d.i64_or(d.gget('bBishops'),d.gget('bQueens')),d.i64_or(d.gget('bRooks'),d.gget('bQueens')))),
        d.not64(d.bit64(d.get('from'))))),
      d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('myNp'),
        d.ifVal(d.eq(d.get('lt'),d.i32(1)),T_I64,h.ld64A(M.DIAG_MASK,d.get('oppKing')),h.ld64A(M.ORTH_MASK,d.get('oppKing')))))),[
        d.set('allOcc',d.i64_or(d.i64_and(d.get('allOcc'),d.not64(d.bit64(d.get('from')))),d.bit64(d.get('to')))),
        d.if_(d.eqz(d.i64_eqz(d.i64_and(d.get('myNp'),
          d.ifVal(d.eq(d.get('lt'),d.i32(1)),T_I64,d.call('bishopAttacks',d.get('oppKing'),d.get('allOcc')),d.call('rookAttacks',d.get('oppKing'),d.get('allOcc')))))),[
          d.ret(d.i32(1))
        ])
      ])
`+q.slice(z);
}
s=s.slice(0,start)+q+s.slice(end);
if(mode==='production'){fs.writeFileSync(p,s);process.exit(0);}
s=patch(s,"  b.addFunc('getNodeCount'","  b.addFunc('debugQuietCheck',[['m',T_I32]],T_I32,[],()=>d.call('quietGivesCheckBeforeMake',d.get('m')),true);\n  b.addFunc('getNodeCount'");
b=patch(b,"  let checkedMoves = 0;","  let quietTotal=0,quietFalsePositive=0,quietFalseNegative=0;\n  const quietExamples=[];\n  let checkedMoves = 0;");
b=patch(b,"  for (const game of checkPositions) {",`  const devFixtures=require('../benchmarks/v6_5_positional_calibration_fixtures.json').fixtures;
  for(const f of devFixtures){
    const g=new ctx.Chess();
    for(const m of [f.opening,f.moves].filter(Boolean).join(' ').split(' ')){
      if(!g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}))throw Error('Invalid recorded move '+m);
    }
    if(!g.game_over())checkPositions.push(g);
  }
  for (const game of checkPositions) {`);
b=patch(b,"      if (!w.makeMove(m, 0, checked))", "      const quiet=!(m&0x1f8000)&&!((m>>>21)&14)&&!game._isAttacked(game.kingSq[-game.side],game.side);\n      const beforeFen=quiet?game.fen():null;\n      const quietHint=quiet?w.debugQuietCheck(m):null;\n      if (!w.makeMove(m, 0, checked))");
b=patch(b,"      const expected = Number(game.in_check());",`      const expected = Number(game.in_check());
      if(quiet){
        quietTotal++;
        if(quietHint!==expected){
          if(quietHint)quietFalsePositive++;else quietFalseNegative++;
          if(quietExamples.length<12)quietExamples.push({fen:beforeFen,from:raw.from,to:raw.to,hint:quietHint,expected});
        }
      }`);
b=patch(b,"  console.log('Check detector parity: '",`  console.log(JSON.stringify({type:'quiet-check-audit',mode:'${mode}',quietTotal,quietFalsePositive,quietFalseNegative,examples:quietExamples}));
  if('${mode}'==='candidate'&&(quietFalsePositive||quietFalseNegative))throw Error('Exact ordinary quiet-check mismatch');
  console.log('Check detector parity: '`);
fs.writeFileSync(p,s);fs.writeFileSync(bp,b);
