'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {rules,openings,newActive,restoreGame,save,score}=require('./plan-match.cjs');
const {ctx,Chess}=rules(),ids=openings(),a=newActive(ctx,Chess,6,0,ids[0]);
const g=restoreGame(ctx,Chess,a);
for(let i=0;i<12&&!g.game_over();i++){
  const raw=g.fastMoves()[0],m=g._publicMove(raw,false);
  a.moves.push([m.from+m.to+(m.promotion||''),10,1,0,0,'verified']);
  g._applyRaw(raw,true);a.position=g.fen();
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-resume-test-')),file=path.join(dir,'state.json');
try{
  save(file,{active:a,rows:[]});const restored=restoreGame(ctx,Chess,JSON.parse(fs.readFileSync(file)).active);
  assert.equal(restored.fen(),g.fen());assert.equal(restored.historyStack.length,g.historyStack.length);
  assert.deepEqual([...restored.positionCounts],[...g.positionCounts]);
  assert.deepEqual(restored.fastMoves(),g.fastMoves());
  assert.throws(()=>restoreGame(ctx,Chess,{...a,position:'wrong'}));
  assert.equal(score([{side:'white',outcome:'white'},{side:'black',outcome:'draw'},{side:'black',outcome:'white'}]).score,50);
  console.log('Checkpoint round-trip, move history, repetition, legal moves, corruption rejection, score passed');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
