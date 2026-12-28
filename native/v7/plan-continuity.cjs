'use strict';
// Carry ordering information across a real turn, never an analysis branch.
module.exports=function continuity(src){
  function patch(a,b){
    if(!src.includes(a))throw Error('Missing continuity hook '+a);
    src=src.replace(a,b);
  }
  patch('function search(game, options = {}) {',`let previous=null;
    function search(game, options = {}) {
      const last=previous;
      previous=null;`);
  patch('// Start cold so earlier games and unrelated searches cannot change the tree.','// Only a verified two-ply continuation can reuse search memory.');
  patch('if (deterministic || nodeLimit !== null) {',`const h=game.historyStack, own=h.at(-2), reply=h.at(-1);
      const reuse=!!(confidence && last && last.game===game && h.length===last.ply+2 &&
        last.phase===(options.phase??6) && last.tail===h.at(-3) &&
        own?.repKey && reply?.repKey===game.fastPositionKey() &&
        own.move.from===last.from && own.move.to===last.to &&
        (own.move.promotion||0)===last.promotion && own.repKey===last.after);
      if(reuse){
        // The 8 MiB two-way TT has 16-byte entries. Keep the position tag,
        // raw static eval and suggested move. Erase search score and all
        // bound/PV bits because repetition, draw value and ply have changed.
        // Flag 8 means occupied, no bound. Signed depth -128 cannot cut off.
        for(let j=(0x600000>>>2)+3;j<(0xe00000>>>2);j+=4){
          if(!(memI32[j]&0xff00))continue;
          memI32[j-1]&=0xffff0000;
          memI32[j]=0x0880;
        }
      }else if (deterministic || nodeLimit !== null) {`);
  patch('const searchInfo = {','const searchInfo = { reuse,');
  patch('return { move: decodeMoveToPublic(game, bestMove), search: searchInfo };',`if(confidence){
        const m=plan.rows.find(r=>r.word===bestMove)?.plan.m;
        if(m){
          const tail=h.at(-1),ply=h.length;
          game._applyRaw(m,false);
          try{
            previous={game,ply,tail,from:m.from,to:m.to,promotion:m.promotion||0,
              phase:options.phase??6,after:game.fastPositionKey()};
          }finally{game._undoRaw();}
        }
      }
      return { move: decodeMoveToPublic(game, bestMove), search: searchInfo };`);
  patch('stonefishV67ResetSearch() {','stonefishV67ResetSearch() { previous=null;');
  return src;
};
