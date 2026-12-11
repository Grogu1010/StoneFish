'use strict';
// Root-only repetition pressure; no added search depth, no descendant TT
// contamination, and no change to the utility of losing/drawing moves.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const LIM=28999;
function utility(s,p){return s-Math.min(p,Math.max(0,s-80),Math.max(0,LIM-s));}
function inverse(a,p){return a<80||a>=LIM?a:a<LIM-2*p?a+p:Math.floor((a+LIM)/2);}
for(let p=0;p<=48;p++)for(let a=-32000;a<32000;a++){
 const x=inverse(a,p);assert.ok(utility(x,p)<=a&&utility(x+1,p)>a);
 assert.ok(utility(a,p)<=utility(a+1,p));
 if(a<=80||a>=LIM)assert.equal(utility(a,p),a);
}
console.log(JSON.stringify({type:'cycle-window-math',checks:49*64000}));
function repetitionPressure(game,moves,table){
 const counts=game.positionCounts,side=game.side,board=game.boardState,castle=game.castling;
 const targets=[];
 for(const [key,n] of counts){
  if(n>0&&key[0]===(side===1?'w':'b')&&key.slice(66)==='|'+castle+'|-1')targets.push([key,n]);
 }
 let count=0,max=0,replyThreats=0;
 const legal=game.fastMoves(),byMove=new Map(legal.filter(m=>m.piece!==1&&!m.promotion&&!board[m.to]&&!(m.flags&14)).map(m=>[m.from|(m.to<<6),m]));
 for(const packed of moves){
  const code=packed&4095,raw=byMove.get(code);if(!raw)continue;
  game._applyRaw(raw,false);
  try{
   if(game.castling!==castle||game.ep!==-1)continue;
   const own=counts.get(game.fastPositionKey())||0;
   let reply=0,possible=[];
   // Match exact historical boards differing by one reversible opponent move.
   // This is a position-identity feature, not a deeper evaluation search.
   for(const [key,n] of targets){
    let from=-1,to=-1,pc=0,valid=true;
    for(let sq=0;sq<64;sq++){
     const old=key.charCodeAt(sq+2)-70,now=board[sq];if(old===now)continue;
     if(now&&Math.sign(now)===-side&&old===0&&from<0&&Math.abs(now)!==1){from=sq;pc=now;}
     else if(now===0&&old&&Math.sign(old)===-side&&to<0&&Math.abs(old)!==1){to=sq;}
     else{valid=false;break;}
    }
    if(valid&&from>=0&&to>=0&&key.charCodeAt(to+2)-70===pc)possible.push({from,to,key,n});
   }
   if(possible.length){
    const replies=game.fastMoves();
    for(const t of possible){
     const r=replies.find(x=>x.from===t.from&&x.to===t.to&&!x.promotion&&!(x.flags&14));if(!r)continue;
     game._applyRaw(r,false);try{if(game.fastPositionKey()===t.key)reply=Math.max(reply,t.n);}finally{game._undoRaw();}
    }
   }
   const p=Math.max(own>=2?48:own===1?12:0,reply>=2?48:reply===1?16:0);
   table[code]=p;if(p){count++;max=Math.max(max,p);}if(reply)replyThreats++;
  }finally{game._undoRaw();}
 }
 return {count,max,replyThreats};
}
function once(s,a,b){assert.equal(s.split(a).length,2,'anchor '+a);return s.replace(a,b);}
if(process.argv[2]==='wrapper'){
 const file=process.argv[3];let s=fs.readFileSync(file,'utf8');
 s=once(s,'  const M_BOARD = 0x0000;','  '+repetitionPressure.toString()+'\n  const M_BOARD = 0x0000;');
 s=once(s,'      W.orderRootMoves(phase);',`      W.orderRootMoves(phase);
      const cycleTable=memU8.subarray(0x7e400,0x7f400);
      cycleTable.fill(0);
      let cycleRiskCount=0,cycleReplyThreats=0,cycleRiskMax=0,cycleRiskMs=0;
      if(adaptive&&options.depth===undefined&&staticScore>=80&&Math.abs(staticScore)<MATE_BOUND&&game.halfmove>=4){
        const t=performance.now(),risk=repetitionPressure(game,memI32.subarray(rootMoveBase,rootMoveBase+rootLen),cycleTable);
        cycleRiskCount=risk.count;cycleReplyThreats=risk.replyThreats;cycleRiskMax=risk.max;cycleRiskMs=performance.now()-t;
      }`);
 s=once(s,'      const startTime = performance.now();','      const startTime = performance.now() - cycleRiskMs;');
 s=once(s,'        sharpContext: sharp,','        sharpContext: sharp, cycleRiskCount, cycleReplyThreats, cycleRiskMax, cycleRiskMs,');
 fs.writeFileSync(file,s);process.exit(0);
}
if(process.argv[2]==='test'){
 const vm=require('node:vm');const c=vm.createContext({});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../StonefishChess.js'),'utf8')+'\n;globalThis.Chess=Chess;',c);
 const g=new c.Chess();const run=m=>assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4)}));
 for(const m of ['g1f3','g8f6','f3g1','f6g8'])run(m);
 function test(){const before=g.fen(),history=JSON.stringify([...g.positionCounts]),h=g.historyStack.length,t=new Uint8Array(4096);repetitionPressure(g,g.fastMoves().map(m=>m.from|(m.to<<6)),t);assert.equal(g.fen(),before);assert.equal(JSON.stringify([...g.positionCounts]),history);assert.equal(g.historyStack.length,h);return t;}
 let t=test();assert.equal(t[6|(21<<6)],16);assert.equal(t[12|(28<<6)],0);
 for(const m of ['g1f3','g8f6','f3g1'])run(m);
 t=test();assert.equal(t[45|(62<<6)],48);
 console.log(JSON.stringify({type:'cycle-classifier',verified:true}));process.exit(0);
}
const file=path.join(__dirname,'wasm_v64_search.cjs');let s=fs.readFileSync(file,'utf8');
const a=s.indexOf("  b.addFunc('searchDepth',"),z=s.indexOf("  // 21. Utility",a);assert.ok(a>=0&&z>a);
let q=s.slice(a,z);
const helpers=`  // Root utility and greatest raw score whose utility is <= a.
  b.addFunc('cycleUtility',[['s',T_I32],['p',T_I32]],T_I32,[],()=>d.sub(d.get('s'),d.min32(d.get('p'),d.min32(d.max32(d.i32(0),d.sub(d.get('s'),d.i32(80))),d.max32(d.i32(0),d.sub(d.i32(28999),d.get('s')))))),true);
  b.addFunc('cycleInverse',[['a',T_I32],['p',T_I32]],T_I32,[],()=>d.ifVal(d.or(d.lt(d.get('a'),d.i32(80)),d.ge(d.get('a'),d.i32(28999))),T_I32,d.get('a'),d.ifVal(d.lt(d.get('a'),d.sub(d.i32(28999),d.shl(d.get('p'),d.i32(1)))),T_I32,d.add(d.get('a'),d.get('p')),d.shr(d.add(d.get('a'),d.i32(28999)),d.i32(1)))),true);
`;
let [root,review]=q.split("  // 20. evalCandidate");assert.ok(root&&review);
root=once(root,"['effortRank', T_I32]","['effortRank', T_I32], ['risk',T_I32], ['rawAlpha',T_I32], ['rawBeta',T_I32]");
root=once(root,"        d.set('nodesBeforeRoot', d.gget('nodeCount')),",`        d.set('risk',h.ld8uA(0x7e400,d.and(d.get('m'),d.i32(4095)))),
        d.set('rawAlpha',d.call('cycleInverse',d.get('curAlpha'),d.get('risk'))),
        d.set('rawBeta',d.add(d.call('cycleInverse',d.sub(d.get('beta'),d.i32(1)),d.get('risk')),d.i32(1))),
        d.set('nodesBeforeRoot', d.gget('nodeCount')),`);
