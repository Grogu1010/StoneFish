'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const {performance} = require('node:perf_hooks');
const {execFileSync} = require('node:child_process');
const marker = /\/\* __WASM_B64_START__ \*\/ '([^']*)'/;
const file = 'models/v6_3.js';
const original = fs.readFileSync(file,'utf8');
const baseline = Buffer.from(original.match(marker)[1],'base64');
const prefix = ['StonefishChess.js','models/v6_2.js','models/v6_2_zero.js'].map(p=>fs.readFileSync(p,'utf8'));
function runtime(binary) {
  const ctx = vm.createContext({console,performance,Buffer,atob,TextEncoder,TextDecoder});
  for (const source of prefix) vm.runInContext(source,ctx);
  vm.runInContext('globalThis.Chess = Chess;',ctx);
  vm.runInContext(original.replace(marker,(_,old)=>"/* __WASM_B64_START__ */ '"+binary.toString('base64')+"'"),ctx);
  return ctx;
}
const fens = [
'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
'8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
'8/2P2pk1/6p1/3R4/8/4K3/5PP1/8 w - - 0 1',
'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
'4k3/8/8/3Pp3/8/8/8/4K3 w - e6 0 1'
];
const base = runtime(baseline);
let seed=381729;
for(let g=0;g<5;g++){
  const game=new base.Chess();
  for(let ply=0;ply<40;ply++){
    const moves=game.fastMoves();
    if(!moves.length||game.game_over())break;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    game.fastApply(moves[seed%moves.length]);
    if(ply===7||ply===15||ply===23||ply===31||ply===39)fens.push(game.fen());
  }
}
function run(ctx,fen,nodes,depth=16){
  const game=new ctx.Chess(fen);
  const start=performance.now();
  const move=ctx.getStonefishV63Move(game,{nodes,depth});
  const elapsed=performance.now()-start;
  const s=ctx.SF63_LAST_SEARCH;
  return {elapsed,signature:JSON.stringify([move?.from,move?.to,move?.promotion,s?.depth,s?.nodes,s?.score,s?.scoreFloor]),nodes:s?.nodes||0};
}
// Full paired games preserve actual move history, repetition state,
// opening diversity, and identical node budgets on every searched ply.
function fullGames(binary, label, reference=baseline){
  const originalCtx=runtime(reference),testCtx=runtime(binary);
  const engines=[originalCtx,testCtx];
  const nodes=65536,depth=16;
  let openingSeed=20261208,totalOriginal=0,totalCandidate=0,totalPlies=0;
  const games=[];
  function search(ctx,game){
    const start=performance.now();
    const move=ctx.getStonefishV63Move(game,{nodes,depth});
    const ms=performance.now()-start,s=ctx.SF63_LAST_SEARCH;
    return {move,ms,signature:JSON.stringify([move?.from,move?.to,move?.promotion,s?.depth,s?.nodes,s?.score,s?.scoreFloor])};
  }
  for(const engine of engines)for(const fen of fens.slice(0,6))run(engine,fen,nodes,depth);
  for(let g=0;g<20;g++){
    const boards=engines.map(e=>new e.Chess());
    // Four deterministic opening plies; both engines replay the same moves.
    for(let p=0;p<4;p++){
      const legal=boards[0].moves({verbose:true});
      if(!legal.length)throw Error('opening unexpectedly terminal');
      openingSeed=(Math.imul(openingSeed,1664525)+1013904223)>>>0;
      const move=legal[openingSeed%legal.length];
      for(const board of boards)if(!board.move(move))throw Error('opening replay failed');
    }
    let bt=0,ct=0,plies=0;
    while(!boards[0].game_over()){
      if(plies>=600)throw Error('game '+(g+1)+' did not reach a legal terminal state');
      if(boards[0].fen()!==boards[1].fen())throw Error('position divergence');
      const results=[];
      for(let j=0;j<2;j++){
        const idx=(g+plies+j)%2;
        results[idx]=search(engines[idx],boards[idx]);
      }
      const [a,b]=results;
      if(a.signature!==b.signature)throw Error('GAME PARITY MISMATCH '+(g+1)+' ply '+plies+' '+boards[0].fen()+' '+a.signature+' '+b.signature);
      if(!a.move||!b.move||!boards[0].move(a.move)||!boards[1].move(b.move))throw Error('illegal engine move');
      bt+=a.ms;ct+=b.ms;plies++;
    }
    if(!boards[1].game_over()||boards[0].fen()!==boards[1].fen())throw Error('terminal mismatch');
    const entry={game:g+1,plies,baselineMs:bt,candidateMs:ct,speed:bt/ct,result:boards[0].in_checkmate()?(boards[0].turn()==='w'?'0-1':'1-0'):'1/2-1/2'};
    games.push(entry);totalOriginal+=bt;totalCandidate+=ct;totalPlies+=plies;
    console.log('FULL_GAME',JSON.stringify(entry));
  }
  const result={label,games:games.length,matchedPlies:totalPlies,nodes,depth,baselineMs:totalOriginal,candidateMs:totalCandidate,speed:totalOriginal/totalCandidate,meanGameSpeed:games.reduce((sum,g)=>sum+g.speed,0)/games.length};
  console.log('TWENTY_GAME_RESULT',JSON.stringify(result));
  return result;
}
if(process.argv.includes('--verify-20-games')){
  execFileSync('git',['fetch','--depth=1','origin','main'],{stdio:'pipe'});
  const sha=execFileSync('git',['rev-parse','FETCH_HEAD'],{encoding:'utf8'}).trim();
  const source=execFileSync('git',['show','FETCH_HEAD:'+file],{encoding:'utf8',maxBuffer:4000000});
  const result=fullGames(Buffer.from(source.match(marker)[1],'base64'),sha);
  if(result.speed<1.2||result.meanGameSpeed<1.2)process.exitCode=1;
  process.exit();
}
if(process.argv.includes('--profile-games')){
  execFileSync('git',['fetch','--depth=1','origin','main'],{stdio:'pipe'});
  const source=execFileSync('git',['show','FETCH_HEAD:'+file],{encoding:'utf8',maxBuffer:4000000});
  const ctx=runtime(Buffer.from(source.match(marker)[1],'base64'));
  let seed=20261208;
  for(let g=0;g<4;g++){
    const game=new ctx.Chess();
    for(let p=0;p<4;p++){
      const legal=game.moves({verbose:true});
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      game.move(legal[seed%legal.length]);
    }
    for(let ply=0;ply<600&&!game.game_over();ply++){
      const move=ctx.getStonefishV63Move(game,{nodes:65536,depth:16});
      if(!move||!game.move(move))throw Error('profile move failed');
    }
  }
  process.exit(0);
}
if(process.argv.includes('--profile')){
  execFileSync('git',['fetch','--depth=1','origin','main'],{stdio:'pipe'});
  const published=execFileSync('git',['show','FETCH_HEAD:'+file],{encoding:'utf8',maxBuffer:4000000});
  const pctx=runtime(Buffer.from(published.match(marker)[1],'base64'));
  for(let round=0;round<4;round++)for(const fen of fens)run(pctx,fen,524288,20);
  process.exit(0);
}
if(process.argv.includes('--verify-main')){
  execFileSync('git',['fetch','--depth=1','origin','main'],{stdio:'pipe'});
  const mainSha=execFileSync('git',['rev-parse','FETCH_HEAD'],{encoding:'utf8'}).trim();
  const published=execFileSync('git',['show','FETCH_HEAD:'+file],{encoding:'utf8',maxBuffer:4000000});
  const ctx=runtime(Buffer.from(published.match(marker)[1],'base64'));
  // Additional independently seeded positions, sampled from legal games.
  for(let g=0;g<12;g++){
    const game=new base.Chess();
    for(let ply=0;ply<55;ply++){
      const moves=game.fastMoves();
      if(!moves.length||game.game_over())break;
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      game.fastApply(moves[seed%moves.length]);
      if(ply>=11&&ply%6===5)fens.push(game.fen());
    }
  }
  for(const fen of fens.slice(0,4)){run(base,fen,131072);run(ctx,fen,131072);}
  let bt=0,ct=0,matched=0;
  const sample=[];
  for(let round=0;round<2;round++){
    let rb=0,rc=0;
    const budget=round===0?65536:262144;
    for(let i=0;i<fens.length;i++){
      const fen=fens[i];
      const [a,b]=(round+i)%2?[run(base,fen,budget),run(ctx,fen,budget)]:[run(ctx,fen,budget),run(base,fen,budget)].reverse();
      if(a.signature!==b.signature)throw Error('MAIN PARITY MISMATCH '+fen+' '+a.signature+' '+b.signature);
      rb+=a.elapsed;rc+=b.elapsed;matched++;
    }
    sample.push(rb/rc);bt+=rb;ct+=rc;
  }
  console.log('VERIFIED_MAIN',JSON.stringify({mainSha,positions:fens.length,matched,baselineMs:bt,candidateMs:ct,speed:bt/ct,roundSpeeds:sample}));
  process.exit(0);
}
if(process.argv.includes('--compare-releases')){
  const refs=['058aa10c51d7051af0fae1c50a7cc3ee71718a41','94c5a5dd78c8e033da58513ec46ea288b43b4102','3c8fe1f08495b09faef93d2b3ea312724f61904b','7be405d87b88e728adbd7605addf8d22bfa0d7c6'];
  const engines=refs.map(ref=>{
    execFileSync('git',['fetch','--depth=1','origin',ref],{stdio:'pipe'});
    const source=execFileSync('git',['show',ref+':'+file],{encoding:'utf8',maxBuffer:4000000});
    return runtime(Buffer.from(source.match(marker)[1],'base64'));
  });
  for(let g=0;g<12;g++){
    const game=new base.Chess();
    for(let ply=0;ply<55;ply++){
      const moves=game.fastMoves();
      if(!moves.length||game.game_over())break;
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      game.fastApply(moves[seed%moves.length]);
      if(ply>=11&&ply%6===5)fens.push(game.fen());
    }
  }
  for(const ctx of engines)for(const fen of fens.slice(0,6))run(ctx,fen,262144);
  const times=refs.map(()=>0),rounds=[];
  for(let round=0;round<3;round++){
    const rt=refs.map(()=>0),budget=[65536,262144,131072][round];
    for(let i=0;i<fens.length;i++){
      const results=refs.map(()=>null);
      for(let j=0;j<refs.length;j++){
        const idx=(i+round+j)%refs.length;
        results[idx]=run(engines[idx],fens[i],budget);
      }
      for(let j=0;j<refs.length;j++){
        if(results[j].signature!==results[0].signature)throw Error('RELEASE MISMATCH '+refs[j]+' '+fens[i]);
        rt[j]+=results[j].elapsed;
      }
    }
    rt.forEach((v,i)=>times[i]+=v);
    rounds.push(rt.map(v=>rt[0]/v));
  }
  console.log('RELEASE_COMPARISON',JSON.stringify({positions:fens.length,comparisons:fens.length*3,refs,times,speeds:times.map(v=>times[0]/v),rounds}));
  process.exit(0);
}
const candidates=[];
fs.writeFileSync('/tmp/stonefish-base.wasm',baseline);
const opt=process.argv[2];
const oldCommit='225aa3a398b005b919e9de513b13b03cb42e6b4b';
const files=['wasm_v61_search.cjs','wasm_v61_movegen.cjs','wasm_armx15_eval.cjs','wasm_v61_layout.cjs','wasm_dsl.cjs','build_v6_1_armx15_wasm.cjs','build_v6_1_wasm.cjs'];
const current=Object.fromEntries(files.map(f=>[f,fs.readFileSync('scripts/'+f,'utf8')]));
const old={};
try{
  execFileSync('git',['fetch','--depth=1','origin',oldCommit],{stdio:'pipe'});
  for(const f of files)old[f]=execFileSync('git',['show',oldCommit+':scripts/'+f],{encoding:'utf8',maxBuffer:4000000});
}catch(e){console.log('OLD SOURCE UNAVAILABLE',e.message);}
function functionBlock(s,name){
  const start=s.indexOf("  b.addFunc('"+name+"'");
  const end=s.indexOf("\n  b.addFunc('",start+10);
  if(start<0||end<0)throw Error('missing block '+name);
  // preserve only the addFunc statement, not the next function's comment.
  const stop=s.lastIndexOf('\n  // ',end);
  return [start,stop>start?stop:end];
}
function transplant(target,source,name){
  const [a,b]=functionBlock(target,name),[c,d]=functionBlock(source,name);
  return target.slice(0,a)+source.slice(c,d)+target.slice(b);
}
function buildVariant(name,override,flags=['-O4']){
  const chosen=process.env.STONEFISH_FULL_CANDIDATE;
  if(chosen ? name!==chosen : !/corrected typed endgame|corrected typed runtime|corrected typed compiler (signed move generation|color specialized attacks|skip zero history decay)/.test(name))return;
  try{
    for(const f of files)fs.writeFileSync('scripts/'+f,override[f]??current[f]);
    for(const k of Object.keys(require.cache))if(k.includes('/scripts/'))delete require.cache[k];
    const raw=require('./build_v6_1_armx15_wasm.cjs').buildArmx15WasmBytes(true);
    fs.writeFileSync('/tmp/stonefish-raw.wasm',raw);
    compile(name,'/tmp/stonefish-raw.wasm',flags);
  }catch(e){console.log('BUILD FAILED',name,e.stack);}
  finally{for(const f of files)fs.writeFileSync('scripts/'+f,current[f]);}
}
function compile(name,path,flags){
  try{
    execFileSync(opt,['--enable-simd','--enable-bulk-memory',...flags,path,'-o','/tmp/stonefish-candidate.wasm'],{stdio:'pipe'});
    const binary=fs.readFileSync('/tmp/stonefish-candidate.wasm');
    if(!WebAssembly.validate(binary))throw Error('invalid wasm');
    if(binary.equals(baseline))return;
    candidates.push({name,binary});
  }catch(e){console.log('SKIP',name,e.message);}
}

