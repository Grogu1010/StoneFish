'use strict';
// Exact insufficient-material detection using already-maintained bitboards.
// Same rules as the scalar control: no pawns, rooks or queens; at most
// one minor, or bishops exclusively on one square color.
const fs=require('node:fs'),path=require('node:path');
const p=path.resolve(__dirname,'wasm_v64_search.cjs');
const src=fs.readFileSync(p,'utf8');
const start=src.indexOf("  b.addFunc('isInsufficientMaterial'");
const end=src.indexOf('  // 4. isStalemateNoMoves',start);
if(start<0||end<0)throw Error('Insufficient material anchor mismatch');
const replacement=`  b.addFunc('isInsufficientMaterial', [], T_I32, [
    ['minors', T_I64], ['knights', T_I64]
  ], () => d.seq(
    d.if_(d.i64_ne(d.i64_or(
      d.i64_or(d.gget('wPawns'),d.gget('bPawns')),
      d.i64_or(d.i64_or(d.gget('wRooks'),d.gget('bRooks')),d.i64_or(d.gget('wQueens'),d.gget('bQueens')))),d.i64(0n)),[d.ret(d.i32(0))]),
    d.set('knights',d.i64_or(d.gget('wKnights'),d.gget('bKnights'))),
    d.set('minors',d.i64_or(d.get('knights'),d.i64_or(d.gget('wBishops'),d.gget('bBishops')))),
    d.if_(d.le(d.popcnt64(d.get('minors')),d.i32(1)),[d.ret(d.i32(1))]),
    d.if_(d.i64_ne(d.get('knights'),d.i64(0n)),[d.ret(d.i32(0))]),
    d.or(d.i64_eqz(d.i64_and(d.get('minors'),d.i64(0x55aa55aa55aa55aan))),
         d.i64_eqz(d.i64_and(d.get('minors'),d.i64(BigInt.asIntN(64,0xaa55aa55aa55aa55n)))))
  ), process.env.STONEFISH_V65_MATERIAL_TEST==='1');

`;
fs.writeFileSync(p,src.slice(0,start)+replacement+src.slice(end));
console.log('Bitboard material predicate applied.');
