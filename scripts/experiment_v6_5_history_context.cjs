'use strict';
// Experimental near-draw TT context, not a general proof of TT soundness.
// Exact board key still supplies moves and raw evaluation; only score bounds
// in a narrow draw band receive an additional reversible-history signature.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
function edit(file,fn){let s=fs.readFileSync(file,'utf8');function once(a,b,n=1){assert.equal(s.split(a).length,n+1,'anchor '+a);s=s.replaceAll(a,b);}fn(once);fs.writeFileSync(file,s);}
if(process.argv[2]==='wrapper'){
 edit(process.argv[3],once=>{
  once('      let rhLen = 0;',`      const recentHistory=new Map();
      if(!skipHistory&&game.positionCounts&&game.halfmove>0&&game.historyStack){
        const hist=game.historyStack,L=hist.length;
        for(let i=Math.max(-1,L-game.halfmove-1);i<L-1;i++){
          const key=i<0?game.positionCounts.keys().next().value:hist[i].repKey;
          if(key)recentHistory.set(key,(recentHistory.get(key)||0)+1);
        }
      }
      let historyContext=0;
      let rhLen = 0;`);
  once('          const dst = rootHistBase + (rhLen << 1);',`          const recent=recentHistory.get(key)||0;
          if(recent){
            let v=hashWords[0]^hashWords[1];
            v=Math.imul(v^(v>>>16),0x85ebca6b);
            v^=v>>>13;
            historyContext=(historyContext+Math.imul(recent,v))|0;
          }
          const dst = rootHistBase + (rhLen << 1);`);
  once('      return W.preparePosition(rhLen, forceEvalCache ? 1 : 0);','      memI32[paramsBase+15]=historyContext;\n      return W.preparePosition(rhLen, forceEvalCache ? 1 : 0);');
 });process.exit(0);
}
edit(path.join(__dirname,'wasm_v64_layout.cjs'),once=>{
 once('const MEM_PAGES=BASE_MEM_PAGES+(neuralEnabled?2:0);','const TT_CONTEXT_BASE=(BASE_MEM_PAGES+(neuralEnabled?2:0))*65536;\nconst MEM_PAGES=BASE_MEM_PAGES+(neuralEnabled?2:0)+Math.ceil((ttBytes/16*4)/65536);');
 once('  checkStack: 0x63300,','  undoHistoryContext: 0x63410, // i32[64], after check stack and before king exposure\n  ttContext: TT_CONTEXT_BASE, // i32 per TT slot\n  checkStack: 0x63300,');
 once("['exactRepetition', 0], ['nullPly', -1],","['exactRepetition', 0], ['nullPly', -1], ['historyContext',0],");
});
edit(path.join(__dirname,'wasm_v64_movegen.cjs'),once=>{
 const save="    h.st64A(M.undoHash, d.get('ply'), d.gget('hash')),";
 once(save,save+"\n    h.st32A(M.undoHistoryContext,d.get('ply'),d.gget('historyContext')),",2);
 const restore="    d.gset('halfmove', h.ld32A(M.undoHalf, d.get('ply'))),";
 once(restore,restore+"\n    d.gset('historyContext',h.ld32A(M.undoHistoryContext,d.get('ply'))),",2);
 const half="    d.gset('halfmove', d.ifVal(d.or(d.eq(d.get('piece'), d.i32(1)), d.ne(d.get('capPiece'), d.i32(0))), T_I32, d.i32(0), d.add(d.gget('halfmove'), d.i32(1)))),";
 once(half,half+"\n    d.gset('historyContext',d.ifVal(d.eqz(d.gget('halfmove')),T_I32,d.i32(0),d.add(d.gget('historyContext'),d.call('historyHashMix',h.ld64A(M.undoHash,d.get('ply')))))),",2);
 const nullHalf="    d.gset('halfmove', d.add(d.gget('halfmove'), d.i32(1))),";
 once(nullHalf,nullHalf+"\n    d.gset('historyContext',d.add(d.gget('historyContext'),d.call('historyHashMix',h.ld64A(M.undoHash,d.get('ply'))))),");
});
edit(path.join(__dirname,'wasm_v64_search.cjs'),once=>{
 const anchor='function ttBoundGuard(cond) {';
 once(anchor,`function contextSlot(ptr){return h.addr4(M.ttContext,d.shru(d.sub(ptr,d.i32(M.ttTable)),d.i32(4)));}
function contextOK(ptr,score){return d.ifVal(d.gt(d.abs32(score),d.i32(64)),T_I32,d.i32(1),d.eq(d.ld32(contextSlot(ptr),0),d.call('historyContextTag')));}
function ttBoundGuard(cond) {`);
 once("  if(process.env.STONEFISH_V65_TT_DRAW_GUARD!=='1')return cond;","  if(process.env.STONEFISH_V65_TT_DRAW_GUARD!=='1')return andThen(cond,contextOK(d.get('ttPtr'),d.get('ttVal')));");
 once("  // 0. isExactDraw(ply) -> i32",`  b.addFunc('historyHashMix',[['k',T_I64]],T_I32,[['v',T_I32]],()=>d.seq(
    d.set('v',d.xor(d.wrap(d.get('k')),d.wrap(d.i64_shru(d.get('k'),d.i64(32n))))),
    d.set('v',d.mul(d.xor(d.get('v'),d.shru(d.get('v'),d.i32(16))),d.i32(0x85ebca6b|0))),
    d.xor(d.get('v'),d.shru(d.get('v'),d.i32(13)))
  ),false,{inline:true});
  b.addFunc('historyContextTag',[],T_I32,[],()=>d.add(d.gget('historyContext'),d.add(
    d.mul(d.gget('halfmove'),d.i32(0x9e3779b9|0)),
    d.add(d.mul(d.mul(d.gget('rootSide'),d.gget('armx11Contempt')),d.i32(0xc2b2ae35|0)),
      d.ifVal(d.ge(d.gget('nullPly'),d.i32(0)),T_I32,d.i32(0x27d4eb2d),d.i32(0))))),true);
  b.addFunc('debugHistoryContext',[],T_I32,[],()=>d.gget('historyContext'),true);
  b.addFunc('debugHistoryStore',[],T_VOID,[],()=>d.call('storeTT',h.ttBucketIdx(),d.i32(10),d.i32(12),d.i32(0),d.i32(0),d.i32(1),d.i32(32767)),true);
  b.addFunc('debugHistoryProbe',[],T_I32,[
    ['ttBucket',T_I32],['ttPtr',T_I32],['ttPtr2',T_I32],['ttTag',T_I32],['ttHit',T_I32],['w2',T_I32],['fl2',T_I32],['ttWord2',T_I32],['flag',T_I32]
  ],()=>d.seq(emitTTProbe(),d.ifVal(d.get('ttHit'),T_I32,contextOK(d.get('ttPtr'),d.ld16s(d.get('ttPtr'),8)),d.i32(-1))),true);
  b.addFunc('debugHistoryNullRoundTrip',[],T_I32,[['old',T_I32]],()=>d.seq(
    d.set('old',d.gget('historyContext')),d.call('makeNullMove',d.i32(0)),d.call('unmakeNullMove',d.i32(0)),d.eq(d.get('old'),d.gget('historyContext'))
  ),true);
  // 0. isExactDraw(ply) -> i32`);
 once("    d.gset('nullPly', d.i32(-1)),\n    d.gset('rootHistLen'","    d.gset('nullPly', d.i32(-1)),\n    d.gset('historyContext',h.ld32A(M.params,d.i32(15))),\n    d.gset('rootHistLen'");
 once("        d.if_(andThen(d.and(d.eq(d.get('ttFlag'), d.i32(3)),",`        d.if_(d.eqz(contextOK(d.get('ttPtr'),d.get('ttVal'))),[
          d.set('ttFlag',d.i32(0)),d.set('ttDepth',d.i32(-128)),d.set('ttVal',d.i32(0))
        ]),
        d.if_(andThen(d.and(d.eq(d.get('ttFlag'), d.i32(3)),`);
 // If an exact near-draw bound belongs to a different history, allow
 // replacement while retaining its board-based move and raw evaluation.
 once("    d.if_(d.ne(d.get('flag'),d.i32(1)),[d.ret(d.i32(0))]),","    d.if_(d.ne(d.get('flag'),d.i32(1)),[d.ret(d.i32(0))]),\n    d.if_(d.eqz(contextOK(d.get('ttPtr'),d.ld16s(d.get('ttPtr'),8))),[d.ret(d.i32(0))]),");
 once("      d.if_(d.and(d.eq(d.get('oldAge'), d.gget('searchAge')),","      d.if_(d.and(d.and(d.eq(d.get('oldAge'), d.gget('searchAge')),contextOK(d.get('ptr'),d.ld16s(d.get('ptr'),8))),");
 once("    d.st32(d.get('ptr'), d.get('tag'), 0),",`    d.if_(d.le(d.abs32(d.get('storeVal')),d.i32(64)),[
      d.st32(contextSlot(d.get('ptr')),d.call('historyContextTag'),0)
    ]),
    d.st32(d.get('ptr'), d.get('tag'), 0),`);
});
console.log('Near-draw TT bounds now require a matching reversible history signature.');