if(old['wasm_v61_search.cjs']){
  const oldSearch=old['wasm_v61_search.cjs'];
  const newSearch=current['wasm_v61_search.cjs'];

  const hybrid=transplant(oldSearch,newSearch,'preparePosition');

  let oldEvalSearch=newSearch;
  oldEvalSearch=oldEvalSearch.replaceAll("d.call('evaluateMiss', d.get('ePtr'))","d.call('evaluate')");
  // Restore original pruning snapshot and original search control path.
  const reverted=transplant(oldEvalSearch,oldSearch,'alphaBeta');

  // A reference source build with only compiler/DSL optimizations.

  const oldMovegen=old['wasm_v61_movegen.cjs'];
  const oldEval=old['wasm_armx15_eval.cjs'];
  const magicMovegen=oldMovegen.replace('function addMovegenFuncs(b) {',"function addMovegenFuncs(b) {\n  require('./wasm_magic.cjs').registerMagicTables(b);");
  const evalStart=oldEval.indexOf('  // Specialize the ray directions for each piece.');
  const evalEnd=oldEval.indexOf('  // Pawn storms can become dangerous',evalStart);
  if(evalStart<0||evalEnd<0)throw Error('missing mobility block');
  const alias=(name,fn)=>"  b.addFunc('"+name+"', [['sq', T_I32], ['allOcc', T_I64]], T_I64, [], () => d.call('"+fn+"', d.get('sq'), d.get('allOcc')), false, { inline: true });\n";
  const magicEval=oldEval.slice(0,evalStart)+alias('bishopMobilityAttacks','bishopAttacks')+alias('rookMobilityAttacks','rookAttacks')+alias('queenMobilityAttacks','queenAttacks')+oldEval.slice(evalEnd);
  const magicBase={...old,'wasm_v61_layout.cjs':current['wasm_v61_layout.cjs'],'wasm_dsl.cjs':current['wasm_dsl.cjs'],'wasm_v61_movegen.cjs':magicMovegen,'wasm_armx15_eval.cjs':magicEval};

  // Isolate changes to the evaluator from move generation; use a mailbox
  // scan only to form piece-specific bitboards in the existing evaluation.
  const newEval=current['wasm_armx15_eval.cjs'];
  const pawnOnly=transplant(oldEval,newEval,'evaluatePawnStruct');

  const pawnBase={...magicBase,'wasm_armx15_eval.cjs':transplant(magicEval,pawnOnly,'evaluatePawnStruct')};
  const newMovegen=current['wasm_v61_movegen.cjs'].replace("d.if_(d.and(d.gget('castling'),","d.if_(d.and(d.ne(d.gget('castling'), d.i32(0)),");
  const helperStart=newMovegen.indexOf('function sliderAttacksExpr(');
  const helperEnd=newMovegen.indexOf('function changesMaterial()',helperStart);
  const sliderHelper=newMovegen.slice(helperStart,helperEnd);
  let exactGen=magicMovegen.replace('function changesMaterial()',sliderHelper+'function changesMaterial()');
  for(const name of ['generateCaptures','generatePseudoMoves','generateQuietMoves'])exactGen=transplant(exactGen,newMovegen,name);
  // Keep all original search operations and only replace attack boolean queries.
  const attackStart=magicMovegen.indexOf('    // Diagonal sliders',magicMovegen.indexOf("b.addFunc('isSquareAttacked'"));
  const attackEnd=magicMovegen.indexOf('    d.i32(0)',attackStart);
  const attackSide=(type,mask,fn,count)=>"    d.if_(d.ne(d.and(d.get('counts'), d.i32("+count+")), d.i32(0)), [\n"+
    "      d.set('nMask', d.i64_and(d.call('"+fn+"', d.get('sq'), d.get('allOcc')), d.get('oppNp'))),\n"+
    "      d.set('"+type+"', d.mul(d.get('bySide'), d.i32("+mask+"))),\n"+
    "      d.while_(d.eqz(d.i64_eqz(d.get('nMask'))), h.popLsb('nMask','nsq'), d.set('p', h.getBoard(d.get('nsq'))), d.if_(d.or(d.eq(d.get('p'),d.get('"+type+"')),d.eq(d.get('p'),d.get('qs'))),[d.ret(d.i32(1))]))\n    ]),\n";
  const magicAttack=magicMovegen.slice(0,attackStart)+attackSide('bs',3,'bishopAttacks','0xFF00FF00')+attackSide('rs',4,'rookAttacks','0xFFFF0000')+magicMovegen.slice(attackEnd);
  let combined=magicAttack.replace('function changesMaterial()',sliderHelper+'function changesMaterial()');
  for(const name of ['generateCaptures','generatePseudoMoves','generateQuietMoves'])combined=transplant(combined,newMovegen,name);
  buildVariant('magic pawn, move generation and attack queries',{...pawnBase,'wasm_v61_movegen.cjs':combined});
  // Keep the original search and use the same undo stack values, but
  // load/store the midgame and endgame scores in a single 64-bit slot.
  const packedUndo=combined
    .replace("    d.gset('incMg', h.ld32A(M.undoMg, d.get('ply'))),\n    d.gset('incEg', h.ld32A(M.undoEg, d.get('ply'))),",
      "    d.set('scorePair', h.ld64A(M.undoMg, d.get('ply'))),\n    d.gset('incMg',d.wrap(d.get('scorePair'))),\n    d.gset('incEg',d.wrap(d.i64_shru(d.get('scorePair'),d.i64(32n)))),")
    .replace("    h.st32A(M.undoMg, d.get('ply'), d.gget('incMg')),\n    h.st32A(M.undoEg, d.get('ply'), d.gget('incEg')),",
      "    h.st64A(M.undoMg,d.get('ply'),d.i64_or(d.ext_u(d.gget('incMg')),d.i64_shl(d.ext_u(d.gget('incEg')),d.i64(32n)))),");
  const undoStart=packedUndo.indexOf("b.addFunc('unmakeMove'");
  const undoLocals=packedUndo.indexOf("], () => d.seq(",undoStart);
  const packed=packedUndo.slice(0,undoLocals)+", ['scorePair',T_I64]"+packedUndo.slice(undoLocals);
  buildVariant('combined with packed undo scores',{...pawnBase,'wasm_v61_movegen.cjs':packed});
  let packedTT=oldSearch.replace("      d.st16(d.get('ptr'), d.get('staticEvalVal'), 8),\n      d.st8(d.get('ptr'), d.get('depth'), 10),\n      d.st8(d.get('ptr'), d.get('flag'), 11),",
    "      d.st32(d.get('ptr'),d.or(d.and(d.get('staticEvalVal'),d.i32(65535)),d.or(d.shl(d.and(d.get('depth'),d.i32(255)),d.i32(16)),d.shl(d.get('flag'),d.i32(24)))),8),");
  buildVariant('combined with packed TT metadata',{...pawnBase,'wasm_v61_movegen.cjs':combined,'wasm_v61_search.cjs':packedTT});
  buildVariant('combined with packed undo and TT metadata',{...pawnBase,'wasm_v61_movegen.cjs':packed,'wasm_v61_search.cjs':packedTT});

  // Use exact first-blocker masks for static exchange, keeping ray order.
  function seeSlider(kind,first,last,piece){
    const mask=kind==='bishop'?'DIAG_MASK':'ORTH_MASK';
    const local=kind==='bishop'?'bs':'rs';
    const guard=kind==='bishop'?"d.i32(1)":"d.gt(d.get('bestType'), d.i32(4))";
    return "          d.if_(d.and("+guard+",d.i64_ne(d.i64_and(h.ld64A(M."+mask+",d.get('to')),d.get('np')),d.i64(0n))),[\n"+
      "            d.set('"+local+"',d.mul(d.get('curSide'),d.i32("+piece+"))),\n"+
      "            d.set('nMask',d.i64_and(d.call('"+kind+"Attacks',d.get('to'),d.get('occ')),d.get('np'))),\n"+
      "            d.for_('dir',d.i32("+first+"),d.and(d.lt(d.get('dir'),d.i32("+last+")),d.gt(d.get('bestType'),d.i32("+piece+"))),d.add(d.get('dir'),d.i32(1)),\n"+
      "              d.set('ray',d.i64_and(d.get('nMask'),h.ld64A(M.RAY_BB,d.or(d.shl(d.get('dir'),d.i32(6)),d.get('to'))))),\n"+
      "              d.if_(d.i64_ne(d.get('ray'),d.i64(0n)),[\n"+
      "                d.set('sq',d.ctz64(d.get('ray'))),d.set('p',h.getBoard(d.get('sq'))),\n"+
      "                d.if_(d.eq(d.get('p'),d.get('"+local+"')),[d.set('bestSq',d.get('sq')),d.set('bestType',d.i32("+piece+"))],[\n"+
      "                  d.if_(d.and(d.eq(d.get('p'),d.get('qs')),d.lt(d.i32(5),d.get('bestType'))),[d.set('bestSq',d.get('sq')),d.set('bestType',d.i32(5))])\n"+
      "                ])\n"+
      "              ])\n"+
      "            )\n"+
      "          ]),\n";
  }
  const seeStart=combined.indexOf("  b.addFunc('seeCapture'");
  const rayStart=combined.indexOf("          d.if_(d.eqz(d.i64_eqz(d.i64_and(h.ld64A(M.DIAG_MASK",seeStart);
  const rayEnd=combined.indexOf("          d.if_(d.eq(d.get('bestType'), d.i32(7))",rayStart);
  if(seeStart>=0&&rayStart>=0&&rayEnd>=0){
    const exactSee=combined.slice(0,rayStart)+seeSlider('bishop',0,4,3)+seeSlider('rook',4,8,4)+combined.slice(rayEnd);
    buildVariant('combined with exact magic static exchange',{...pawnBase,'wasm_v61_movegen.cjs':exactSee});
    buildVariant('combined magic exchange with reduced inlining',{...pawnBase,'wasm_v61_movegen.cjs':exactSee},['-O3','--one-caller-inline-max-size=0','--flexible-inline-max-size=0']);
  }

  // Preserve the released per-piece mobility loop and replace only the
  // outpost threat scan with the precomputed equivalent pawn mask.
  const mobSource=pawnBase['wasm_armx15_eval.cjs'];
  let maskMob=mobSource;
  for(const side of ['w','b']){
    const marker="            d.set('threat', d.i32(0)),";
    const loopStart=maskMob.indexOf(marker,maskMob.indexOf("b.addFunc('evaluateMobility'"));
    const loopEnd=maskMob.indexOf("            d.if_(d.eqz(d.get('threat')),",loopStart);
    if(loopStart<0||loopEnd<0)throw Error('outpost loop not found '+side);
    const opposite=side==='w'?'bPawns':'wPawns';
    const table=side==='w'?'W_OUTPOST_THREAT':'B_OUTPOST_THREAT';
    maskMob=maskMob.slice(0,loopStart)+"            d.set('threat',d.i64_ne(d.i64_and(d.gget('"+opposite+"'),h.ld64A(M."+table+",d.get('sq'))),d.i64(0n))),\n"+maskMob.slice(loopEnd);
  }
  buildVariant('combined with exact outpost bit masks',{...pawnBase,'wasm_v61_movegen.cjs':combined,'wasm_armx15_eval.cjs':maskMob});
  // Maintain auxiliary typed masks without replacing any released
  // make/unmake control flow, hash updates, or legality checks. The same
  // XOR update is applied in either direction, including promotions.
  const toggleType=(side,p,mask)=>"d.if_(d.and(d.ge("+p+",d.i32(2)),d.le("+p+",d.i32(5))), ["+
    "d.if_(d.le("+p+",d.i32(3)), [d.if_(d.eq("+p+",d.i32(2)),[d.gset('"+side+"Knights',d.i64_xor(d.gget('"+side+"Knights'),"+mask+"))],[d.gset('"+side+"Bishops',d.i64_xor(d.gget('"+side+"Bishops'),"+mask+"))])],"+
    "[d.if_(d.eq("+p+",d.i32(4)),[d.gset('"+side+"Rooks',d.i64_xor(d.gget('"+side+"Rooks'),"+mask+"))],[d.gset('"+side+"Queens',d.i64_xor(d.gget('"+side+"Queens'),"+mask+"))])])])";
  const auxSource="  b.addFunc('updateTypedMasks', [['from',T_I32],['to',T_I32],['piece',T_I32],['promo',T_I32],['flags',T_I32],['us',T_I32],['cap',T_I32]], T_VOID, [['moveBits',T_I64],['toBit',T_I64],['rookBits',T_I64],['ct',T_I32]], () => d.seq(\n"+
    "    d.set('toBit',d.bit64(d.get('to'))), d.set('moveBits',d.i64_or(d.bit64(d.get('from')),d.get('toBit'))), d.set('ct',d.abs32(d.get('cap'))),\n"+
    "    d.if_(d.eq(d.get('us'),d.i32(1)), ["+toggleType('w',"d.get('piece')","d.get('moveBits')")+","+toggleType('w',"d.get('promo')","d.get('toBit')")+","+toggleType('b',"d.get('ct')","d.get('toBit')")+"], ["+toggleType('b',"d.get('piece')","d.get('moveBits')")+","+toggleType('b',"d.get('promo')","d.get('toBit')")+","+toggleType('w',"d.get('ct')","d.get('toBit')")+"]),\n"+
    "    d.if_(d.and(d.get('flags'),d.i32(12)), [d.set('rookBits',d.ifVal(d.and(d.get('flags'),d.i32(4)),T_I64,d.i64_or(d.bit64(d.add(d.get('to'),d.i32(1))),d.bit64(d.sub(d.get('to'),d.i32(1)))),d.i64_or(d.bit64(d.sub(d.get('to'),d.i32(2))),d.bit64(d.add(d.get('to'),d.i32(1)))))), d.if_(d.eq(d.get('us'),d.i32(1)),[d.gset('wRooks',d.i64_xor(d.gget('wRooks'),d.get('rookBits')))],[d.gset('bRooks',d.i64_xor(d.gget('bRooks'),d.get('rookBits')))])])\n"+
    "  ));\n";
  const auxCall="    d.call('updateTypedMasks',d.get('from'),d.get('to'),d.get('piece'),d.get('promo'),d.get('flags'),d.get('us'),d.get('capPiece')),\n";
  let auxMove=combined.replace("  require('./wasm_magic.cjs').registerMagicTables(b);","  require('./wasm_magic.cjs').registerMagicTables(b);\n"+auxSource);
  const auxMake=auxMove.indexOf("b.addFunc('makeMove'");
  const auxMakeAt=auxMove.indexOf("    d.set('capPiece', h.getBoard(d.get('to'))),\n",auxMake)+"    d.set('capPiece', h.getBoard(d.get('to'))),\n".length;
  const auxUnmake=auxMove.indexOf("b.addFunc('unmakeMove'");
  const auxUnmakeAt=auxMove.indexOf("    d.set('capPiece', h.ld8sA(M.undoCap, d.get('ply'))),\n",auxUnmake)+"    d.set('capPiece', h.ld8sA(M.undoCap, d.get('ply'))),\n".length;
  if(auxMakeAt<auxMake||auxUnmakeAt<auxUnmake)throw Error('typed mask hooks missing');
  for(const pos of [auxMakeAt,auxUnmakeAt].sort((a,b)=>b-a))auxMove=auxMove.slice(0,pos)+auxCall+auxMove.slice(pos);
  const auxSearch=transplant(oldSearch,newSearch,'preparePosition');
  buildVariant('original move semantics with auxiliary typed evaluation',{...pawnBase,'wasm_v61_movegen.cjs':auxMove,'wasm_v61_search.cjs':auxSearch,'wasm_armx15_eval.cjs':newEval});
  const auxAttack=transplant(auxMove,newMovegen,'isSquareAttacked');
  buildVariant('original move semantics with auxiliary typed attack and evaluation',{...pawnBase,'wasm_v61_movegen.cjs':auxAttack,'wasm_v61_search.cjs':auxSearch,'wasm_armx15_eval.cjs':newEval});

  // Reconstruct typed bitboards from the authoritative mailbox only at
  // full evaluation. This isolates the newer evaluator from the typed
  // make/unmake implementation which failed the exact-work gate.
  let mailboxEval=newEval;
  const missStart=mailboxEval.indexOf("  b.addFunc('evaluateMiss'");
  const missInsert=mailboxEval.indexOf("    d.set('mg', d.gget('incMg')),",missStart);
  if(missStart<0||missInsert<0)throw Error('missing evaluateMiss');
  const maskFor=p=>{
    const terms=[0,16,32,48].map(offset=>{
      const val="d.ext_u(d.i8x16Mask(d.i8x16Equal(d.v128Load(d.i32(M.board),"+offset+"),d.i8x16Splat(d.i32("+p+")))))";
      return offset?"d.i64_shl("+val+",d.i64("+offset+"n))":val;
    });
    return terms.reduce((a,b)=>"d.i64_or("+a+","+b+")");
  };
  const typedInit=['w','b'].flatMap(side=>['Knights','Bishops','Rooks','Queens'].map((type,i)=>"    d.gset('"+side+type+"',"+maskFor((side==='w'?1:-1)*(i+2))+"),")).join('\n')+'\n';
  mailboxEval=mailboxEval.slice(0,missInsert)+typedInit+mailboxEval.slice(missInsert);
  buildVariant('combined with exact mailbox reconstructed typed evaluation',{...pawnBase,'wasm_v61_movegen.cjs':combined,'wasm_armx15_eval.cjs':mailboxEval});


  // A qsearch cache miss has no intervening recursive calls before its
  // full evaluation. Avoid the redundant probe there, but keep alphaBeta
  // unchanged because recursive null searches can fill the cache.
  const splitSource=pawnBase['wasm_armx15_eval.cjs'];
  const evalA=splitSource.indexOf("  b.addFunc('evaluate',");
  const evalB=splitSource.indexOf("    d.set('mg', d.gget('incMg')),",evalA);
  const evalC=splitSource.indexOf("  // 10. computeLazyEval",evalB);
  const missHead=splitSource.slice(evalA,evalB).replace("b.addFunc('evaluate', [], T_I32, [","b.addFunc('evaluateMiss', [['entryPtr', T_I32]], T_I32, [").replace("['cacheIdx', T_I32], ['entryPtr', T_I32], ","");
  const missBodyStart=missHead.indexOf("    d.set('cacheIdx',");
  const missFn=missHead.slice(0,missBodyStart)+"    d.if_(d.gget('evalCacheEnabled'), [d.gset('evalCacheMisses', d.add(d.gget('evalCacheMisses'), d.i32(1)))]),\n"+splitSource.slice(evalB,evalC).replace("  ), true);","  ));");
  const wrapperStart=newEval.indexOf("  b.addFunc('evaluate',");
  const wrapperEnd=newEval.indexOf("  // 10. computeLazyEval",wrapperStart);
  // newEval is defined just above pawnBase; wrapper does the old exact probe.
  const splitEval=splitSource.slice(0,evalA)+missFn+newEval.slice(wrapperStart,wrapperEnd)+splitSource.slice(evalC);
  const splitSearch=oldSearch.replace("d.set('standPat', d.call('evaluate'))","d.set('standPat', d.call('evaluateMiss', d.get('ePtr')))");
  buildVariant('combined with exact qsearch evaluation cache miss fast path',{...pawnBase,'wasm_v61_movegen.cjs':combined,'wasm_armx15_eval.cjs':splitEval,'wasm_v61_search.cjs':splitSearch});

  // Combine exact PST delta loads into a single 64-bit lookup, preserving
  // signed i32 arithmetic independently for both scores.
  let deltaMovegen=combined.replace("function addMovegenFuncs(b) {","function addMovegenFuncs(b) {\n  b.addGlobal('pstDeltasReady', T_I32, true, 0);");
  const deltaInit="  b.addFunc('initPstDeltas', [], T_VOID, [['p',T_I32],['from',T_I32],['to',T_I32],['a',T_I32],['b',T_I32],['mg',T_I32],['eg',T_I32]], () => d.seq(\n"+
    "    d.if_(d.gget('pstDeltasReady'), [d.ret()]),\n"+
    "    d.for_('p',d.i32(1),d.lt(d.get('p'),d.i32(7)),d.add(d.get('p'),d.i32(1)),\n"+
    "      d.for_('from',d.i32(0),d.lt(d.get('from'),d.i32(64)),d.add(d.get('from'),d.i32(1)),\n"+
    "        d.for_('to',d.i32(0),d.lt(d.get('to'),d.i32(64)),d.add(d.get('to'),d.i32(1)),\n"+
    "          d.set('a',d.or(d.shl(d.get('p'),d.i32(6)),d.get('from'))),d.set('b',d.or(d.shl(d.get('p'),d.i32(6)),d.get('to'))),\n"+
    "          d.set('mg',d.sub(h.ld32A(M.MG_PST,d.get('b')),h.ld32A(M.MG_PST,d.get('a')))),d.set('eg',d.sub(h.ld32A(M.EG_PST,d.get('b')),h.ld32A(M.EG_PST,d.get('a')))),\n"+
    "          h.st64A(0x600000,d.or(d.shl(d.get('a'),d.i32(6)),d.get('to')),d.i64_or(d.ext_u(d.get('mg')),d.i64_shl(d.ext_u(d.get('eg')),d.i64(32n))))\n"+
    "        )\n      )\n    ), d.gset('pstDeltasReady',d.i32(1))\n  ));\n";
  deltaMovegen=deltaMovegen.replace("  require('./wasm_magic.cjs').registerMagicTables(b);","  require('./wasm_magic.cjs').registerMagicTables(b);\n"+deltaInit);
  const before=deltaMovegen.indexOf("b.addFunc('makeMove'");
  const after=deltaMovegen.indexOf("\n  b.addFunc('",before+12);
  let make=deltaMovegen.slice(before,after);
  make=make.replace("['hKey', T_I64],", "['pstDelta', T_I64], ['hKey', T_I64],");
  const oldPst="      d.gset('incMg', d.add(d.gget('incMg'), d.sub(h.ld32A(M.MG_PST, d.get('pTo')), h.ld32A(M.MG_PST, d.get('pFrom'))))),\n      d.gset('incEg', d.add(d.gget('incEg'), d.sub(h.ld32A(M.EG_PST, d.get('pTo')), h.ld32A(M.EG_PST, d.get('pFrom'))))),";
  const newPst="      d.set('pstDelta',h.ld64A(0x600000,d.or(d.shl(d.get('pFrom'),d.i32(6)),d.and(d.get('pTo'),d.i32(63))))),\n      d.gset('incMg',d.add(d.gget('incMg'),d.wrap(d.get('pstDelta')))),\n      d.gset('incEg',d.add(d.gget('incEg'),d.wrap(d.i64_shru(d.get('pstDelta'),d.i64(32n))))),";
  if(make.includes(oldPst)&&make.includes("['pstDelta', T_I64]")){
    make=make.replace(oldPst,newPst);
    deltaMovegen=deltaMovegen.slice(0,before)+make+deltaMovegen.slice(after);
    const deltaSearch=oldSearch.replace("    d.gset('side', h.ld32A(M.params, d.i32(0))),","    d.call('initPstDeltas'),\n    d.gset('side', h.ld32A(M.params, d.i32(0))),");
    buildVariant('combined with exact packed PST deltas',{...pawnBase,'wasm_v61_movegen.cjs':deltaMovegen,'wasm_v61_search.cjs':deltaSearch});
  }

  // The picker changes only address arithmetic; keep the exact first-maximum tie rule.
  const helperA=oldSearch.indexOf('function pickHighestScoreScalar()');
  const helperB=oldSearch.indexOf('function addSearchFuncs(');
  const helperC=newSearch.indexOf('function pickHighestScoreScalar()');
  const helperD=newSearch.indexOf('function addSearchFuncs(');
  let exactSearch=oldSearch.slice(0,helperA)+newSearch.slice(helperC,helperD)+oldSearch.slice(helperB);
  for(const name of ['pickNextMove','scoreMoves','scoreQuietMoves','hasNonPawnMaterial']) exactSearch=transplant(exactSearch,newSearch,name);
  // Qsearch's new pointer and transposition-load paths leave its move order intact.
  const optimizedQ=transplant(exactSearch,oldEvalSearch,'qsearch');
  // Maintain piece-type occupancy with the newer move implementation but
  // retain the released evaluation and search policy. Test the complete
  // make/unmake pair, not independent half implementations.
  const typedSearch=transplant(optimizedQ,newSearch,'preparePosition');
  buildVariant('corrected typed bitboards original evaluator',{...pawnBase,'wasm_v61_search.cjs':hybrid,'wasm_v61_movegen.cjs':newMovegen});
  buildVariant('corrected typed bitboards new evaluator',{...pawnBase,'wasm_v61_search.cjs':hybrid,'wasm_v61_movegen.cjs':newMovegen,'wasm_armx15_eval.cjs':newEval});
  const typedOpts={...pawnBase,'wasm_v61_search.cjs':hybrid,'wasm_v61_movegen.cjs':newMovegen,'wasm_armx15_eval.cjs':newEval};
  // Ordinary unmake always relocates the moving piece from an occupied
  // destination to its empty origin; one XOR mask replaces set/clear.
  // Keep special moves and all capture-restoration logic unchanged.
  const unA=newMovegen.indexOf("  b.addFunc('unmakeMove'");
  const unB=newMovegen.indexOf("  // 7. makeSpecialMove",unA);
  let undoXor=newMovegen.slice(unA,unB);
  undoXor=undoXor.replace("['fromBit', T_I64], ['toBit', T_I64]","['fromBit', T_I64], ['toBit', T_I64], ['undoDelta', T_I64]");
  const insertUndo="    h.setBoard(d.get('to'), d.get('capPiece')),";
  if(!undoXor.includes(insertUndo))throw Error('undo anchor missing');
  undoXor=undoXor.replace(insertUndo,insertUndo+"\n    d.set('undoDelta',d.i64_or(d.get('fromBit'),d.get('toBit'))),");
  for(const side of ['w','b']){
    for(const type of ['Pawns','NonPawn']){
      const name=side+type;
      undoXor=undoXor.replace("swapBit64('"+name+"', d.get('fromBit'), d.get('toBit'))","d.gset('"+name+"',d.i64_xor(d.gget('"+name+"'),d.get('undoDelta')))");
    }
    undoXor=undoXor.replace("swapPieceTypeBB("+(side==='w')+", d.get('piece'), d.get('fromBit'), d.get('toBit'))","togglePieceTypeBB("+(side==='w')+",d.get('piece'),d.get('undoDelta'))");
  }
  const xorMovegen=newMovegen.slice(0,unA)+undoXor+newMovegen.slice(unB);
  buildVariant('corrected typed exact XOR unmake',{...typedOpts,'wasm_v61_movegen.cjs':xorMovegen});

  // Reuse the from-square Zobrist key already loaded for the main hash.
  const reuseHash=newMovegen
    .replace("['hKey', T_I64], ['changedSquares', T_I64]","['hKey', T_I64], ['fromKey', T_I64], ['changedSquares', T_I64]")
    .replace("    d.set('hKey', d.i64_xor(d.gget('hash'),\n      d.i64_xor(d.gget('zSide'), h.ld64A(M.Z_PIECE, zPieceIdx(d.get('moving'), d.get('from')))))),",
      "    d.set('fromKey',h.ld64A(M.Z_PIECE,zPieceIdx(d.get('moving'),d.get('from')))),\n    d.set('hKey',d.i64_xor(d.gget('hash'),d.i64_xor(d.gget('zSide'),d.get('fromKey')))),")
    .replace("h.ld64A(M.Z_PIECE, zPieceIdx(d.get('moving'), d.get('from'))))))\n      ]),","d.get('fromKey'))))\n      ]),");
  // Store the two saved 32-bit evaluation accumulators in one 8-byte
  // record. The existing pair of arrays occupies exactly 512 bytes.
  let pairMove=reuseHash.replace("['fromBit', T_I64], ['toBit', T_I64]\n  ], () => d.seq(\n    d.set('from',", "['fromBit', T_I64], ['toBit', T_I64], ['scorePair', T_I64]\n  ], () => d.seq(\n    d.set('from',")
    .replace("    d.gset('incMg', h.ld32A(M.undoMg, d.get('ply'))),\n    d.gset('incEg', h.ld32A(M.undoEg, d.get('ply'))),",
      "    d.set('scorePair', h.ld64A(M.undoMg, d.get('ply'))),\n    d.gset('incMg',d.wrap(d.get('scorePair'))),\n    d.gset('incEg',d.wrap(d.i64_shru(d.get('scorePair'),d.i64(32n)))),")
    .replace("    h.st32A(M.undoMg, d.get('ply'), d.gget('incMg')),\n    h.st32A(M.undoEg, d.get('ply'), d.gget('incEg')),",
      "    h.st64A(M.undoMg,d.get('ply'),d.i64_or(d.ext_u(d.gget('incMg')),d.i64_shl(d.ext_u(d.gget('incEg')),d.i64(32n)))),");
  buildVariant('corrected typed reuse Zobrist key',{...typedOpts,'wasm_v61_movegen.cjs':reuseHash});
  buildVariant('corrected typed packed undo scores',{...typedOpts,'wasm_v61_movegen.cjs':pairMove});
  // Replace the four corner tests with two table lookups. The table is
  // in the unused gap immediately after QUEEN_MASK, before moveBuf.
  const castleMasks=Array(64).fill(15);
  for(const [sq,mask] of [[0,13],[7,14],[56,7],[63,11]])castleMasks[sq]=mask;
  const castleTable=newMovegen.replace("  registerMagicTables(b);","  registerMagicTables(b);\n  b.addDataSegment(0xf780, Uint8Array.from("+JSON.stringify(castleMasks)+"));");
  let castleCount=0;
  const castleLines=castleTable.split('\n');
  const castleOut=[];
  for(let ci=0;ci<castleLines.length;ci++){
    const line=castleLines[ci];
    if(line.includes("d.if_(d.or(d.eq(d.get('from'), d.i32(0))")&&castleLines[ci+3]?.includes("d.i32(63)")){
      castleCount++;
      castleOut.push(line.slice(0,line.indexOf('d.if_'))+"d.gset('castling',d.and(d.gget('castling'),d.and(h.ld8uA(0xf780,d.get('from')),h.ld8uA(0xf780,d.get('to')))))"+(castleLines[ci+3].endsWith(',')?',':''));
      ci+=3;
    }else castleOut.push(line);
  }
  const castleMove=castleOut.join('\n');
  if(castleCount===2)buildVariant('corrected typed exact castling mask table',{...typedOpts,'wasm_v61_movegen.cjs':castleMove});
  else console.log('SKIP castling mask: expected two replacements, got',castleCount);


  // Filter pin candidates by piece-specific ray geometry before scanning;
  // keep the same ascending candidate order and original scoring checks.
  let pinEval=newEval;
  for(const side of ['w','b']){
    const attacker=side==='w'?'b':'w';
    const king=side==='w'?'wkf0':'bkf0';
    const queen=side+'QueenSq';
    const ray=(type)=>"d.i64_or(h.ld64A(M."+type+", d.get('"+king+"')),d.ifVal(d.ge(d.get('"+queen+"'),d.i32(0)),T_I64,h.ld64A(M."+type+",d.get('"+queen+"')),d.i64(0n)))";
    const legal="d.i64_or(d.i64_and("+ray('DIAG_MASK')+",d.i64_or(d.gget('"+attacker+"Bishops'),d.gget('"+attacker+"Queens'))),d.i64_and("+ray('ORTH_MASK')+",d.i64_or(d.gget('"+attacker+"Rooks'),d.gget('"+attacker+"Queens'))))";
    const anchor="    d.set('candidates', d.i64_and(d.i64_or(d.get('kingRay'), d.get('queenRay')), d.get('available'))),";
    const at=pinEval.indexOf(anchor,pinEval.indexOf("    d.set('kingRay', h.ld64A(M.QUEEN_MASK, d.get('"+king+"')))"));
    if(at<0)throw Error('pin anchor missing');
    pinEval=pinEval.slice(0,at)+"    d.set('candidates',d.i64_and("+legal+",d.get('available'))),"+pinEval.slice(at+anchor.length);
  }
  buildVariant('corrected typed exact pin geometry',{...typedOpts,'wasm_armx15_eval.cjs':pinEval});
  buildVariant('corrected typed exact pin geometry O3',{...typedOpts,'wasm_armx15_eval.cjs':pinEval},['-O3']);
  const qfast=hybrid.replace("d.set('standPat', d.call('evaluate'))","d.set('standPat', d.call('evaluateMiss', d.get('ePtr')))");
  buildVariant('corrected typed qsearch cache fast path',{...typedOpts,'wasm_v61_search.cjs':qfast});
  buildVariant('corrected typed picker and qsearch',{...typedOpts,'wasm_v61_search.cjs':typedSearch});
  buildVariant('corrected typed smaller code',typedOpts,['-O3']);
  buildVariant('corrected typed no aggressive inlining',typedOpts,['-O3','--one-caller-inline-max-size=0','--flexible-inline-max-size=0']);
  buildVariant('corrected typed larger inline budget',typedOpts,['-O4','--one-caller-inline-max-size=500','--flexible-inline-max-size=100']);
  buildVariant('corrected typed optimize for size',typedOpts,['-Os']);
  buildVariant('corrected typed qsearch O3',{...typedOpts,'wasm_v61_search.cjs':qfast},['-O3']);
  // Retest each inexpensive exact optimization on the actual released
  // qsearch/O3 foundation rather than on the earlier O4 foundation.
  const releaseOpts={...typedOpts,'wasm_v61_search.cjs':qfast};
  // Keep the original pawn cache index, key, values and validity byte.
  // Interleave the existing 36 data bytes per entry in the same reserved
  // memory range, reducing scattered cache-line reads on full evaluation.
  function packedPawnCache(src,order){
    const fields={Key:8,WPass:8,BPass:8,Mg:2,Eg:2,WFiles:4,BFiles:4};
    let offset=0;
    const ptr="d.addNoWrap(d.i32(0x80000),d.mul(d.get('pIdx'),d.i32(36)))";
    for(const field of order){
      const n=fields[field],suffix=n===8?'64':n===4?'32':'16';
      const load=suffix==='16'?'16s':suffix;
      src=src.replaceAll("h.ld"+load+"A(M.pawnTT"+field+", d.get('pIdx'))","d.ld"+load+"("+ptr+","+offset+")");
      const value=field==='Key'?"d.gget('pawnHash')":"d.get('"+({WPass:'wPassHi',BPass:'bPassHi',Mg:'pMg',Eg:'pEg',WFiles:'wFiles',BFiles:'bFiles'}[field])+"')";
      const original="h.st"+suffix+"A(M.pawnTT"+field+", d.get('pIdx'), "+value+")";
      if(!src.includes(original))throw Error('missing pawn store '+field);
      src=src.replaceAll(original,"d.st"+suffix+"("+ptr+","+value+","+offset+")");
      offset+=n;
    }
    if(offset!==36)throw Error('pawn record size');
    return src;
  }
  const pawnPacked=packedPawnCache(newEval,['Key','Mg','Eg','WFiles','BFiles','WPass','BPass']);
  buildVariant('corrected typed release compact pawn cache',{...releaseOpts,'wasm_armx15_eval.cjs':pawnPacked},['-O3']);

  const ttPair=qfast.replace("      d.st32(d.get('ptr'), d.get('move'), 0),\n      d.st32(d.get('ptr'), d.get('storeVal'), 4),",
    "      d.st64(d.get('ptr'),d.i64_or(d.ext_u(d.get('move')),d.i64_shl(d.ext_u(d.get('storeVal')),d.i64(32n))),0),");
  const ttBoth=ttPair.replace("      d.st16(d.get('ptr'), d.get('staticEvalVal'), 8),\n      d.st8(d.get('ptr'), d.get('depth'), 10),\n      d.st8(d.get('ptr'), d.get('flag'), 11),",
    "      d.st32(d.get('ptr'),d.or(d.and(d.get('staticEvalVal'),d.i32(65535)),d.or(d.shl(d.and(d.get('depth'),d.i32(255)),d.i32(16)),d.shl(d.get('flag'),d.i32(24)))),8),");
  if(ttPair!==qfast)buildVariant('corrected typed release paired TT stores',{...releaseOpts,'wasm_v61_search.cjs':ttPair},['-O3']);
  if(ttBoth!==ttPair)buildVariant('corrected typed release packed TT records',{...releaseOpts,'wasm_v61_search.cjs':ttBoth},['-O3']);

  // Table of exact original floating-point trade-discipline scores.
  // Compute the table in JS using the same ordered IEEE-754 operations.
  // Preserve the original float path for values outside the table.
  const tradeBytes=[];
  for(const factor of [2.6,2.8])for(let phase=0;phase<=24;phase++)for(let diff=120;diff<=456;diff++){
    const score=Math.round(phase*Math.min(2.2,(diff-60)/180)*factor);
    tradeBytes.push(score&255);
  }
  const tradeBase=0x70000;
  let tradeEval=newEval.replace("function addEvalFuncs(b) {","function addEvalFuncs(b) {\n  b.addDataSegment("+tradeBase+",Uint8Array.from("+JSON.stringify(tradeBytes)+"));");
  for(const [factor,raw,offset] of [[2.6,"d.get('rawDiff')",0],[2.8,"d.neg(d.get('rawDiff'))",25*337]]){
    const original="d.set('adj', mathRoundF64ToI32(d.f64_mul(d.f64_mul(d.f64_from_i32(d.get('tradedPhase')), d.get('scaleF')), d.f64("+factor+")))),";
    const idx="d.add(d.mul(d.get('tradedPhase'),d.i32(337)),d.sub(d.min32("+raw+",d.i32(456)),d.i32(120)))";
    const replacement="d.set('adj',d.ifVal(d.leu(d.get('tradedPhase'),d.i32(24)),T_I32,h.ld8uA("+ (tradeBase+offset)+","+idx+"),mathRoundF64ToI32(d.f64_mul(d.f64_mul(d.f64_from_i32(d.get('tradedPhase')),d.get('scaleF')),d.f64("+factor+"))))),";
    if(!tradeEval.includes(original))throw Error('trade adjustment anchor');
    tradeEval=tradeEval.replace(original,replacement);
  }
  buildVariant('corrected typed release exact trade table',{...releaseOpts,'wasm_armx15_eval.cjs':tradeEval},['-O3']);

  // Quiet king relocations have the same net piece-square and hash
  // updates as other quiet moves, plus the original king/castling state.
  let quietKing=newMovegen;
  const quietStart=newMovegen.indexOf("    d.if_(d.and(d.and(d.eqz(d.get('capPiece')), d.lt(d.get('piece'), d.i32(6))),");
  const quietEnd=newMovegen.indexOf("      h.st8A(M.undoCap, d.get('ply'), d.i32(0)),",quietStart);
  if(quietStart>=0&&quietEnd>quietStart){
    let quiet=newMovegen.slice(quietStart,quietEnd);
    quiet=quiet.replace("d.and(d.and(d.eqz(d.get('capPiece')), d.lt(d.get('piece'), d.i32(6))),","d.and(d.eqz(d.get('capPiece')),");
    for(const side of ['w','b']){
      const sideBool=side==='w'?'true':'false';
      const mask=side==='w'?3:12;
      const king=side==='w'?'wk':'bk';
      const original="          d.gset('"+side+"NonPawn', d.i64_xor(d.gget('"+side+"NonPawn'), d.get('changedSquares'))),\n          togglePieceTypeBB("+sideBool+", d.get('piece'), d.get('changedSquares'))";
      const replacement="          d.if_(d.lt(d.get('piece'),d.i32(6)), [\n"+original+"\n          ], [d.gset('"+king+"',d.get('to')),d.gset('castling',d.and(d.gget('castling'),d.i32(~"+mask+")))])";
      if(!quiet.includes(original))throw Error('quiet king anchor '+side);
      quiet=quiet.replace(original,replacement);
    }
    quietKing=newMovegen.slice(0,quietStart)+quiet+newMovegen.slice(quietEnd);
    buildVariant('corrected typed release quiet king fast path',{...releaseOpts,'wasm_v61_movegen.cjs':quietKing},['-O3']);
  }

  // Typed bitboards encode the home-square piece identity already;
  // compute these four counts without re-reading mailbox bytes.
  let homeEval=newEval;
  for(const side of ['w','b']){
    const shift=side==='w'?0n:56n;
    const nMask=((1n<<1n)|(1n<<6n))<<shift;
    const bMask=((1n<<2n)|(1n<<5n))<<shift;
    const key="    d.set('"+side+"MinorsHome',";
    const p=homeEval.indexOf(key,homeEval.indexOf("b.addFunc('evaluateMiss'"));
    const end=homeEval.indexOf("\n",homeEval.indexOf("))),",p)+4);
    // Original statement spans two lines; use next line break after both.
    const first=homeEval.indexOf("\n",p);
    const stop=homeEval.indexOf("\n",first+1);
    if(p<0||!homeEval.slice(p,stop).includes("h.getBoard"))throw Error('home count anchor missing');
    const replacement=key+"d.add(d.popcnt64(d.i64_and(d.gget('"+side+"Knights'),d.i64("+nMask+"n))),d.popcnt64(d.i64_and(d.gget('"+side+"Bishops'),d.i64("+bMask+"n))))),";
    homeEval=homeEval.slice(0,p)+replacement+homeEval.slice(stop);
  }
  buildVariant('corrected typed release home counts',{...releaseOpts,'wasm_armx15_eval.cjs':homeEval},['-O3']);
  // King zone score updates use the same arithmetic for zero/nonzero hits.
  let branchlessMob=homeEval;
  let hitReplacements=0;
  branchlessMob=branchlessMob.replace(/d\.if_\(d\.gt\(d\.get\('hits'\), d\.i32\(0\)\), \[\n\s*d\.set\('([wb]AtkCnt)', d\.add\(d\.get\('\1'\), d\.i32\(1\)\)\),\n\s*d\.set\('([wb]AtkWt)', d\.add\(d\.get\('\2'\), d\.add\(d\.i32\((\d+)\), d\.mul\(d\.get\('hits'\), d\.i32\((\d+)\)\)\)\)\)\n\s*\]\)/g,(_,cnt,wt,c,k)=>{
    hitReplacements++;
    return "d.set('"+cnt+"',d.add(d.get('"+cnt+"'),d.gt(d.get('hits'),d.i32(0)))),\n        d.set('"+wt+"',d.add(d.get('"+wt+"'),d.add(d.mul(d.get('hits'),d.i32("+k+")),d.select(d.i32("+c+"),d.i32(0),d.gt(d.get('hits'),d.i32(0))))))";
  });
  if(hitReplacements===8)buildVariant('corrected typed release branchless king zone',{...releaseOpts,'wasm_armx15_eval.cjs':branchlessMob},['-O3']);
  else console.log('SKIP unexpected king-zone replacements',hitReplacements);

  const combinedUndo=pairMove.replace(newMovegen.slice(unA,unB),undoXor);
  // XOR and pair changes touch the same function, so transplant only the
  // independent makeMove hash reuse into the XOR variant.
  const hashXor=transplant(xorMovegen,reuseHash,'makeMove');
  // Stack independent candidates on the published pin geometry baseline.
  const pinTrade=transplant(tradeEval,pinEval,'evaluatePins');
  const pinHome=transplant(branchlessMob,pinEval,'evaluatePins');
  const pinPawn=transplant(pawnPacked,pinEval,'evaluatePins');
  const pinTradePawn=packedPawnCache(pinTrade,['Key','Mg','Eg','WFiles','BFiles','WPass','BPass']);
  const pinFoundation={...releaseOpts,'wasm_armx15_eval.cjs':pinEval};
  // Attack count and weighted king-zone pressure are accumulated only
  // for positive popcounts. Make the update branchless without changing
  // either accumulator or any of the per-piece evaluation terms.
  let branchlessMobV2=pinEval;
  const [mobAV2,mobBV2]=functionBlock(branchlessMobV2,'evaluateMobility');
  let mobFnV2=branchlessMobV2.slice(mobAV2,mobBV2),mobCountV2=0;
  for(const side of ['w','b'])for(const weight of [16,18,24,28]){
    const factor=weight<24?6:8;
    const pattern="d.if_(d.gt(d.get('hits'), d.i32(0)), [\n          d.set('"+side+"AtkCnt', d.add(d.get('"+side+"AtkCnt'), d.i32(1))),\n          d.set('"+side+"AtkWt', d.add(d.get('"+side+"AtkWt'), d.add(d.i32("+weight+"), d.mul(d.get('hits'), d.i32("+factor+")))))\n        ])";
    const repl="d.set('"+side+"AtkCnt',d.add(d.get('"+side+"AtkCnt'),d.gt(d.get('hits'),d.i32(0)))),\n        d.set('"+side+"AtkWt',d.add(d.get('"+side+"AtkWt'),d.add(d.mul(d.gt(d.get('hits'),d.i32(0)),d.i32("+weight+")),d.mul(d.get('hits'),d.i32("+factor+")))))";
    if(mobFnV2.includes(pattern)){mobFnV2=mobFnV2.replace(pattern,repl);mobCountV2++;}
  }
  if(mobCountV2===8){
    branchlessMobV2=branchlessMobV2.slice(0,mobAV2)+mobFnV2+branchlessMobV2.slice(mobBV2);
    buildVariant('corrected typed endgame branchless mobility',{...pinFoundation,'wasm_armx15_eval.cjs':branchlessMobV2},['-O3']);
  }else console.log('SKIP branchless mobility: found '+mobCountV2+' of 8 blocks');

  // Keep the exact original TT index, key, replacement policy and
  // field widths. Interleave each key with its 16-byte payload, so a
  // successful lookup generally touches one cache line, not two.
  function interleaveTT(src){
    src=src.replaceAll("h.addr16(M.ttTable,","h.addr24(M.ttTable,");
    src=src.replace("h.ld64A(TT_KEYS, index)","d.ld64(d.get('ttPtr'),16)");
    src=src.replace("h.st64A(TT_KEYS, d.get('ttIdx'), d.gget('hash'))","d.st64(d.get('ptr'),d.gget('hash'),16)");
    src=src.replace("d.memoryClear(M.ttTable, M.TT_SIZE * 16)","d.memoryClear(M.ttTable, M.TT_SIZE * 24)");
    if(/h\.(ld64A|st64A)\(TT_KEYS/.test(src))throw Error('unconverted TT key access');
    return src;
  }
  const interleavedTTSearch=interleaveTT(qfast);
  buildVariant('corrected typed endgame interleaved TT',{...pinFoundation,'wasm_v61_search.cjs':interleavedTTSearch},['-O3']);
  buildVariant('corrected typed endgame interleaved TT pin original',{...typedOpts,'wasm_armx15_eval.cjs':pinEval,'wasm_v61_search.cjs':interleaveTT(hybrid)},['-O3']);

  // Insufficient material is a pure function of the current piece
  // bitboards. Same-color bishops need no per-square mailbox scan.
  const [drawA,drawB]=functionBlock(qfast,'isInsufficientMaterial');
  const drawFast=qfast.slice(0,drawA)+
    "  b.addFunc('isInsufficientMaterial',[],T_I32,[['minors',T_I64],['knights',T_I64],['bishops',T_I64]],()=>d.seq(\n"+
    "    d.if_(d.i64_ne(d.i64_or(d.i64_or(d.gget('wPawns'),d.gget('bPawns')),d.i64_or(d.i64_or(d.gget('wRooks'),d.gget('bRooks')),d.i64_or(d.gget('wQueens'),d.gget('bQueens')))),d.i64(0n)),[d.ret(d.i32(0))]),\n"+
    "    d.set('knights',d.i64_or(d.gget('wKnights'),d.gget('bKnights'))),\n"+
    "    d.set('bishops',d.i64_or(d.gget('wBishops'),d.gget('bBishops'))),\n"+
    "    d.set('minors',d.i64_or(d.get('knights'),d.get('bishops'))),\n"+
    "    d.if_(d.i64_eqz(d.i64_and(d.get('minors'),d.i64_sub(d.get('minors'),d.i64(1n)))),[d.ret(d.i32(1))]),\n"+
    "    d.if_(d.i64_ne(d.get('knights'),d.i64(0n)),[d.ret(d.i32(0))]),\n"+
    "    d.or(d.i64_eqz(d.i64_and(d.get('bishops'),d.i64(0x55aa55aa55aa55aan))),d.i64_eqz(d.i64_and(d.get('bishops'),d.i64(BigInt.asIntN(64,0xaa55aa55aa55aa55n)))))\n"+
    "  ));\n"+qfast.slice(drawB);
  buildVariant('corrected typed endgame bitboard material draws',{...pinFoundation,'wasm_v61_search.cjs':drawFast},['-O3']);

  // Avoid repeated cache probes on alpha-beta misses as well as qsearch.
  const directEval=qfast.replace("d.set('staticEval', d.call('evaluate'))","d.set('staticEval', d.call('evaluateMiss', d.get('ePtr')))");
  buildVariant('corrected typed endgame direct alpha evaluator',{...pinFoundation,'wasm_v61_search.cjs':directEval},['-O3']);
  // Both original comparisons are boolean; exact AND/OR semantics
  // allow lazy checks to use the already-maintained pawn bitboards.
  const bitPawnSearch=directEval.replaceAll("d.gt(h.getPCnt(d.i32(1)), d.i32(0))","d.eqz(d.i64_eqz(d.gget('wPawns')))").replaceAll("d.gt(h.getPCnt(d.i32(8)), d.i32(0))","d.eqz(d.i64_eqz(d.gget('bPawns')))");
  buildVariant('corrected typed endgame direct alpha and pawn predicates',{...pinFoundation,'wasm_v61_search.cjs':bitPawnSearch},['-O3']);
  // Combine exact cache-probe and draw improvements with the
  // interleaved TT after checking each source substitution.
  const combinedEndSearch=interleaveTT(transplant(bitPawnSearch,drawFast,'isInsufficientMaterial'));
  // If the root has no position with two historical occurrences, a
  // search position with zero path occurrences cannot reach threefold.
  // Precompute that fact once, preserving the full original lookup
  // whenever it might affect the result, including hash collisions.
  function rootRepetitionFast(src){
    const flagAddress=0x63308;
    const init="    d.gset('rootHistLen', d.get('rhCount')),";
    const lookup="    // Irreversible moves below the root make the historical positions unreachable.";
    if(!src.includes(init)||!src.includes(lookup))throw Error('repetition anchor');
    src=src.replace(init,init+"\n    d.st32(d.i32("+flagAddress+"),d.i32(0),0),\n    d.if_(d.gget('exactRepetition'),[d.for_('i',d.i32(0),d.lt(d.get('i'),d.get('rhCount')),d.add(d.get('i'),d.i32(1)),d.if_(d.ge(h.ld8uA(M.rootHistCounts,d.get('i')),d.i32(2)),[d.st32(d.i32("+flagAddress+"),d.i32(1),0)]))]),");
    return src.replace(lookup,"    d.if_(d.and(d.eqz(d.get('count')),d.eqz(d.ld32(d.i32("+flagAddress+"),0))),[d.ret(d.i32(0))]),\n"+lookup);
  }
  const repRoot=rootRepetitionFast(qfast);
  // Root history is immutable throughout a search. Build two masks
  // from the actual historical hashes: any occurrence and two or more.
  // The masks only reject impossible matches; a set bit always falls
  // through to the original exact hash/count lookup.
  const historyFilterLayout=current['wasm_v61_layout.cjs']
    .replace("['hash', 0n]","['rootAnyMask',0n], ['rootDoubleMask',0n], ['hash', 0n]");
  function historyFilter(src){
    const init="    d.gset('rootHistLen', d.get('rhCount')),";
    const lookup="    // Irreversible moves below the root make the historical positions unreachable.";
    if(!src.includes(init)||!src.includes(lookup))throw Error('history filter anchors');
    const bit="d.bit64(d.wrap(d.get('pKey')))";
    const prep=init+"\n    d.gset('rootAnyMask',d.i64(0n)),\n    d.gset('rootDoubleMask',d.i64(0n)),\n"+
      "    d.for_('i',d.i32(0),d.lt(d.get('i'),d.get('rhCount')),d.add(d.get('i'),d.i32(1)),\n"+
      "      d.set('pKey',h.ld64A(M.rootHistHash,d.get('i'))),\n"+
      "      d.gset('rootAnyMask',d.i64_or(d.gget('rootAnyMask'),"+bit+")),\n"+
      "      d.if_(d.ge(h.ld8uA(M.rootHistCounts,d.get('i')),d.i32(2)),[d.gset('rootDoubleMask',d.i64_or(d.gget('rootDoubleMask'),"+bit+"))])\n    ),";
    src=src.replace(init,prep);
    return src.replace(lookup,"    d.if_(d.i64_eqz(d.i64_and(d.ifVal(d.eqz(d.get('count')),T_I64,d.gget('rootDoubleMask'),d.gget('rootAnyMask')),d.bit64(d.wrap(d.get('curHash'))))),[d.ret(d.i32(0))]),\n"+lookup);
  }
  if(historyFilterLayout.includes("rootAnyMask")){
    buildVariant('corrected typed endgame root history mask',{...pinFoundation,'wasm_v61_layout.cjs':historyFilterLayout,'wasm_v61_search.cjs':historyFilter(qfast),'wasm_v61_movegen.cjs':quietKing},['-O3']);
    buildVariant('corrected typed endgame root history mask combined',{...pinFoundation,'wasm_v61_layout.cjs':historyFilterLayout,'wasm_v61_search.cjs':historyFilter(combinedEndSearch),'wasm_v61_movegen.cjs':quietKing},['-O3']);
  }else console.log('SKIP root history mask: global declaration anchor missing');

  // WASM clz(0) is exactly 64, so 63-clz returns the original -1
  // sentinel for an absent queen without a separate branch. Defer
  // pawn attacks until the non-mopup evaluation actually needs them.
  function streamlineEval(src){
    const [start,end]=functionBlock(src,'evaluateMiss');
    let body=src.slice(start,end);
    for(const side of ['w','b']){
      const queens=side+'QueensL';
      const expr="d.ifVal(d.i64_eqz(d.get('"+queens+"')), T_I32, d.i32(-1), d.sub(d.i32(63), d.clz64(d.get('"+queens+"'))))";
      if(!body.includes(expr))throw Error('missing queen sentinel');
      body=body.replace(expr,"d.sub(d.i32(63),d.clz64(d.get('"+queens+"')))");
    }
    const p=body.indexOf("    d.set('wPawnAtk',");
    const q=body.indexOf("    d.set('wmc',",p);
    const z=body.indexOf("    d.set('wQueensL',",q);
    if(p<0||q<=p||z<=q)throw Error('missing evaluator anchors');
    const attacks=body.slice(p,q);
    body=body.slice(0,p)+body.slice(q,z)+attacks+body.slice(z);
    return src.slice(0,start)+body+src.slice(end);
  }
  const streamlinedEval=streamlineEval(pinEval);
  // Skip empty side mobility loops and pin calculation only when
  // their contributions are provably zero. No new evaluation terms.
  function skipEmptyEvaluation(src){
    const [ma,mb]=functionBlock(src,'evaluateMobility');
    let mobility=src.slice(ma,mb);
    const w=mobility.indexOf("    // White pieces (specialized");
    const b=mobility.indexOf("    // Black pieces",w);
    const k=mobility.indexOf("    // King safety danger",b);
    if(w<0||b<w||k<b)throw Error('mobility guard anchors');
    mobility=mobility.slice(0,w)+"    d.if_(d.i64_ne(d.gget('wNonPawn'),d.i64(0n)),[\n"+mobility.slice(w,b)+"    ]),\n"+
      "    d.if_(d.i64_ne(d.gget('bNonPawn'),d.i64(0n)),[\n"+mobility.slice(b,k)+"    ]),\n"+mobility.slice(k);
    src=src.slice(0,ma)+mobility+src.slice(mb);
    const [ea,eb]=functionBlock(src,'evaluateMiss');
    let evalBody=src.slice(ea,eb);
    const p=evalBody.indexOf("      d.call('evaluatePins',");
    const q=evalBody.indexOf("      d.call('evaluateMobility',",p);
    if(p<0||q<=p)throw Error('pin guard anchors');
    const sliderBits=['wBishops','wRooks','wQueens','bBishops','bRooks','bQueens'].map(x=>"d.gget('"+x+"')").reduce((a,b)=>"d.i64_or("+a+","+b+")");
    evalBody=evalBody.slice(0,p)+"      d.if_(d.i64_ne("+sliderBits+",d.i64(0n)),[\n"+evalBody.slice(p,q)+"      ]),\n"+evalBody.slice(q);
    return src.slice(0,ea)+evalBody+src.slice(eb);
  }
  const emptyEval=skipEmptyEvaluation(streamlinedEval);
  buildVariant('corrected typed endgame skip empty evaluation',{...pinFoundation,'wasm_v61_search.cjs':repRoot,'wasm_armx15_eval.cjs':emptyEval,'wasm_v61_movegen.cjs':quietKing},['-O3']);
  buildVariant('corrected typed endgame skip empty evaluation compact',{...pinFoundation,'wasm_v61_search.cjs':rootRepetitionFast(combinedEndSearch),'wasm_armx15_eval.cjs':emptyEval,'wasm_v61_movegen.cjs':quietKing},['-Os']);
  // Keep root-history metadata in a native global instead of loading
  // it from linear memory on every repetition query.
  const globalRepLayout=current['wasm_v61_layout.cjs'].replace("['exactRepetition', 0]","['rootHasDouble', 0], ['exactRepetition', 0]");
  function globalRep(src){
    return src.replaceAll("d.ld32(d.i32(406280),0)","d.gget('rootHasDouble')")
      .replaceAll("d.st32(d.i32(406280),d.i32(0),0)","d.gset('rootHasDouble',d.i32(0))")
      .replaceAll("d.st32(d.i32(406280),d.i32(1),0)","d.gset('rootHasDouble',d.i32(1))");
  }
  const globalRootSearch=globalRep(repRoot);
  if(globalRootSearch!==repRoot&&globalRepLayout.includes("rootHasDouble")){
    buildVariant('corrected typed endgame global repetition flag',{...pinFoundation,'wasm_v61_layout.cjs':globalRepLayout,'wasm_v61_search.cjs':globalRootSearch,'wasm_armx15_eval.cjs':emptyEval,'wasm_v61_movegen.cjs':quietKing},['-O3']);
    buildVariant('corrected typed endgame global repetition compiler',{...pinFoundation,'wasm_v61_layout.cjs':globalRepLayout,'wasm_v61_search.cjs':globalRootSearch,'wasm_armx15_eval.cjs':emptyEval,'wasm_v61_movegen.cjs':quietKing},['-O4','--converge']);
  }

  buildVariant('corrected typed endgame streamline native evaluator',{...pinFoundation,'wasm_v61_search.cjs':repRoot,'wasm_armx15_eval.cjs':streamlinedEval,'wasm_v61_movegen.cjs':quietKing},['-O3']);
  buildVariant('corrected typed endgame streamline evaluator combined',{...pinFoundation,'wasm_v61_search.cjs':rootRepetitionFast(combinedEndSearch),'wasm_armx15_eval.cjs':streamlinedEval,'wasm_v61_movegen.cjs':quietKing},['-O3']);

  // A cache epoch mismatch proves a cache miss before the key is
  // loaded. Preserve all counters, cache keys and evaluation results.
  function lazyCacheKeyLoads(src){
    const p="d.and(d.eq(d.ld32(d.get('ePtr'), 12), d.gget('evalCacheEpochCount')), d.i64_eq(d.ld64(d.get('ePtr'), 0), d.gget('hash')))";
    const replacement="d.ifVal(d.eq(d.ld32(d.get('ePtr'),12),d.gget('evalCacheEpochCount')),T_I32,d.i64_eq(d.ld64(d.get('ePtr'),0),d.gget('hash')),d.i32(0))";
    if(!src.includes(p))throw Error('missing cache predicate');
    return src.replaceAll(p,replacement);
  }
  const lazyKeySearch=lazyCacheKeyLoads(repRoot);
  buildVariant('corrected typed endgame lazy cache key load',{...pinFoundation,'wasm_v61_search.cjs':lazyKeySearch,'wasm_v61_movegen.cjs':quietKing},['-O3']);
  // Use the material counts already maintained by make/unmake.
  // If both sides have non-pawn material, the pawn test is redundant.
  const bothMaterial="d.or(\n          d.and(d.gt(d.gget('incWPhase'), d.i32(0)), d.gt(d.gget('incBPhase'), d.i32(0))),\n          d.and(d.gt(h.getPCnt(d.i32(1)), d.i32(0)), d.gt(h.getPCnt(d.i32(8)), d.i32(0)))\n        )";
  const lazyMaterial="d.ifVal(d.and(d.gt(d.gget('incWPhase'),d.i32(0)),d.gt(d.gget('incBPhase'),d.i32(0))),T_I32,d.i32(1),d.and(d.gt(h.getPCnt(d.i32(1)),d.i32(0)),d.gt(h.getPCnt(d.i32(8)),d.i32(0))))";
  const lazyMatSearch=lazyKeySearch.replaceAll(bothMaterial,lazyMaterial);
  if(lazyMatSearch!==lazyKeySearch)buildVariant('corrected typed endgame lazy cache and material',{...pinFoundation,'wasm_v61_search.cjs':lazyMatSearch,'wasm_v61_movegen.cjs':quietKing},['-O3']);

  // The evaluation cache index uses the same folded hash as TT, with
  // one fewer index bit. Reuse the already-computed index in both
  // search entry points. Neither cache's index or collision policy changes.
  function reuseFoldedIndex(src){
    for(const name of ['qsearch','alphaBeta']){
      const [a,b]=functionBlock(src,name);
      const block=src.slice(a,b);
      const next=block.replaceAll("h.evalCacheIdx()","d.and(d.get('ttIdx'),d.i32(M.EVAL_CACHE_MASK))");
      if(next===block)throw Error('missing cache index in '+name);
      src=src.slice(0,a)+next+src.slice(b);
    }
    return src;
  }
  const foldedSearch=reuseFoldedIndex(rootRepetitionFast(combinedEndSearch));
  buildVariant('corrected typed endgame folded cache index',{...pinFoundation,'wasm_v61_search.cjs':foldedSearch,'wasm_v61_movegen.cjs':quietKing},['-O3']);
  buildVariant('corrected typed endgame folded index compact pawn',{...pinFoundation,'wasm_v61_search.cjs':foldedSearch,'wasm_v61_movegen.cjs':quietKing,'wasm_armx15_eval.cjs':pinPawn},['-O3']);
  // Piece-square deltas for normal quiet moves are immutable. Keep
  // the original table lookups for special moves and captures. Store
  // exact i32 differences, including the reversed black PST indexing.
  const pstDeltaBase=0x640000;
  const pstDeltaLayout=current['wasm_v61_layout.cjs'].replace(/const MEM_PAGES = \d+;/,'const MEM_PAGES = 112;');
  const pstDeltaInit="    d.for_('pdPiece',d.i32(1),d.le(d.get('pdPiece'),d.i32(6)),d.add(d.get('pdPiece'),d.i32(1)),\n"+
    "      d.for_('pdFrom',d.i32(0),d.lt(d.get('pdFrom'),d.i32(64)),d.add(d.get('pdFrom'),d.i32(1)),\n"+
    "        d.for_('pdTo',d.i32(0),d.lt(d.get('pdTo'),d.i32(64)),d.add(d.get('pdTo'),d.i32(1)),\n"+
    "          d.set('pdIdx',d.or(d.shl(d.get('pdPiece'),d.i32(12)),d.or(d.shl(d.get('pdFrom'),d.i32(6)),d.get('pdTo')))),\n"+
    "          d.st32(d.addNoWrap(d.i32("+pstDeltaBase+"),d.shl(d.get('pdIdx'),d.i32(3))),d.sub(h.ld32A(M.MG_PST,d.or(d.shl(d.get('pdPiece'),d.i32(6)),d.get('pdTo'))),h.ld32A(M.MG_PST,d.or(d.shl(d.get('pdPiece'),d.i32(6)),d.get('pdFrom')))),0),\n"+
    "          d.st32(d.addNoWrap(d.i32("+pstDeltaBase+"),d.shl(d.get('pdIdx'),d.i32(3))),d.sub(h.ld32A(M.EG_PST,d.or(d.shl(d.get('pdPiece'),d.i32(6)),d.get('pdTo'))),h.ld32A(M.EG_PST,d.or(d.shl(d.get('pdPiece'),d.i32(6)),d.get('pdFrom')))),4)))),";
  // Lazy build on the first preparePosition: JavaScript has already
  // populated the PST. No per-node table construction.
  function withPstDeltas(search,movegen){
    const [a,b]=functionBlock(search,'preparePosition');
    let prepare=search.slice(a,b);
    const seq=prepare.indexOf("], () => d.seq(");
    if(seq<0)throw Error('missing prepare locals');
    prepare=prepare.slice(0,seq)+", ['pdPiece',T_I32],['pdFrom',T_I32],['pdTo',T_I32],['pdIdx',T_I32]"+prepare.slice(seq);
    prepare=prepare.replace("() => d.seq(","() => d.seq(\n    d.if_(d.eqz(d.ld32(d.i32(0x6330c),0)),[\n"+pstDeltaInit+"\n      d.st32(d.i32(0x6330c),d.i32(1),0)]),");
    search=search.slice(0,a)+prepare+search.slice(b);
    const [m,n]=functionBlock(movegen,'makeMove');
    let block=movegen.slice(m,n);
    const ptr="d.addNoWrap(d.i32("+pstDeltaBase+"),d.shl(d.or(d.shl(d.get('piece'),d.i32(12)),d.or(d.shl(d.and(d.get('pFrom'),d.i32(63)),d.i32(6)),d.and(d.get('pTo'),d.i32(63)))),d.i32(3)))";
    for(const [kind,offset] of [['MG',0],['EG',4]]){
      const original="d.sub(h.ld32A(M."+kind+"_PST, d.get('pTo')), h.ld32A(M."+kind+"_PST, d.get('pFrom')))";
      if(!block.includes(original))throw Error('missing quiet PST delta '+kind);
      block=block.replace(original,"d.ld32("+ptr+","+offset+")");
    }
    return {search,movegen:movegen.slice(0,m)+block+movegen.slice(n)};
  }
  try{
    const pstDeltas=withPstDeltas(foldedSearch,quietKing);
    buildVariant('corrected typed runtime quiet PST deltas',{...pinFoundation,'wasm_v61_layout.cjs':pstDeltaLayout,'wasm_v61_search.cjs':pstDeltas.search,'wasm_v61_movegen.cjs':pstDeltas.movegen},['-O3']);
  }catch(e){console.log('SKIP PST delta',e.message);}


  // A per-ply same-side Bloom mask proves that a path cannot contain
  // the current hash in the common case. Collisions are only false
  // positives: always run the original exact scan when the bit is set.
  function repetitionBloom(src){
    const addr=0x63400;
    const pathStore="h.st64A(M.repPathHash, d.get('ply'), d.gget('hash'))";
    const rootStore="h.st64A(M.repPathHash, d.i32(0), d.gget('hash'))";
    const bit="d.bit64(d.wrap(d.gget('hash')))";
    const prev="d.ifVal(d.ge(d.get('ply'),d.i32(2)),T_I64,h.ld64A("+addr+",d.sub(d.get('ply'),d.i32(2))),d.i64(0n))";
    if(!src.includes(pathStore)||!src.includes(rootStore))throw Error('missing repetition stores');
    src=src.replaceAll(pathStore,pathStore+",h.st64A("+addr+",d.get('ply'),d.i64_or("+prev+","+bit+"))");
    src=src.replace(rootStore,rootStore+",h.st64A("+addr+",d.i32(0),"+bit+")");
    const scanStart=src.indexOf("    d.while_(d.ge(d.get('i'), d.get('minIdx')),",src.indexOf("b.addFunc('isExactDraw'"));
    const scanEnd=src.indexOf("    d.if_(d.and(d.eqz(d.get('count'))",scanStart);
    if(scanStart<0||scanEnd<=scanStart)throw Error('missing path scan');
    const cond="d.ifVal(d.ge(d.get('ply'),d.i32(3)),T_I32,d.i64_ne(d.i64_and(h.ld64A("+addr+",d.sub(d.get('ply'),d.i32(2))),"+bit+"),d.i64(0n)),d.i32(0))";
    return src.slice(0,scanStart)+"    d.if_("+cond+",[\n"+src.slice(scanStart,scanEnd)+"    ]),\n"+src.slice(scanEnd);
  }
  buildVariant('corrected typed endgame repetition bloom',{...pinFoundation,'wasm_v61_search.cjs':repetitionBloom(repRoot)},['-O3']);
  buildVariant('corrected typed endgame combined repetition bloom',{...pinFoundation,'wasm_v61_search.cjs':repetitionBloom(rootRepetitionFast(combinedEndSearch)),'wasm_v61_movegen.cjs':quietKing},['-O3']);

  // Compare an aligned 32-byte TT record against the compact 24-byte
  // record. Each key and payload then fits entirely inside a cache line.
  // Relocate only the private native TT, preserving every public offset.
  const layoutAligned=current['wasm_v61_layout.cjs']
    .replace(/const MEM_PAGES = \d+;/,'const MEM_PAGES = 160;')
    .replace(/ttTable: 0x[0-9A-Fa-f]+,/,'ttTable: 0x600000,')
    .replace('  addr24:','  addr32: (base, idx) => d.addNoWrap(d.i32(base), d.shl(idx, d.i32(5))),\n  addr24:');
  function alignedTT(src){
    return interleaveTT(src).replaceAll('h.addr24(M.ttTable,','h.addr32(M.ttTable,')
      .replace('d.memoryClear(M.ttTable, M.TT_SIZE * 24)','d.memoryClear(M.ttTable, M.TT_SIZE * 32)');
  }
  buildVariant('corrected typed endgame aligned TT root repetition',{...pinFoundation,'wasm_v61_layout.cjs':layoutAligned,'wasm_v61_search.cjs':alignedTT(repRoot)},['-O3']);
  buildVariant('corrected typed endgame aligned TT combined',{...pinFoundation,'wasm_v61_layout.cjs':layoutAligned,'wasm_v61_search.cjs':alignedTT(rootRepetitionFast(transplant(bitPawnSearch,drawFast,'isInsufficientMaterial'))),'wasm_v61_movegen.cjs':quietKing},['-O3']);

  buildVariant('corrected typed endgame root repetition skip',{...pinFoundation,'wasm_v61_search.cjs':repRoot},['-O3']);
  buildVariant('corrected typed endgame combined root repetition',{...pinFoundation,'wasm_v61_search.cjs':rootRepetitionFast(combinedEndSearch),'wasm_v61_movegen.cjs':quietKing},['-O3']);

  // For the separate fixed-work engine, resetting a table can be
  // represented by its existing search age rather than clearing every
  // payload. Every hit must still have the same key and a valid flag.
  // The existing 16-bit age wrap clears all flags before reuse.
  function epochReset(src,recordSize){
    const resetFlag=0x63304;
    const flag="d.ne(d.ld8u(d.get('ttPtr'), 11), d.i32(0))";
    if(!src.includes(flag))throw Error('missing TT validity anchor');
    src=src.replace(flag,"d.and("+flag+",d.or(d.eqz(d.ld32(d.i32("+resetFlag+"),0)),d.eq(d.ld16u(d.get('ttPtr'),12),d.gget('searchAge'))))");
    const clear="d.memoryClear(M.ttTable, M.TT_SIZE * "+recordSize+")";
    if(!src.includes(clear))throw Error('missing TT reset anchor');
    return src.replace(clear,"d.st32(d.i32("+resetFlag+"),d.i32(1),0)");
  }
  buildVariant('corrected typed endgame exact TT epoch reset',{...pinFoundation,'wasm_v61_search.cjs':epochReset(qfast,16)},['-O3']);
  buildVariant('corrected typed endgame exact TT epoch reset combined',{...pinFoundation,'wasm_v61_search.cjs':epochReset(combinedEndSearch,24)},['-O3']);

  buildVariant('corrected typed endgame combined search',{...pinFoundation,'wasm_v61_search.cjs':combinedEndSearch},['-O3']);
  buildVariant('corrected typed endgame combined search quiet king',{...pinFoundation,'wasm_v61_search.cjs':combinedEndSearch,'wasm_v61_movegen.cjs':quietKing},['-O3']);


  // Captured pieces have the opposite sign to the moving side, and
  // moving pieces have the same sign. Multiplying by that invariant
  // sign avoids abs expansion in the hot move generation loops.
  let signMove=newMovegen;
  for(const name of ['generateCaptures','generatePseudoMoves','generateQuietMoves']){
    const [a,b]=functionBlock(signMove,name);
    let fn=signMove.slice(a,b);
    fn=fn.replaceAll("d.abs32(h.getBoard(d.get('from')))","d.mul(d.get('us'),h.getBoard(d.get('from')))");
    fn=fn.replaceAll("d.abs32(h.getBoard(d.get('to')))","d.mul(d.neg(d.get('us')),h.getBoard(d.get('to')))");
    fn=fn.replaceAll("d.eq(d.ifVal(d.gt(d.get('t'), d.i32(0)), T_I32, d.i32(1), d.i32(-1)), d.neg(d.get('us')))","d.lt(d.mul(d.get('t'),d.get('us')),d.i32(0))");
    signMove=signMove.slice(0,a)+fn+signMove.slice(b);
  }
  buildVariant('corrected typed compiler signed move generation',{...pinFoundation,'wasm_v61_movegen.cjs':signMove},['-O3']);
  buildVariant('corrected typed compiler signed move generation quiet king',{...pinFoundation,'wasm_v61_movegen.cjs':transplant(transplant(transplant(quietKing,signMove,'generateCaptures'),signMove,'generatePseudoMoves'),signMove,'generateQuietMoves')},['-O3']);
  // Direction-specialized slider emission removes the dynamic ray
  // address and direction loop, but retains the exact original order.
  function unrollSliderRays(src,names){
    for(const name of names){
      const [a,b]=functionBlock(src,name);
      let block=src.slice(a,b);
      const loopStart=block.indexOf("d.for_('dir', d.get('dStart')");
      if(loopStart<0)throw Error('missing slider loop '+name);
      const argStart=loopStart+"d.for_(".length;
      let depth=1,close=argStart;
      for(;close<block.length;close++){
        if(block[close]==='(')depth++;
        else if(block[close]===')'&&--depth===0)break;
      }
      const args=splitTopArgs(block.slice(argStart,close));
      if(args.length<5)throw Error('invalid slider arguments '+name);
      const body=args.slice(4).join(',\n');
      const group=(first,last)=>Array.from({length:last-first},(_,i)=>body.replaceAll("d.get('dir')","d.i32("+(first+i)+")")).join(',\n');
      const replacement="d.seq(d.if_(d.ne(d.get('type'),d.i32(4)),["+group(0,4)+"]),d.if_(d.ne(d.get('type'),d.i32(3)),["+group(4,8)+"]))";
      block=block.slice(0,loopStart)+replacement+block.slice(close+1);
      block=block.replace(/\s*d\.set\('dStart', d\.ifVal\(d\.eq\(d\.get\('type'\), d\.i32\(4\)\), T_I32, d\.i32\(4\), d\.i32\(0\)\)\),\n\s*d\.set\('dEnd', d\.ifVal\(d\.eq\(d\.get\('type'\), d\.i32\(3\)\), T_I32, d\.i32\(4\), d\.i32\(8\)\)\),/g,'');
      src=src.slice(0,a)+block+src.slice(b);
    }
    return src;
  }
  const unrolledQuietRays=unrollSliderRays(quietKing,['generateQuietMoves']);
  const unrolledCaptureRays=unrollSliderRays(quietKing,['generateCaptures']);
  buildVariant('corrected typed endgame unrolled quiet rays',{...pinFoundation,'wasm_v61_search.cjs':repRoot,'wasm_v61_movegen.cjs':unrolledQuietRays},['-O3']);
  buildVariant('corrected typed endgame unrolled capture rays',{...pinFoundation,'wasm_v61_search.cjs':foldedSearch,'wasm_v61_movegen.cjs':unrolledCaptureRays},['-O3']);

  buildVariant('corrected typed endgame combined signed movegen',{...pinFoundation,'wasm_v61_search.cjs':combinedEndSearch,'wasm_v61_movegen.cjs':transplant(transplant(transplant(quietKing,signMove,'generateCaptures'),signMove,'generatePseudoMoves'),signMove,'generateQuietMoves')},['-O3']);
  if(mobCountV2===8)buildVariant('corrected typed endgame combined mobility repetition',{...pinFoundation,'wasm_v61_search.cjs':rootRepetitionFast(combinedEndSearch),'wasm_v61_movegen.cjs':transplant(transplant(transplant(quietKing,signMove,'generateCaptures'),signMove,'generatePseudoMoves'),signMove,'generateQuietMoves'),'wasm_armx15_eval.cjs':branchlessMobV2},['-O3']);

  // Specialize attack queries once on color instead of selecting a
  // different bitboard at each pawn, knight and slider test.
  function splitTopArgs(str){
    const args=[];let depth=0,start=0,quote=null;
    for(let i=0;i<str.length;i++){
      const ch=str[i];
      if(quote){if(ch===quote&&str[i-1]!=='\\')quote=null;continue;}
      if(ch==="'"||ch==='"'){quote=ch;continue;}
      if(ch==='('||ch==='['||ch==='{')depth++;
      if(ch===')'||ch===']'||ch==='}')depth--;
      if(ch===','&&depth===0){args.push(str.slice(start,i).trim());start=i+1;}
    }
    args.push(str.slice(start).trim());return args;
  }
  function specializedAttacks(src){
    const [start,end]=functionBlock(src,'isSquareAttacked');
    const block=src.slice(start,end);
    const seq=block.indexOf("() => d.seq(");
    const close=block.lastIndexOf("), true);");
    if(seq<0||close<seq)throw Error('attack body anchor');
    const body=block.slice(seq+"() => d.seq(".length,close);
    function specialize(white){
      let out=body;const key="d.ifVal(d.get('white'),";
      let i=out.indexOf(key),count=0;
      while(i>=0){
        const argStart=i+"d.ifVal(".length;
        let n=1,j=argStart;
        // Find the matching close by simple balanced parentheses.
        n=1;j=argStart;
        for(;j<out.length;j++){if(out[j]==='(')n++;else if(out[j]===')'&&--n===0)break;}
        const args=splitTopArgs(out.slice(argStart,j));
        if(args.length!==4)throw Error('attack arguments '+args.length);
        out=out.slice(0,i)+args[white?2:3]+out.slice(j+1);count++;i=out.indexOf(key);
      }
      if(count<5)throw Error('attack specialization incomplete '+count);
      return out.replace("    d.set('white', d.eq(d.get('bySide'), d.i32(1))),","").replace(/,?\s*d\.i32\(0\)\s*$/,'');
    }
    const replacement=block.slice(0,seq)+"() => d.seq(\n    d.if_(d.eq(d.get('bySide'),d.i32(1)),["+specialize(true)+"],[ "+specialize(false)+"]),\n    d.i32(0)\n  "+block.slice(close);
    return src.slice(0,start)+replacement+src.slice(end);
  }
  let sideAttack=newMovegen;
  try{sideAttack=specializedAttacks(newMovegen);}catch(e){console.log('SKIP attack specialization',e.message);}
  const sideAttackQuiet=transplant(quietKing,sideAttack,'isSquareAttacked');
  buildVariant('corrected typed compiler color specialized attacks',{...pinFoundation,'wasm_v61_movegen.cjs':sideAttack},['-O3']);
  buildVariant('corrected typed compiler color specialized attacks quiet king',{...pinFoundation,'wasm_v61_movegen.cjs':sideAttackQuiet},['-O3']);

  // Fixed-work entry resets all history before prepareSearch. Avoid
  // immediately walking 57,344 known-zero history elements. The marker
  // lives just beyond the undo-null-ply stack and is cleared on every preparation.
  const markerAddress=0x63300;
  let resetSearch=qfast.replace("b.addFunc('clearSearchTables', [], T_VOID, [], () => d.seq(","b.addFunc('clearSearchTables', [], T_VOID, [], () => d.seq(\n    d.st32(d.i32("+markerAddress+"),d.i32(1),0),");
  const decayA=resetSearch.indexOf("    d.for_('i', d.i32(0), d.lt(d.get('i'), d.i32(8192)),",resetSearch.indexOf("b.addFunc('prepareSearch'"));
  const decayB=resetSearch.indexOf("    h.st64A(M.repPathHash, d.i32(0),",decayA);
  if(decayA>=0&&decayB>decayA){
    resetSearch=resetSearch.slice(0,decayA)+"    d.if_(d.eqz(d.ld32(d.i32("+markerAddress+"),0)),[\n"+resetSearch.slice(decayA,decayB)+"    ]),\n    d.st32(d.i32("+markerAddress+"),d.i32(0),0),\n"+resetSearch.slice(decayB);
    // A one-legal-move preparation can return before touching history;
    // retaining the marker is safe until a real search begins.
    buildVariant('corrected typed compiler skip zero history decay',{...pinFoundation,'wasm_v61_search.cjs':resetSearch},['-O3']);
    buildVariant('corrected typed compiler skip zero history decay quiet king',{...pinFoundation,'wasm_v61_search.cjs':resetSearch,'wasm_v61_movegen.cjs':quietKing},['-O3']);
  }

  // Test the same engine semantics with compiler-only variations.
  const pinOriginal={...typedOpts,'wasm_armx15_eval.cjs':pinEval};
  buildVariant('corrected typed compiler pin O2',pinOriginal,['-O2']);
  buildVariant('corrected typed compiler pin O4',pinOriginal,['-O4']);
  buildVariant('corrected typed compiler pin converge O3',pinOriginal,['-O3','--converge']);
  buildVariant('corrected typed compiler pin converge O4',pinOriginal,['-O4','--converge']);
  buildVariant('corrected typed compiler quiet king converge O3',{...pinFoundation,'wasm_v61_movegen.cjs':quietKing},['-O3','--converge']);

  // Quiet moves perform four independent PST loads. Precombine the
  // immutable per-piece values into adjacent i32 pairs for locality.
  // Preserve all values and the exact signed arithmetic.
  const packedPstBase=0x64000;
  const layoutPst=pawnBase['wasm_v61_layout.cjs']??current['wasm_v61_layout.cjs'];
  const pstInit=newSearch.indexOf("b.addFunc('preparePosition'");
  const pstPrepEnd=newSearch.indexOf("\n  b.addFunc('",pstInit+10);
  // Read the existing JS-populated tables during preparePosition,
  // never assume the values or change the tables visible to JS.
  const prepareAnchor="b.addFunc('preparePosition'";
  const pp=qfast.indexOf(prepareAnchor);
  const seq=qfast.indexOf("() => d.seq(",pp);
  if(pp>=0&&seq>=0){
    const loc=qfast.lastIndexOf("]",seq);
    const preparePrefix=qfast.slice(pp,seq);
    if(loc>pp&&preparePrefix.includes("T_I32")){
      const prepared=qfast.slice(0,loc)+", ['pstIndex', T_I32]"+qfast.slice(loc,seq)+"() => d.seq(\n    d.for_('pstIndex',d.i32(0),d.lt(d.get('pstIndex'),d.i32(448)),d.add(d.get('pstIndex'),d.i32(1)),\n      d.st32(d.addNoWrap(d.i32("+packedPstBase+"),d.shl(d.get('pstIndex'),d.i32(3))),h.ld32A(M.MG_PST,d.get('pstIndex')),0),\n      d.st32(d.addNoWrap(d.i32("+packedPstBase+"),d.shl(d.get('pstIndex'),d.i32(3))),h.ld32A(M.EG_PST,d.get('pstIndex')),4)),\n"+qfast.slice(seq+"() => d.seq(".length);
      const packedMove=quietKing.replace(/h\.ld32A\(M\.(MG|EG)_PST, d\.get\('(pFrom|pTo)'\)\)/g,(_,kind,v)=>"d.ld32(d.addNoWrap(d.i32("+packedPstBase+"),d.shl(d.get('"+v+"'),d.i32(3))),"+(kind==='MG'?0:4)+")");
      if(packedMove!==quietKing)buildVariant('corrected typed stack quiet king with pins packed PST',{...pinFoundation,'wasm_v61_search.cjs':prepared,'wasm_v61_movegen.cjs':packedMove},['-O3']);
    }
  }

  // Compare two path hashes per iteration without changing repetition
  // counts or the historical position boundary. A repeated position
  // is still recognised at precisely the same node.
  const repStart=qfast.indexOf("    d.while_(d.ge(d.get('i'), d.get('minIdx')),",qfast.indexOf("b.addFunc('isExactDraw'"));
  const repEnd=qfast.indexOf("    // Irreversible moves",repStart);
  if(repStart>=0&&repEnd>repStart){
    const scan=qfast.slice(repStart,repEnd);
    const doubleScan="    d.while_(d.ge(d.sub(d.get('i'),d.i32(2)),d.get('minIdx')),\n"+
      "      d.set('count',d.add(d.get('count'),d.add(d.i64_eq(h.ld64A(M.repPathHash,d.get('i')),d.get('curHash')),d.i64_eq(h.ld64A(M.repPathHash,d.sub(d.get('i'),d.i32(2))),d.get('curHash'))))),\n"+
      "      d.if_(d.ge(d.get('count'),d.i32(2)),[d.ret(d.i32(1))]),\n"+
      "      d.set('i',d.sub(d.get('i'),d.i32(4)))\n"+
      "    ),\n"+
      "    d.if_(d.ge(d.get('i'),d.get('minIdx')),[d.set('count',d.add(d.get('count'),d.i64_eq(h.ld64A(M.repPathHash,d.get('i')),d.get('curHash')))),d.if_(d.ge(d.get('count'),d.i32(2)),[d.ret(d.i32(1))])]),\n";
    const repSearch=qfast.slice(0,repStart)+doubleScan+qfast.slice(repEnd);
    buildVariant('corrected typed stack unrolled exact repetitions',{...pinFoundation,'wasm_v61_search.cjs':repSearch},['-O3']);
    buildVariant('corrected typed stack unrolled exact repetitions and quiet kings',{...pinFoundation,'wasm_v61_search.cjs':repSearch,'wasm_v61_movegen.cjs':quietKing},['-O3']);
  }

  buildVariant('corrected typed stack quiet king with pins',{...pinFoundation,'wasm_v61_movegen.cjs':quietKing},['-O3']);
  buildVariant('corrected typed stack quiet king with pins and trade',{...pinFoundation,'wasm_v61_movegen.cjs':quietKing,'wasm_armx15_eval.cjs':pinTrade},['-O3']);
  buildVariant('corrected typed stack quiet king with pins and king zones',{...pinFoundation,'wasm_v61_movegen.cjs':quietKing,'wasm_armx15_eval.cjs':pinHome},['-O3']);
  buildVariant('corrected typed stack quiet king with pins compact code',{...pinFoundation,'wasm_v61_movegen.cjs':quietKing},['-Os']);

  // Precompute exactly the two existing king-zone expressions for each
  // king square. No chess weights or board-state logic change.
  const zoneBytes=[];
  for(const direction of [-1,1])for(let sq=0;sq<64;sq++){
    let mask=0n;const f=sq&7,r=sq>>3;
    for(let df=-1;df<=1;df++)for(let dr=-1;dr<=1;dr++){
      const x=f+df,y=r+dr;if(x>=0&&x<8&&y>=0&&y<8)mask|=1n<<BigInt(y*8+x);
    }
    mask=BigInt.asUintN(64,mask|(direction===-1?mask>>8n:mask<<8n));
    for(let k=0;k<8;k++)zoneBytes.push(Number((mask>>BigInt(k*8))&255n));
  }
  let zones=pinEval.replace("function addEvalFuncs(b) {","function addEvalFuncs(b) {\n  b.addDataSegment(0xf800,Uint8Array.from("+JSON.stringify(zoneBytes)+"));");
  for(const [side,king,addr,shift] of [['w','bkL',0xf800,'i64_shru'],['b','wkL',0xfa00,'i64_shl']]){
    const a="    d.set('"+side+"KZone', d.i64_or(h.ld64A(M.KING_ATK, d.get('"+king+"')), d.bit64(d.get('"+king+"')))),\n    d.set('"+side+"KZone', d.i64_or(d.get('"+side+"KZone'), d."+shift+"(d.get('"+side+"KZone'), d.i64(8n)))),";
    if(!zones.includes(a))throw Error('king-zone anchor '+side);
    zones=zones.replace(a,"    d.set('"+side+"KZone',h.ld64A("+addr+",d.get('"+king+"'))),");
  }
  let regionEval=zones;
  for(const [lo,hi] of [[3,5],[2,4]]){
    let mask=0n;for(let rank=lo;rank<=hi;rank++)mask|=126n<<BigInt(rank*8);
    const a="d.and(d.and(d.ge(d.get('r'), d.i32("+lo+")), d.le(d.get('r'), d.i32("+hi+"))),\n          d.and(d.ge(d.get('f'), d.i32(1)), d.le(d.get('f'), d.i32(6))))";
    regionEval=regionEval.replaceAll(a,"d.i64_ne(d.i64_and(d.bit64(d.get('sq')),d.i64("+mask+"n)),d.i64(0n))");
  }
  buildVariant('corrected typed stack king-zone lookup',{...pinFoundation,'wasm_armx15_eval.cjs':zones},['-O3']);
  buildVariant('corrected typed stack king-zone lookup and outpost region',{...pinFoundation,'wasm_armx15_eval.cjs':regionEval},['-O3']);

  // Replace conditional constant score updates with equivalent boolean
  // multiplication. Every matched condition is a pure 0/1 predicate.
  const openingStart=pinEval.indexOf("  b.addFunc('evaluateOpeningAndShield'");
  const openingEnd=pinEval.indexOf("  // 7. evaluatePassedKingRace",openingStart);
  if(openingStart<0||openingEnd<0)throw Error('opening section not found');
  let openingCount=0;
  const openingBody=pinEval.slice(openingStart,openingEnd).replace(/^([ ]*)d\.if_\((.+), \[d\.set\('mg', d\.(add|sub)\(d\.get\('mg'\), d\.i32\((\d+)\)\)\)\]\),$/gm,(_,indent,cond,op,n)=>{
    openingCount++;
    return indent+"d.set('mg',d."+op+"(d.get('mg'),d.mul(d.i32("+n+"),"+cond+"))),";
  });
  if(openingCount>=20){
    const branchlessOpening=pinEval.slice(0,openingStart)+openingBody+pinEval.slice(openingEnd);
    buildVariant('corrected typed stack branchless opening',{...pinFoundation,'wasm_armx15_eval.cjs':branchlessOpening},['-O3']);
    buildVariant('corrected typed stack branchless opening and king zones',{...pinFoundation,'wasm_armx15_eval.cjs':transplant(pinHome,branchlessOpening,'evaluateOpeningAndShield')},['-O3']);
  }else console.log('SKIP opening count',openingCount);

  buildVariant('corrected typed stack reference',pinFoundation,['-O3']);
  buildVariant('corrected typed stack pin and trade',{...pinFoundation,'wasm_armx15_eval.cjs':pinTrade},['-O3']);
  buildVariant('corrected typed stack pin and pawn cache',{...pinFoundation,'wasm_armx15_eval.cjs':pinPawn},['-O3']);
  buildVariant('corrected typed stack pin and king zones',{...pinFoundation,'wasm_armx15_eval.cjs':pinHome},['-O3']);
  buildVariant('corrected typed stack trade pawn TT',{...pinFoundation,'wasm_armx15_eval.cjs':pinTradePawn,'wasm_v61_search.cjs':ttBoth},['-O3']);
  buildVariant('corrected typed stack trade pawn TT undo',{...pinFoundation,'wasm_armx15_eval.cjs':pinTradePawn,'wasm_v61_search.cjs':ttBoth,'wasm_v61_movegen.cjs':pairMove},['-O3']);
  buildVariant('corrected typed stack pin and TT',{...pinFoundation,'wasm_v61_search.cjs':ttBoth},['-O3']);
  buildVariant('corrected typed stack pin and hash undo',{...pinFoundation,'wasm_v61_movegen.cjs':hashXor},['-O3']);

  buildVariant('corrected typed release XOR and hash',{...releaseOpts,'wasm_v61_movegen.cjs':hashXor},['-O3']);
  buildVariant('corrected typed release packed scores',{...releaseOpts,'wasm_v61_movegen.cjs':pairMove},['-O3']);
  buildVariant('corrected typed release pin geometry',{...releaseOpts,'wasm_armx15_eval.cjs':pinEval},['-O3']);
  buildVariant('corrected typed release compact pawn cache Os',{...releaseOpts,'wasm_armx15_eval.cjs':pawnPacked},['-Os']);
  const pinPawnPacked=packedPawnCache(pinEval,['Key','Mg','Eg','WFiles','BFiles','WPass','BPass']);
  buildVariant('corrected typed release compact pawn cache and exact pins',{...releaseOpts,'wasm_armx15_eval.cjs':pinPawnPacked},['-O3']);
  buildVariant('corrected typed release compact pawn cache and exact pins Os',{...releaseOpts,'wasm_armx15_eval.cjs':pinPawnPacked},['-Os']);

  buildVariant('corrected typed release combined hash XOR pins',{...releaseOpts,'wasm_v61_movegen.cjs':hashXor,'wasm_armx15_eval.cjs':pinEval},['-O3']);
  if(castleCount===2)buildVariant('corrected typed release castle pins',{...releaseOpts,'wasm_v61_movegen.cjs':castleMove,'wasm_armx15_eval.cjs':pinEval},['-O3']);
  buildVariant('corrected typed release size tuning',releaseOpts,['-Os']);

  buildVariant('corrected typed bitboards optimized search',{...pawnBase,'wasm_v61_search.cjs':oldEvalSearch,'wasm_v61_movegen.cjs':newMovegen,'wasm_armx15_eval.cjs':newEval});
  // Keep original alpha-beta and qsearch for a second independent variant.
  // Fast direct evaluator uses the same scoring terms, but only keep if
  // exact search parity succeeds with the old search control flow.
  // Bisect the one-node divergence: preserve the released SEE direction
  // order and the entire original final legality check.
  const seeA=newMovegen.indexOf("  b.addFunc('seeCapture'");
  const seeB=oldMovegen.indexOf("  b.addFunc('seeCapture'");
  const oldSeeTyped=newMovegen.slice(0,seeA)+oldMovegen.slice(seeB);
  const oldK=oldMovegen.indexOf("d.set('kIdx',",oldMovegen.indexOf("b.addFunc('makeMove'"));
  const newK=newMovegen.indexOf("d.set('kIdx',",newMovegen.indexOf("b.addFunc('makeMove'"));
  const tail="\n  // 9. makeNullMove";
  const restoredLegality=newMovegen.slice(0,newK)+oldMovegen.slice(oldK,oldMovegen.indexOf(tail,oldK))+newMovegen.slice(newMovegen.indexOf(tail,newK));
  const restored=restoredLegality.replace("['oppSliders', T_I64]","['oppSliders', T_I64], ['oppNp', T_I64]");
  const restoredSee=restored.slice(0,restored.indexOf("  b.addFunc('seeCapture'"))+oldMovegen.slice(seeB);
  const typedOldAttack=transplant(restoredSee,magicAttack,'isSquareAttacked');
  buildVariant('typed bitboards preserving all original attack semantics',{...pawnBase,'wasm_v61_search.cjs':hybrid,'wasm_v61_movegen.cjs':typedOldAttack});
  buildVariant('typed evaluation preserving all original attack semantics',{...pawnBase,'wasm_v61_search.cjs':hybrid,'wasm_v61_movegen.cjs':typedOldAttack,'wasm_armx15_eval.cjs':newEval});



  // Alternative: keep branchless score comparisons on small move lists.
  const branchless=exactSearch.replace("    d.if_(d.gt(d.get('sc'), d.get('bestSc')), [\n      d.set('bestSc', d.get('sc')),\n      d.set('bestPtr', d.get('p'))\n    ])","    d.set('better', d.gt(d.get('sc'), d.get('bestSc'))),\n    d.set('bestSc', d.select(d.get('sc'), d.get('bestSc'), d.get('better'))),\n    d.set('bestPtr', d.select(d.get('p'), d.get('bestPtr'), d.get('better')))");



}
// Direct full-game trials do not discard candidates based on isolated
// position speed: the user's actual acceptance metric is complete games.
if(process.env.STONEFISH_FULL_CANDIDATE){
  if(candidates.length!==1)throw Error('Expected exactly one candidate build, got '+candidates.length);
  const candidate=candidates[0];
  const result=fullGames(candidate.binary,candidate.name);
  const mainRef=execFileSync('git',['rev-parse','origin/main'],{encoding:'utf8'}).trim();
  const mainSource=execFileSync('git',['show',mainRef+':'+file],{encoding:'utf8',maxBuffer:4000000});
  const mainBinary=Buffer.from(mainSource.match(marker)[1],'base64');
  if(mainBinary.equals(candidate.binary))throw Error('Candidate already on main');
  const direct=fullGames(candidate.binary,candidate.name+' vs '+mainRef,mainBinary);
  console.log('EXACT_RELEASE_GATE',JSON.stringify({mainRef,direct,original:result,targetMet:result.speed>=1.2&&result.meanGameSpeed>=1.2}));
  if(direct.speed<=1.003||direct.meanGameSpeed<=1.003)throw Error('No reproducible speed improvement over current main');
  fs.writeFileSync(file,original.replace(marker,()=> "/* __WASM_B64_START__ */ '"+candidate.binary.toString('base64')+"'"));
  fs.writeFileSync('/tmp/stonefish-result.json',JSON.stringify({mainRef,direct,original:result,targetMet:result.speed>=1.2&&result.meanGameSpeed>=1.2},null,2));
  const encoded=candidate.binary.toString('base64');
  for(let i=0;i<encoded.length;i+=2048)console.log('VERIFIED_WASM_CHUNK '+(i/2048)+' '+encoded.slice(i,i+2048));
  process.exit(0);
}
// Compare each candidate against the same current main binary as well
// as the original baseline; choose based on direct measured improvement.
execFileSync('git',['fetch','--depth=1','origin','main'],{stdio:'pipe'});
const publishedSource=execFileSync('git',['show','FETCH_HEAD:'+file],{encoding:'utf8',maxBuffer:4000000});
const publishedBinary=Buffer.from(publishedSource.match(marker)[1],'base64');
const publishedCtx=runtime(publishedBinary);
const directResults=[];
let best=null;
for(const candidate of candidates){
  try{
    const ctx=runtime(candidate.binary);
    // Warm both instances; fixed-work resets mutable search state.
    for(const fen of fens.slice(0,3)){run(base,fen,65536);run(ctx,fen,65536);}
    let bt=0,ct=0,count=0,matched=true;
    for(const fen of fens){
      const a=run(base,fen,1048576,7),b=run(ctx,fen,1048576,7);
      if(a.signature!==b.signature){console.log('FIXED DEPTH MISMATCH',candidate.name,fen,a.signature,b.signature);matched=false;break;}
    }
    if(!matched)continue;
    for(let round=0;round<2&&matched;round++){
      const budget=round===0?65536:196608;
      for(let i=0;i<fens.length;i++){
        let a,b;
        if((i+round)%2){b=run(ctx,fens[i],budget);a=run(base,fens[i],budget);}
        else{a=run(base,fens[i],budget);b=run(ctx,fens[i],budget);}
        if(a.signature!==b.signature){console.log('MISMATCH',candidate.name,fens[i],a.signature,b.signature);matched=false;break;}
        bt+=a.elapsed;ct+=b.elapsed;count++;
      }
    }
    if(!matched)continue;
    const speed=bt/ct;
    console.log('RESULT',JSON.stringify({name:candidate.name,count,baselineMs:bt,candidateMs:ct,speed}));
    if(candidate.binary.equals(publishedBinary)){console.log('ALREADY_MAIN',candidate.name);continue;}
    for(const fen of fens.slice(0,3))run(publishedCtx,fen,65536);
    let pt=0,nt=0;
    for(let round=0;round<2;round++)for(let i=0;i<fens.length;i++){
      let a,b;
      if((round+i)%2){a=run(publishedCtx,fens[i],262144);b=run(ctx,fens[i],262144);}
      else{b=run(ctx,fens[i],262144);a=run(publishedCtx,fens[i],262144);}
      if(a.signature!==b.signature)throw Error('Direct parity mismatch '+fens[i]);
      pt+=a.elapsed;nt+=b.elapsed;
    }
    const direct=pt/nt;
    console.log('DIRECT',JSON.stringify({name:candidate.name,speed:direct,matched:fens.length*2}));
    directResults.push({name:candidate.name,speed:direct});
    if(direct>1.003&&(!best||direct>best.direct))best={...candidate,speed,count,direct};
  }catch(e){console.log('CANDIDATE FAILED',candidate.name,e.stack);}
}
if(!best){console.log('NO EQUIVALENT CANDIDATE');process.exitCode=1;}
else{
  const ctx=runtime(best.binary);
  for(const fen of fens.slice(0,3)){run(ctx,fen,65536);run(base,fen,65536);}
  let bt=0,ct=0;
  for(let i=0;i<fens.length;i++){
    let a,b;
    if(i%2){a=run(base,fens[i],393216);b=run(ctx,fens[i],393216);}
    else{b=run(ctx,fens[i],393216);a=run(base,fens[i],393216);}
    if(a.signature!==b.signature)throw Error('Confirmation mismatch on '+fens[i]);
    bt+=a.elapsed;ct+=b.elapsed;
  }
  const speed=bt/ct;
  const result={name:best.name,initialSpeed:best.speed,confirmationSpeed:speed,matched:best.count+fens.length};
  console.log('CONFIRMATION',JSON.stringify(result));
  if(best.speed<=1 || speed<=1)throw Error('No repeatable speed increase');
  execFileSync('git',['fetch','--depth=1','origin','main'],{stdio:'pipe'});
  const mainSource=execFileSync('git',['show','FETCH_HEAD:'+file],{encoding:'utf8',maxBuffer:4000000});
  const mainBinary=Buffer.from(mainSource.match(marker)[1],'base64');
  if(mainBinary.equals(best.binary)){console.log('CURRENT_MAIN identical');process.exit(0);}
  const mainCtx=runtime(mainBinary);
  for(const fen of fens.slice(0,3)){run(mainCtx,fen,65536);run(ctx,fen,65536);}
  let mt=0,nt=0;
  for(let round=0;round<2;round++)for(let i=0;i<fens.length;i++){
    let a,b;
    if((round+i)%2){a=run(mainCtx,fens[i],393216);b=run(ctx,fens[i],393216);}
    else{b=run(ctx,fens[i],393216);a=run(mainCtx,fens[i],393216);}
    if(a.signature!==b.signature)throw Error('Current main parity mismatch '+fens[i]);
    mt+=a.elapsed;nt+=b.elapsed;
  }
  const comparedMain=execFileSync('git',['rev-parse','FETCH_HEAD'],{encoding:'utf8'}).trim();
  console.log('CURRENT_MAIN',JSON.stringify({speed:mt/nt,matched:fens.length*2,comparedMain}));
  // Larger release gate: rotate baseline, current main and candidate.
  for(let g=0;g<12;g++){
    const game=new base.Chess();
    for(let ply=0;ply<55;ply++){
      const moves=game.fastMoves();
      if(!moves.length||game.game_over())break;
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      game.fastApply(moves[seed%moves.length]);
      if(ply>=11&&ply%6===5)fens.push(game.fen());
    }
  }
  const engines=[base,mainCtx,ctx],times=[0,0,0],rounds=[];
  for(const engine of engines)for(const fen of fens.slice(0,6))run(engine,fen,262144);
  for(let round=0;round<3;round++){
    const rt=[0,0,0],budget=[65536,262144,131072][round];
    for(let i=0;i<fens.length;i++){
      const results=[];
      for(let j=0;j<3;j++){
        const idx=(i+round+j)%3;
        results[idx]=run(engines[idx],fens[i],budget);
      }
      if(results.some(x=>x.signature!==results[0].signature))throw Error('Expanded parity mismatch '+fens[i]);
      results.forEach((x,j)=>rt[j]+=x.elapsed);
    }
    rt.forEach((x,j)=>times[j]+=x);
    rounds.push({original:rt[0]/rt[2],main:rt[1]/rt[2]});
  }
  console.log('EXPANDED_GATE',JSON.stringify({name:best.name,comparedMain,positions:fens.length,matched:fens.length*3,original:times[0]/times[2],main:times[1]/times[2],rounds}));
  if(times[1]/times[2]<=1.003)throw Error('Expanded benchmark rejects candidate');
  if(mt/nt<=1.003)throw Error('No measured improvement over current main');
  const gameResult=fullGames(best.binary,best.name);
  if(gameResult.speed<1.2||gameResult.meanGameSpeed<1.2)throw Error('20-game speed target not met');
  result.gameResult=gameResult;
  fs.writeFileSync(file,original.replace(marker,()=> "/* __WASM_B64_START__ */ '"+best.binary.toString('base64')+"'"));
  fs.writeFileSync('/tmp/stonefish-result.json',JSON.stringify(result,null,2));
  const encoded=best.binary.toString('base64');
  for(let i=0;i<encoded.length;i+=2048)console.log('VERIFIED_WASM_CHUNK '+(i/2048)+' '+encoded.slice(i,i+2048));
  if(best.speed<1.2||speed<1.2)console.log('TARGET NOT MET');
}
