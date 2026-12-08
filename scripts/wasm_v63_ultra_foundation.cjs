// Source-level reconstruction of the verified compact-pawn kernel on main.
// Only used to build v6.3 Ultra; no legacy kernel is modified.
function releasedFoundation(saved,old,block,transplant){
  const newEval=saved['wasm_armx15_eval.cjs'];
  const newMovegen=saved['wasm_v61_movegen.cjs'].replace("d.if_(d.and(d.gget('castling'),","d.if_(d.and(d.ne(d.gget('castling'), d.i32(0)),");
  const hybrid=transplant(old('wasm_v61_search.cjs'),saved['wasm_v61_search.cjs'],'preparePosition');
  const qfast=hybrid.replace("d.set('standPat', d.call('evaluate'))","d.set('standPat', d.call('evaluateMiss', d.get('ePtr')))");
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
  }


  function interleaveTT(src){
    src=src.replaceAll("h.addr16(M.ttTable,","h.addr24(M.ttTable,");
    src=src.replace("h.ld64A(TT_KEYS, index)","d.ld64(d.get('ttPtr'),16)");
    src=src.replace("h.st64A(TT_KEYS, d.get('ttIdx'), d.gget('hash'))","d.st64(d.get('ptr'),d.gget('hash'),16)");
    src=src.replace("d.memoryClear(M.ttTable, M.TT_SIZE * 16)","d.memoryClear(M.ttTable, M.TT_SIZE * 24)");
    if(/h\.(ld64A|st64A)\(TT_KEYS/.test(src))throw Error('unconverted TT key access');
    return src;
  }

  const [drawA,drawB]=block(qfast,'isInsufficientMaterial');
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

  const directEval=qfast.replace("d.set('staticEval', d.call('evaluate'))","d.set('staticEval', d.call('evaluateMiss', d.get('ePtr')))");
  // Both original comparisons are boolean; exact AND/OR semantics
  // allow lazy checks to use the already-maintained pawn bitboards.
  const bitPawnSearch=directEval.replaceAll("d.gt(h.getPCnt(d.i32(1)), d.i32(0))","d.eqz(d.i64_eqz(d.gget('wPawns')))").replaceAll("d.gt(h.getPCnt(d.i32(8)), d.i32(0))","d.eqz(d.i64_eqz(d.gget('bPawns')))");
  // Combine exact cache-probe and draw improvements with the
  // interleaved TT after checking each source substitution.
  const combinedEndSearch=interleaveTT(transplant(bitPawnSearch,drawFast,'isInsufficientMaterial'));

  function rootRepetitionFast(src){
    const flagAddress=0x63308;
    const init="    d.gset('rootHistLen', d.get('rhCount')),";
    const lookup="    // Irreversible moves below the root make the historical positions unreachable.";
    if(!src.includes(init)||!src.includes(lookup))throw Error('repetition anchor');
    src=src.replace(init,init+"\n    d.st32(d.i32("+flagAddress+"),d.i32(0),0),\n    d.if_(d.gget('exactRepetition'),[d.for_('i',d.i32(0),d.lt(d.get('i'),d.get('rhCount')),d.add(d.get('i'),d.i32(1)),d.if_(d.ge(h.ld8uA(M.rootHistCounts,d.get('i')),d.i32(2)),[d.st32(d.i32("+flagAddress+"),d.i32(1),0)]))]),");
    return src.replace(lookup,"    d.if_(d.and(d.eqz(d.get('count')),d.eqz(d.ld32(d.i32("+flagAddress+"),0))),[d.ret(d.i32(0))]),\n"+lookup);
  }

  function reuseFoldedIndex(src){
    for(const name of ['qsearch','alphaBeta']){
      const [a,b]=block(src,name);
      const block=src.slice(a,b);
      const next=block.replaceAll("h.evalCacheIdx()","d.and(d.get('ttIdx'),d.i32(M.EVAL_CACHE_MASK))");
      if(next===block)throw Error('missing cache index in '+name);
      src=src.slice(0,a)+next+src.slice(b);
    }
    return src;
  }

  const pinPawn=transplant(packedPawnCache(newEval,['Key','Mg','Eg','WFiles','BFiles','WPass','BPass']),pinEval,'evaluatePins');
  const foldedSearch=reuseFoldedIndex(rootRepetitionFast(combinedEndSearch));
  return {search:foldedSearch,movegen:quietKing,evaluation:pinPawn};
}
module.exports={releasedFoundation};
