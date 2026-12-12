'use strict';
// Do not let a shallow adaptive confidence exit trust a king-shield pawn
// move when the enemy has a nearby advanced pawn and a queen. This is a
// tactical risk heuristic, not a mate or loss certificate.
const fs=require('node:fs'),assert=require('node:assert/strict');
function shieldRisk(board,side,king,move){
 const from=move&63,to=(move>>>6)&63;
 if(board[from]!==side||!board.includes(-5*side))return false;
 const kf=king&7,kr=king>>>3,ff=from&7,fr=from>>>3,tf=to&7,tr=to>>>3;
 const ahead=(fr-kr)*side;
 if(Math.abs(ff-kf)>1||ahead<1||ahead>2)return false;
 // Restrict to moves leaving a shield file or moving beyond its two-rank
 // shelter. Retain normal handling for moves that keep the shield.
 if(ff===tf&&(tr-kr)*side<=2)return false;
 for(let file=Math.max(0,kf-1);file<=Math.min(7,kf+1);file++){
  for(let rank=Math.max(0,kr-2);rank<=Math.min(7,kr+2);rank++){
   const sq=rank*8+file;
   if(board[sq]===-side&&(rank-kr)*side>=1&&(rank-kr)*side<=2)return true;
  }
 }
 return false;
}
function build(input,output){
 let s=fs.readFileSync(input,'utf8');
 function once(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
 once('  const M_BOARD = 0x0000;',shieldRisk.toString()+'\n  const M_BOARD = 0x0000;');
 once('      let defensiveProofAttempts = 0, defensiveProofConfirmed = 0;',
 '      let defensiveProofAttempts = 0, defensiveProofConfirmed = 0;\n      let shieldGuardIterations=0;');
 once('        const verifyLead = exposed && prevScore >= 150;',`        const shieldVeto=adaptive && options.depth===undefined && lastFullDepth>=10 && lastFullDepth<20
          && prevScore<0 && prevScore>-MATE_BOUND
          && shieldRisk(game.boardState,game.side,game.kingSq[game.side],bestMove);
        if(shieldVeto)shieldGuardIterations++;
        const verifyLead = (exposed && prevScore >= 150) || shieldVeto;`);
 once('        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed,',
 '        allRivalAttempts, defensiveProofAttempts, defensiveProofConfirmed, shieldGuardIterations,');
 fs.writeFileSync(output,s);
}
function check(){
 const b=Array(64).fill(0);const sq=x=>'abcdefgh'.indexOf(x[0])+8*(+x[1]-1);
 for(const [p,x] of [[-6,'h8'],[-1,'g6'],[1,'h6'],[1,'h5'],[5,'f3'],[6,'g1']])b[sq(x)]=p;
 const m=(a,z)=>sq(a)|(sq(z)<<6);
 assert.ok(shieldRisk(b,-1,sq('h8'),m('g6','h5')));
 assert.ok(shieldRisk(b,-1,sq('h8'),m('g6','g5')));
 const retained=b.slice();retained[sq('g6')]=0;retained[sq('g7')]=-1;
 assert.ok(!shieldRisk(retained,-1,sq('h8'),m('g7','g6')));
 assert.ok(!shieldRisk(b.map((p,i)=>i===sq('f3')?0:p),-1,sq('h8'),m('g6','h5')));
 const mirrored=Array.from({length:64},(_,i)=>-b[i^56]);
 assert.ok(shieldRisk(mirrored,1,sq('h1'),m('g3','h4')));
 console.log('ShieldProof mirrored risk contract passed.');
}
if(process.argv[2]==='--check')check();else build(...process.argv.slice(2));