let n=0;
function wrap(line){
 const comma=line.endsWith(',')?',':'';let x=comma?line.slice(0,-1):line;
 assert.ok(x.endsWith(')'));n++;
 return x.replace("d.set('sc', d.neg(d.call('alphaBeta'","d.set('sc', d.call('cycleUtility',d.neg(d.call('alphaBeta'").slice(0,-1)+",d.get('risk')))"+comma;
}
root=root.split('\n').map(l=>l.includes("d.set('sc', d.neg(d.call('alphaBeta'")?wrap(l.replaceAll("d.neg(d.get('curAlpha'))","d.neg(d.get('rawAlpha'))").replaceAll("d.neg(d.get('beta'))","d.neg(d.get('rawBeta'))")):l).join('\n');assert.equal(n,5);
review=once(review,"[['m', T_I32], ['sc', T_I32]]","[['m', T_I32], ['sc', T_I32], ['risk',T_I32], ['rawAlpha',T_I32], ['rawBeta',T_I32]]");
review=once(review,"    d.drop(d.call('makeMove', d.get('m'), d.i32(0), d.i32(1))),",`    d.set('risk',h.ld8uA(0x7e400,d.and(d.get('m'),d.i32(4095)))),
    d.set('rawAlpha',d.sub(d.neg(d.call('cycleInverse',d.sub(d.neg(d.get('alpha')),d.i32(1)),d.get('risk'))),d.i32(1))),
    d.set('rawBeta',d.neg(d.call('cycleInverse',d.neg(d.get('beta')),d.get('risk')))),
    d.drop(d.call('makeMove', d.get('m'), d.i32(0), d.i32(1))),`);
review=review.split('\n').map(l=>l.includes("d.set('sc', d.neg(d.call('alphaBeta'")?wrap(l.replace("d.get('alpha'), d.get('beta')","d.get('rawAlpha'), d.get('rawBeta')")):l).join('\n');assert.equal(n,6);
fs.writeFileSync(file,s.slice(0,a)+helpers+root+"  // 20. evalCandidate"+review+s.slice(z));
console.log('Repetition foresight: consistent root and review windows; raw descendant scores unchanged.');
