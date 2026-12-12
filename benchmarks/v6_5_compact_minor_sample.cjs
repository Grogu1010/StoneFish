'use strict';
// Offline finite-reference calibration only. No teacher moves/positions
// are embedded in a runtime engine. Hold out a distinct seeded corpus.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{createInterface}=require('node:readline');
const [model,split]=process.argv.slice(2);
assert.equal(split,'compact');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
 'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
vm.runInContext([...common,model].map(p=>fs.readFileSync(p,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);
const child=spawn(process.env.STONEFISH_REFERENCE_ENGINE||'/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
const rl=createInterface({input:child.stdout});let pending;
rl.on('line',line=>{if(!pending)return;pending.lines.push(line);if(pending.done(line)){const p=pending;pending=null;clearTimeout(p.timer);p.resolve(p.lines)}});
child.on('exit',()=>{if(pending){clearTimeout(pending.timer);pending.reject(Error('Reference exited'));pending=null}});
const send=s=>child.stdin.write(s+'\n');
function request(s,done){assert.ok(!pending);return new Promise((resolve,reject)=>{pending={lines:[],done,resolve,reject,timer:setTimeout(()=>{pending=null;reject(Error('Reference timeout'))},120000)};send(s)})}
let seed=0xe81c4b93;
function rand(n){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n}
const dist=(a,b)=>Math.max(Math.abs((a&7)-(b&7)),Math.abs((a>>3)-(b>>3)));
const edge=s=>Math.min(s&7,7-(s&7),s>>3,7-(s>>3));
function fen(board,side){let ranks=[];for(let r=7;r>=0;r--){let row='',empty=0;for(let f=0;f<8;f++){const p=board[r*8+f];if(!p){empty++;continue}if(empty){row+=empty;empty=0}row+=p}if(empty)row+=empty;ranks.push(row)}return ranks.join('/')+' '+side+' - - 0 1'}
async function main(){
 await request('uci',l=>l==='uciok');send('setoption name Threads value 1');send('setoption name Hash value 64');
 const seen=new Set();let n=0;
 for(const minor of ['n','b'])for(const band of [1,2,3])for(const turn of ['w','b']){
  let count=0,tries=0;
  while(count<24){
   assert.ok(++tries<100000,'sampling failed');const [wk,bk,r,m]=Array.from({length:4},()=>rand(64));
   if(new Set([wk,bk,r,m]).size!==4||dist(wk,bk)<=1||edge(bk)!==band||dist(wk,bk)<3||dist(bk,m)>2)continue;
   const board=Array(64).fill('');board[wk]='K';board[bk]='k';board[r]='R';board[m]=minor;
   const f=fen(board,turn),g=new c.Chess(f);
   if(seen.has(f)||g.game_over()||g.in_check()||g._isAttacked(g.kingSq[-g.side],g.side)||g._isAttacked(m,1)||g._isAttacked(r,-1))continue;
   // Canonical board shape (including all eight board symmetries).
   const shapes=[];for(let flip=0;flip<8;flip++){const map=s=>{let x=s&7,y=s>>3;if(flip&1)x=7-x;if(flip&2)y=7-y;if(flip&4)[x,y]=[y,x];return y*8+x};shapes.push([wk,bk,r,m].map(map).join(','))}
   const group=minor+':'+shapes.sort()[0];
   if(seen.has(group))continue;seen.add(group);seen.add(f);
   send('ucinewgame');send('setoption name Clear Hash');await request('isready',l=>l==='readyok');send('position fen '+f);
   const lines=await request('go nodes 300000',l=>l.startsWith('bestmove '));
   const scores=lines.flatMap(l=>{const m=l.match(/\bscore (cp|mate) (-?\d+)(?: (lowerbound|upperbound))?/);return m&&!m[3]?[{kind:m[1],score:+m[2]}]:[]});
   const ref=scores.at(-1);if(!ref)continue;
   const sign=turn==='w'?1:-1,raw=c.stonefishV65EvaluateRaw(g)*sign;
   const before=g.fen();const move=c.getStonefishV65Move(g,{nodes:262144,depth:20});const search=c.SF65_LAST_SEARCH;
   assert.equal(g.fen(),before);assert.ok(move&&g.move(move));
   console.log(JSON.stringify({type:'row',split,group,fen:f,minor,edge:edge(bk),kingDistance:dist(wk,bk),
    minorDistance:dist(bk,m),minorAttacked:!!new c.Chess(f)._isAttacked(m,1),rookAttacked:!!new c.Chess(f)._isAttacked(r,-1),
    rookToMove:turn==='w',raw,search:search.score*sign,referenceKind:ref.kind,reference:ref.score*sign}));count++;n++;
  }
 }
 assert.equal(n,288);console.log(JSON.stringify({type:'summary',split,n}));
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{send('quit');child.stdin.end();rl.close()});
