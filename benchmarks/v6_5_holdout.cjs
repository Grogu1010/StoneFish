'use strict';
// Frozen before final candidate selection. No engine score or result was used
// to choose these common opening continuations. Each position is played twice.
const {createHash}=require('node:crypto');
const families=[
 ['Ruy Lopez','e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6',[
  'e1g1 f8e7','d2d3 b7b5','b1c3 b7b5','d2d4 e5d4','c2c3 f8e7']],
 ['Italian','e2e4 e7e5 g1f3 b8c6 f1c4 f8c5',[
  'c2c3 g8f6','d2d3 g8f6','e1g1 g8f6','b1c3 g8f6','b2b4 c5b4']],
 ['Najdorf','e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6',[
  'c1g5 e7e6','c1e3 e7e5','f1c4 e7e6','f2f3 e7e5','f1e2 e7e5']],
 ['French','e2e4 e7e6 d2d4 d7d5 b1c3 g8f6',[
  'e4e5 f6d7','c1g5 f8e7','e4d5 e6d5','f1d3 c7c5','g1f3 f8b4']],
 ['Caro-Kann','e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4',[
  'c8f5 e4g3 f5g6','g8f6 e4f6 e7f6','b8d7 g1f3 g8f6','e7e6 g1f3 g8f6','g7g6 g1f3 f8g7']],
 ['Queens Gambit Declined','d2d4 d7d5 c2c4 e7e6 b1c3 g8f6',[
  'c1g5 f8e7','g1f3 f8e7','c4d5 e6d5','c1f4 c7c5','e2e3 c7c5']],
 ['Slav','d2d4 d7d5 c2c4 c7c6 g1f3 g8f6',[
  'b1c3 d5c4','e2e3 c8f5','c4d5 c6d5','d1c2 g7g6','b2b3 c8f5']],
 ['Nimzo-Indian','d2d4 g8f6 c2c4 e7e6 b1c3 f8b4',[
  'e2e3 e8g8','d1c2 d7d5','a2a3 b4c3','f2f3 d7d5','g1f3 e8g8']],
 ['Kings Indian','d2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6',[
  'g1f3 e8g8','f2f3 e8g8','f1e2 e8g8','c1g5 e8g8','f2f4 e8g8']],
 ['English','c2c4 e7e5 b1c3 g8f6',[
  'g2g3 d7d5 c4d5 f6d5','g1f3 b8c6 g2g3 f8b4','e2e3 f8b4 d1c2 e8g8','d2d3 f8b4 c1d2 e8g8','g2g3 b8c6 f1g2 f8b4']]
];
const openings=families.flatMap(([family,prefix,tails])=>tails.map(tail=>({family,opening:prefix+' '+tail})));
const games=openings.flatMap(({family,opening},i)=>[1,-1].map((zeroSide,j)=>({id:1001+i*2+j,opening,zeroSide,family})));
const bookHash=createHash('sha256').update(JSON.stringify(games)).digest('hex');
module.exports={games,bookHash};
