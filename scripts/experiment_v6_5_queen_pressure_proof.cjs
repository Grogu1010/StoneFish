'use strict';
// A targeted veto, not a new time limit: a favorable shallow leader
// still needs normal search if its own king has a thin pawn shelter
// and the nearby opposing queen retains a legal checking reply.
const fs=require('node:fs'),assert=require('node:assert/strict');
function queenPressure(game,move){
 const side=game.side,king=game.kingSq[side],rank=king>>>3,file=king&7;
 const board=game.boardState;let nearby=false,shield=0;
 for(let i=0;i<64;i++)if(board[i]===-side*5&&Math.max(Math.abs((i&7)-file),Math.abs((i>>>3)-rank))<=3){nearby=true;break;}
 if(!nearby)return false;
 for(let f=Math.max(0,file-1);f<=Math.min(7,file+1);f++){
  const sq=8*(rank+side)+f;if(sq>=0&&sq<64&&board[sq]===side)shield++;
 }
 if(shield>1)return false;
 const from=move&63,to=(move>>>6)&63,promo=(move>>>18)&7;
 const raw=game.fastMoves().find(m=>m.from===from&&m.to===to&&(m.promotion||0)===promo);
 if(!raw)return false;
 // Apply to an independent board, so the actual caller's full history
 // and native root position cannot be affected by diagnostic move tests.
 const copy=new game.constructor(game.fen());
 const legal=copy.fastMoves().find(m=>m.from===from&&m.to===to&&(m.promotion||0)===promo);
 if(!legal)return false;
 const publicMove=copy._publicMove(legal,false);
 if(!copy.move(publicMove))return false;
 if(copy.game_over())return false;
 return copy.fastMoves().some(reply=>reply.piece===5&&copy.fastGivesCheck(reply));
}
function build(input,output){
 let s=fs.readFileSync(input,'utf8');
 function once(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
 once('  const M_BOARD = 0x0000;',queenPressure.toString()+'\n  const M_BOARD = 0x0000;');
 once('      let defensiveProofAttempts = 0, defensiveProofConfirmed = 0;',
 '      let defensiveProofAttempts = 0, defensiveProofConfirmed = 0;\n      const pressureMemo=new Map();let queenPressureVetoes=0;');
 once('        const verifyLead = exposed && prevScore >= 150;',`        let pressureVeto=false;
        if(adaptive && options.depth===undefined && lastFullDepth>=10 && lastFullDepth<18 && prevScore>=100
          && prevScore<MATE_BOUND && bestMove===prevBestMove && completedRootRun>=3){
          if(!pressureMemo.has(bestMove))pressureMemo.set(bestMove,queenPressure(game,bestMove));
          pressureVeto=pressureMemo.get(bestMove);
          if(pressureVeto)queenPressureVetoes++;
        }
        const verifyLead=(exposed&&prevScore>=150)||pressureVeto;`);
 once('        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed,',
 '        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed, queenPressureVetoes,');
 fs.writeFileSync(output,s);
}
function check(){
 const vm=require('node:vm');
 const Chess=vm.runInNewContext(fs.readFileSync('StonefishChess.js','utf8')+'\nChess');
 const g=new Chess('6k1/p3rn1p/3p4/2pP4/2P4q/P1N2Q2/5P1P/4R2K w - - 0 1');
 const sq=x=>'abcdefgh'.indexOf(x[0])+8*(+x[1]-1);
 const m=(a,b)=>sq(a)|(sq(b)<<6);
 const before=JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
 const risky=queenPressure(g,m('f3','g2'));
 assert.equal(JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]),before);
 const neutral=new Chess('6k1/p3rn1p/3p4/2pP4/2P5/P1N2Q2/5P1P/4R2K w - - 0 1');
 assert.equal(queenPressure(neutral,m('f3','g2')),false);
 // The historical candidate is tested directly; if its queen has no
 // legal check after that move the hypothesis is not applicable.
 console.log(JSON.stringify({type:'pressure-contract',historicalRisk:risky,stateRestored:true,noQueen:false}));
}
if(process.argv[2]==='--check')check();else build(...process.argv.slice(2));
