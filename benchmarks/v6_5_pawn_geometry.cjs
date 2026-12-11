'use strict';
// Diagnostic only. Independent finite Stockfish searches; neither reference
// moves nor outcome labels are used by the runtime evaluator.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),{createInterface}=require('node:readline');
const [control,candidate]=process.argv.slice(2);
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function instance(file){const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);return c;}
const cs=[instance(control),instance(candidate)];
const fen=(p,a,d,turn,mirror=false)=>{
 const b=Array(64).fill('.');b[p]='P';b[a]='K';b[d]='k';
 const rows=[];for(let r=7;r>=0;r--){let x='';for(let f=0;f<8;f++){const s=b[(mirror?7-r:r)*8+f];x+=mirror?(s===s.toUpperCase()?s.toLowerCase():s.toUpperCase()):s;}rows.push(x.replace(/\.+/g,m=>String(m.length)));}
 return rows.join('/')+' '+((turn!==mirror)?'w':'b')+' - - 0 1';
};
let state=0x8b33aa9d;function rng(n){state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)%n;}
const fixtures=[],seen=new Set();
for(let r=1;r<=6;r++)for(const turn of [true,false])for(let count=0;count<5;){
 const p=8*r+rng(8),a=rng(64),d=rng(64);if(new Set([p,a,d]).size!==3)continue;
 const f=fen(p,a,d,turn),g=new cs[0].Chess(f);
 if(seen.has(f)||g._isAttacked(g.kingSq[-g.side],g.side)||g.game_over())continue;
 seen.add(f);count++;fixtures.push({fen:f,pawnSide:1,kind:'random'});fixtures.push({fen:fen(p,a,d,turn,true),pawnSide:-1,kind:'mirrored'});
}
fixtures.push({fen:'8/8/7k/5P2/8/5K2/8/8 w - - 0 69',pawnSide:1,kind:'historical-pawn-ending'},{fen:'8/6k1/7r/5P2/8/4BK2/8/8 w - - 0 68',pawnSide:1,kind:'historical-conversion-root'});
const sf=spawn(process.env.STONEFISH_REFERENCE_ENGINE||'/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});const rl=createInterface({input:sf.stdout});let pending=null;
rl.on('line',l=>{if(!pending)return;pending.lines.push(l);if(pending.done(l)){const p=pending;pending=null;clearTimeout(p.timer);p.resolve(p.lines);}});
function send(s){sf.stdin.write(s+'\n');}
function request(s,done){assert.equal(pending,null);return new Promise((resolve,reject)=>{const p={lines:[],done,resolve,reject,timer:null};p.timer=setTimeout(()=>{pending=null;reject(Error('reference timeout '+s));},120000);pending=p;send(s);});}
sf.on('error',e=>{if(pending){clearTimeout(pending.timer);pending.reject(e);pending=null;}});
async function search(f,move){send('ucinewgame');send('setoption name Clear Hash');await request('isready',l=>l==='readyok');send('position fen '+f);
 const a=await request('go nodes 100000'+(move?' searchmoves '+move:''),l=>l.startsWith('bestmove '));
 const m=a.find(l=>l.startsWith('bestmove ')).split(' ')[1],scores=a.flatMap(l=>{const s=l.match(/\bscore (cp|mate) (-?\d+)(?: (lowerbound|upperbound))?/);return s?[{kind:s[1],value:Number(s[2]),bound:s[3]||null}]:[];});const v=[...scores].reverse().find(s=>!s.bound)||scores.at(-1);assert.ok(v&&m);if(move)assert.equal(m,move);
 return {move:m,...v,cp:v.kind==='mate'?Math.sign(v.value)*30000:v.value};
}
function probe(c,f){c.stonefishV65ResetSearch();const g=new c.Chess(f),before=g.fen(),history=JSON.stringify([...g.positionCounts]);const raw=c.stonefishV65EvaluateRaw(g);const m=c.getStonefishV65Move(g,{nodes:65536,depth:12,requireFullDepth:true}),s=c.SF65_LAST_SEARCH;assert.ok(m&&s);assert.equal(g.fen(),before);assert.equal(JSON.stringify([...g.positionCounts]),history);assert.ok(g.move(m));return {raw,move:m.from+m.to+(m.promotion||''),score:s.score,nodes:s.nodes,depth:s.fullRootDepth};}
async function main(){await request('uci',l=>l==='uciok');send('setoption name Threads value 1');send('setoption name Hash value 32');await request('isready',l=>l==='readyok');const rows=[];
 for(const f of fixtures){
  const best=await search(f.fen),a=probe(cs[0],f.fen),b=probe(cs[1],f.fen);
  const ar=a.move===best.move?best:await search(f.fen,a.move),br=b.move===best.move?best:a.move===b.move?ar:await search(f.fen,b.move);
  const draw=!best.bound&&best.kind==='cp'&&Math.abs(best.value)<=25,orient=(f.fen.split(' ')[1]==='w'?1:-1)*f.pawnSide;
  const winning=!best.bound&&best.cp*orient>=200;
  const row={type:'pawn-geometry',...f,best,draw,winning,control:{...a,reference:ar},candidate:{...b,reference:br}};
  rows.push(row);console.log(JSON.stringify(row));
 }
 const draws=rows.filter(r=>r.draw),wins=rows.filter(r=>r.winning);
 const metric=k=>({drawRawOver300:draws.filter(r=>Math.abs(r[k].raw)>300).length,drawSearchOver150:draws.filter(r=>Math.abs(r[k].score)>150).length,referenceWinPreserved:wins.filter(r=>r[k].reference.cp*(r.fen.split(' ')[1]==='w'?1:-1)*r.pawnSide>=150).length,drawMovePreserved:draws.filter(r=>Math.abs(r[k].reference.cp)<=25).length,agreements:rows.filter(r=>r[k].move===r.best.move).length});
 console.log(JSON.stringify({type:'summary',positions:rows.length,referenceDraws:draws.length,referenceWins:wins.length,control:metric('control'),candidate:metric('candidate'),note:'Finite diagnostic reference scores, mirrored positions are paired not independent, not full games.'}));
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{send('quit');sf.stdin.end();rl.close();});
