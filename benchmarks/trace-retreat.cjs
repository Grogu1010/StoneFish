const fs=require('fs'),vm=require('vm');
const moves=fs.readFileSync('tests/v6_6.test.cjs','utf8').match(/const moves = '([^']+)'/)[1];
for(const file of ['models/v6_6.js','trained.js']){
 const c=vm.createContext({atob,Buffer,console,performance:{now:()=>0}});
 for(const p of ['StonefishChess.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js'])vm.runInContext(fs.readFileSync(p,'utf8'),c);
 const code=fs.readFileSync(file,'utf8').replace('const retreat =','if(natural && completedDepth===14)console.log("Probe",completedRootRun,prevScore,lastFullDepth,decodeMoveToPublic(game,bestMove).from,decodeMoveToPublic(game,bestMove).to); const retreat =').replace('if (alt && value','if(alt) console.log("Probe alt",decodeMoveToPublic(game,alt).from,decodeMoveToPublic(game,alt).to,value); if (alt && value').replace('const original = challenge(bestMove);','const original = challenge(bestMove);console.log("Probe reply",original,challenge(alt));');
 vm.runInContext(code,c);
 const g=vm.runInContext('new Chess()',c);
 for(const m of moves.split(' '))g.move({from:m.slice(0,2),to:m.slice(2)});
 g.armxObservationStartPly=10;
 const choice=c.getStonefishV66Move(g);
 console.log('Choice',file,choice.from,choice.to,c.SF66_LAST_SEARCH.depth,c.SF66_LAST_SEARCH.reversal);
}
const sf=require('child_process').spawn('/usr/games/stockfish');
const lines=require('readline').createInterface({input:sf.stdout})[Symbol.asyncIterator]();
(async()=>{
 sf.stdin.write('uci\n');
 for(const m of ['b5c3','e2d2','d3d4']){
  sf.stdin.write('ucinewgame\nisready\nposition startpos moves '+moves+' '+m+'\ngo nodes 5000000\n');
  let last;
  for(;;){let {value,done}=await lines.next();if(done)throw Error('No reply');if(value.includes(' score '))last=value;if(value.startsWith('bestmove'))break}
  console.log('Eval',m,last);
 }
})().finally(()=>sf.kill());
