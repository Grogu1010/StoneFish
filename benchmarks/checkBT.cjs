'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
function player(file){
 const c=vm.createContext({atob,Buffer,console,performance});
 for(const name of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra',file])
  vm.runInContext(fs.readFileSync(name+'.js','utf8'),c);
 const Chess=vm.runInContext('Chess',c),e=c.createStonefishV67Engine();
 assert.equal(c.ARMX_1_6.version,'1.6');
 return fen=>e.stonefishV67EvaluateRaw(new Chess(fen));
}
const a=player('diagonal'),b=player('v6_7');
function check(fen,expected){
 const delta=b(fen)-a(fen);
 assert(Math.abs(delta-expected)<=1,'Expected '+expected+' but got '+delta+' '+fen);
}
check('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',0);
check('rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2',40);
check('rnb1kbnr/pppp1ppp/8/4p3/4P2q/8/PPPP1PPP/RNBQKBNR w KQkq - 1 3',40);
check('rnbqkbnr/pppp1ppp/8/4p2Q/4P3/2N5/PPPP1PPP/R1B1KBNR b KQkq - 1 3',30);
check('4k3/8/8/4Q3/8/2B5/8/4K3 b - - 0 1',0);
check('4k3/8/8/8/1P6/2P5/8/4KB2 w - - 0 1',0);
console.log('Development checks passed for both sides, partial development, home queen and endgames');
