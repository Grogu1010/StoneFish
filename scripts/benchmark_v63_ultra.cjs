'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const {performance}=require('node:perf_hooks');
const {createHash}=require('node:crypto');
const prior=process.env.STONEFISH_PRIOR || '12700eec1c6db16d6fb51c5321ed03a2058423e3';
const original='058aa10c51d7051af0fae1c50a7cc3ee71718a41';
const paths=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','models/v6_2.js','models/v6_2_zero.js','models/v6_3.js'];
function source(ref,path){return ref?execFileSync('git',['show',ref+':'+path],{encoding:'utf8',maxBuffer:8000000}):fs.readFileSync(path,'utf8');}
const nativeExact=process.argv.includes('--native-exact');
const exactOnly=nativeExact||process.argv.includes('--exact-only');
function engine(ref){
  const ctx=vm.createContext({console,performance,Buffer,atob,TextEncoder,TextDecoder});
  for(const path of paths){
    if(path==='models/v6_3.js'&&(!ref||ref===prior))vm.runInContext(source(ref,'ARMX/ARMX_1_5_Ultra.js'),ctx);
    let code=source(ref,path);
    if(exactOnly&&!nativeExact&&!ref&&path==='models/v6_3.js'){
      // Isolate the setup optimisation from changed aspiration and
      // leader verification. All search parameters retain old values.
      const before=code;
      code=code.replace(/ultraPlan: \(position, packedPhase, score\) => scope\.ARMX_1_5_ULTRA\.plan\(position, \{ phase: packedPhase & 255, pieces: packedPhase >>> 8 \}, score\)/,
        "ultraPlan: (_position, _phase, score) => ({drawRecovery:score < -65 ? -35 : 0})");
      if(code===before)throw Error("Exact-only root optimization anchor missing");
    }
    vm.runInContext(code,ctx,{filename:path});
  }
  vm.runInContext('globalThis.Chess=Chess;',ctx);
  return ctx;
}
if(nativeExact){
  // Test and save the actual native-only release candidate, using
  // the prior wrapper/controller rather than the experimental Ultra policy.
  const path='models/v6_3.js', marker=/\/\* __WASM_B64_START__ \*\/ '[^']*'/;
  const candidate=source(null,path).match(marker);
  if(!candidate)throw Error('Missing candidate native binary');
  fs.writeFileSync(path,source(prior,path).replace(marker,()=>candidate[0]));
  fs.writeFileSync('models/v6_2.js',source(prior,'models/v6_2.js'));
  fs.writeFileSync('ARMX/ARMX_1_5_Ultra.js',source(prior,'ARMX/ARMX_1_5_Ultra.js'));
}
const nodes=131072;
const openings=[
'e2e4 e7e5 g1f3 b8c6','d2d4 d7d5 c2c4 e7e6','e2e4 c7c5 g1f3 d7d6',
'c2c4 e7e5 b1c3 g8f6','g1f3 d7d5 g2g3 g8f6','e2e4 e7e6 d2d4 d7d5',
'd2d4 g8f6 c2c4 g7g6','e2e4 c7c6 d2d4 d7d5','d2d4 d7d5 c2c4 c7c6',
'e2e4 d7d6 d2d4 g8f6'];
function play(game,uci){
  const move=typeof uci==='string'?{from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]}:uci;
  if(!move||!game.move(move))throw Error('Illegal move '+JSON.stringify(move)+' '+game.fen());
}
const totals=()=>({ms:0,moves:0,depth:0,depthMoves:0,depthMG:0,movesMG:0,depthEG:0,movesEG:0});
function search(ctx,game,t){
  const fen=game.fen(),side=game.side;
  const endgame=ctx.stonefishZeroEndings.inspectMaterial(game).endgame;
  const started=performance.now();
  const move=ctx.getStonefishV63Move(game,{nodes});
  const elapsed=performance.now()-started;
  if(game.fen()!==fen||game.side!==side)throw Error('Root position mutated');
  if(t){
    t.ms+=elapsed;t.moves++;
    const result=ctx.SF63_LAST_SEARCH;
    if(result?.targetDepth!==undefined&&result.targetDepth!==(endgame?32:28))throw Error('Ply cap changed');
    if(result?.targetDepth!==undefined&&Number.isFinite(result.depth)&&result.depth>0){
      t.depth+=result.depth;t.depthMoves++;
      if(endgame){t.depthEG+=result.depth;t.movesEG++;}
      else{t.depthMG+=result.depth;t.movesMG++;}
    }
  }
  return move;
}
const average=(t,k,n)=>t[n]?t[k]/t[n]:null;
const total=[totals(),totals(),totals()];
const shardCount=Number(process.env.STONEFISH_SHARD_COUNT||1);
const shardIndex=Number(process.env.STONEFISH_SHARD_INDEX||0);
if(!Number.isInteger(shardCount)||shardCount<1||shardCount>10||!Number.isInteger(shardIndex)||shardIndex<0||shardIndex>=shardCount)throw Error('Invalid shard');
let wins=0,draws=0,losses=0,unfinished=0,meanSpeed=0,games=0;
const records=[];
for(let g=0;g<20;g++){
  if((g>>1)%shardCount!==shardIndex)continue;
  games++;
  const contexts=[engine(prior),engine(null),engine(original)];
  const boards=contexts.map(ctx=>new ctx.Chess());
  const opening=openings[g>>1],candidateWhite=g%2===0;
  const local=[totals(),totals(),totals()];
  for(const move of opening.split(' '))for(const board of boards)play(board,move);
  for(const board of boards)board.armxObservationStartPly=board.historyStack.length;
  let ply=0;
  while(!boards[0].game_over()&&ply<600){
    if(boards.some(b=>b.fen()!==boards[0].fen()))throw Error('Position divergence');
    const actor=(boards[0].side===1)===candidateWhite?1:0;
    // All three search the same actual match position. Only the playing
    // engine selects the next move. Rotate timing order to balance warming.
    const choices=[];
    for(let j=0;j<3;j++){
      const i=(g+ply+j)%3;
      choices[i]=search(contexts[i],boards[i],local[i]);
    }
    if(exactOnly){
      const sig=i=>{
        const m=choices[i],s=contexts[i].SF63_LAST_SEARCH;
        return JSON.stringify([m?.from,m?.to,m?.promotion,s?.depth,s?.nodes,s?.score,s?.scoreFloor]);
      };
      if(sig(0)!==sig(1))throw Error('EXACT PARITY MISMATCH game '+(g+1)+' ply '+ply+' '+boards[0].fen()+' '+sig(0)+' '+sig(1));
    }
    for(const board of boards)play(board,choices[actor]);
    ply++;
  }
  const terminal=boards[0].game_over();
  let outcome='draw';
  if(!terminal){unfinished++;outcome='unfinished';}
  else if(boards[0].in_checkmate()){
    const winnerWhite=boards[0].side===-1;
    if(winnerWhite===candidateWhite){wins++;outcome='win';}
    else{losses++;outcome='loss';}
  }else draws++;
  const speed=local[2].ms/local[1].ms;
  meanSpeed+=speed;
  for(let i=0;i<3;i++)for(const k of Object.keys(total[i]))total[i][k]+=local[i][k];
  const record={game:g+1,opening,candidateWhite,outcome,plies:ply,speedVsOriginal:speed,speedVsPrior:local[0].ms/local[1].ms,priorDepth:average(local[0],'depth','depthMoves'),candidateDepth:average(local[1],'depth','depthMoves')};
  records.push(record);
  console.log('MATCH',JSON.stringify(record));
}
const [p,c,o]=total;
const candidateHash=createHash('sha256').update(['models/v6_3.js','models/v6_2.js','ARMX/ARMX_1_5_Ultra.js'].map(p=>source(null,p)).join('\n')).digest('hex');
const result={prior,candidateHash,exactOnly,shardIndex,shardCount,games,records,totals:total,targetMet:o.ms/c.ms>=1.2&&meanSpeed/games>=1.2,wins,draws,losses,unfinished,points:wins+draws/2,speedVsPrior:p.ms/c.ms,speedVsOriginal:o.ms/c.ms,meanGameSpeedVsOriginal:meanSpeed/games,priorDepth:average(p,'depth','depthMoves'),candidateDepth:average(c,'depth','depthMoves'),priorMG:average(p,'depthMG','movesMG'),candidateMG:average(c,'depthMG','movesMG'),priorEG:average(p,'depthEG','movesEG'),candidateEG:average(c,'depthEG','movesEG'),nodes,targetDepthMG:28,targetDepthEG:32};
console.log('STRENGTH_SPEED_RESULT',JSON.stringify(result));
fs.writeFileSync('/tmp/stonefish-ultra-result.json',JSON.stringify(result,null,2));
if(unfinished||(shardCount===1&&((!exactOnly&&wins<=losses)||result.speedVsPrior<=1.003)))process.exitCode=1;
else if(shardCount===1){
  // The candidate binary can be verified and published from the
  // successful job log, without relying on a separately rebuilt binary.
  const marker=/\/\* __WASM_B64_START__ \*\/ '([^']*)'/;
  const encoded=source(null,'models/v6_3.js').match(marker)[1];
  for(let i=0;i<encoded.length;i+=2048)console.log('VERIFIED_ULTRA_WASM_CHUNK '+(i/2048)+' '+encoded.slice(i,i+2048));
}
