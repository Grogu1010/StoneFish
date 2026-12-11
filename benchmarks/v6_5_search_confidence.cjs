'use strict';
// Offline search-confidence learning on natural development roots.
// Labels are finite independent restricted-search comparisons, never
// embedded moves. A learned trigger can only request a fresh all-rival
// proof; it cannot itself terminate a search.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{createInterface}=require('node:readline');
const {fixtures}=require('./v6_5_positional_calibration_fixtures.json');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
const original=fs.readFileSync(process.argv[2],'utf8'),out=process.argv[3];
assert.ok(out);fs.mkdirSync(out,{recursive:true});
function patch(src,a,b){assert.equal(src.split(a).length,2,'Anchor mismatch '+a);return src.replace(a,b);}
function traceSource(src){
 src=patch(src,'let aspirationResearches = 0;','let aspirationResearches = 0;\n      const trajectory=[];');
 const a='secondBestGap = iterSecondScore > -INF ? Math.max(0, iterBestScore - iterSecondScore) : 0;';
 src=patch(src,a,a+`\n        trajectory.push({depth,full:lastFullDepth,run:completedRootRun,score:prevScore,gap:secondBestGap,drift:Math.abs(prevScore-prevPrevScore),ms:performance.now()-startTime,nodes:W.getNodeCount(),reduced:reducedRoot,move:bestMove,phase,sharp,check:rootInCheck,rootLen,fullMaxTimeMs,targetDepth});`);
 src=patch(src,'        aspirationResearches,',`        aspirationResearches,
        trajectory:trajectory.map(t=>({...t,move:game._alg(t.move&63)+game._alg((t.move>>>6)&63)+(((t.move>>>18)&7)?game._typeChar((t.move>>>18)&7):'')})),`);
 return src;
}
function instance(src){const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(common+'\n;\n'+src+'\n;globalThis.Chess=Chess;',c);return c;}
const c=instance(traceSource(original));
const child=spawn(process.env.STONEFISH_REFERENCE_ENGINE||'/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
const rl=createInterface({input:child.stdout});let pending=null;
rl.on('line',l=>{if(!pending)return;pending.lines.push(l);if(pending.done(l)){const p=pending;pending=null;clearTimeout(p.timer);p.resolve(p.lines);}});
child.on('error',e=>{if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(e);}});
function req(cmd,done){assert.equal(pending,null);return new Promise((resolve,reject)=>{const p={lines:[],done,resolve,reject,timer:null};p.timer=setTimeout(()=>{if(pending===p)pending=null;reject(Error('UCI timeout '+cmd));},60000);pending=p;child.stdin.write(cmd+'\n');});}
const send=l=>child.stdin.write(l+'\n'),ready=()=>req('isready',l=>l==='readyok');
async function reference(f,m){
 send('ucinewgame');send('setoption name Clear Hash');await ready();
 send('position startpos moves '+[f.opening,f.moves].filter(Boolean).join(' '));
 const lines=await req('go nodes 100000 searchmoves '+m,l=>l.startsWith('bestmove '));
 assert.equal(lines.find(l=>l.startsWith('bestmove ')).split(' ')[1],m);
 const scores=lines.flatMap(l=>{const s=l.match(/\bscore (cp|mate) (-?\d+)(?: (lowerbound|upperbound))?/),d=l.match(/\bdepth (\d+)/);return s&&d?[{kind:s[1],value:Number(s[2]),bound:s[3]||null,depth:Number(d[1])}]:[]});
 const best=[...scores].reverse().find(s=>!s.bound);
 return best&&best.kind==='cp'&&best.depth>=11&&Math.abs(best.value)<=700?best.value:null;
}
const clip=(v,a,b)=>Math.max(a,Math.min(b,v)),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
function feature(t,recent){
 const range=recent.length?Math.max(...recent.map(x=>x.score))-Math.min(...recent.map(x=>x.score)):100;
 return [1,clip((t.full-10)/12,0,1),clip(t.run/8,0,1),clip(t.drift/40,0,1),clip(t.gap/120,0,1),
  clip(t.score/200,-1,1),Number(t.sharp),clip(t.rootLen/48,0,1),clip(t.phase/24,0,1),
  clip(range/60,0,1),recent.filter(x=>x.move===t.move).length/Math.max(1,recent.length),clip(t.ms/1800,0,1)];
}
function fit(rows){
 const w=Array(12).fill(0);
 for(let iter=0;iter<400;iter++){
  const g=Array(12).fill(0);
  for(const r of rows){
   const y=Number(r.regret<=10),p=1/(1+Math.exp(-clip(dot(r.x,w),-30,30)));
   const weight=r.regret>60?3:1;
   for(let i=0;i<w.length;i++)g[i]+=weight*(p-y)*r.x[i];
  }
  for(let i=0;i<w.length;i++)w[i]-=.2*(g[i]/rows.length+(i===0?0:.015*w[i]));
 }
 return w.map(v=>Math.round(v*1000)/1000);
}
function probability(r,w){return 1/(1+Math.exp(-clip(dot(r.x,w),-30,30)));}
function assess(roots,w,threshold){
 let elapsed=0,saved=0,chosen=0,sumRegret=0,maxRegret=0,large=0;
 for(const r of roots){
  elapsed+=r.ms;
  const first=r.rows.find(x=>probability(x,w)>=threshold);
  if(first){saved+=r.ms-first.ms;chosen++;sumRegret+=first.regret;maxRegret=Math.max(maxRegret,first.regret);large+=Number(first.regret>60);}
 }
 return {roots:roots.length,chosen,elapsed,saved,potentialFraction:saved/Math.max(1,elapsed),meanRegret:sumRegret/Math.max(1,chosen),maxRegret,large};
}
function learnedSource(src,w,threshold){
 src=patch(src,'let allRivalAttempts = 0;','let allRivalAttempts = 0;\n      const confidenceRecent=[];\n      let learnedProofAttempts=0,learnedProofConfirmed=0;');
 src=patch(src,'const proofStable = !sharp || tightClose ||',`const learnedWeights=${JSON.stringify(w)};
        const confidenceRange=confidenceRecent.length?Math.max(...confidenceRecent.map(t=>t.score))-Math.min(...confidenceRecent.map(t=>t.score)):100;
        const cl=(v,a,b)=>Math.max(a,Math.min(b,v));
        const confidenceFeatures=[1,cl((lastFullDepth-10)/12,0,1),cl(completedRootRun/8,0,1),
          cl(Math.abs(prevScore-prevPrevScore)/40,0,1),cl(secondBestGap/120,0,1),cl(prevScore/200,-1,1),Number(sharp),
          cl(rootLen/48,0,1),cl(phase/24,0,1),cl(confidenceRange/60,0,1),
          confidenceRecent.filter(t=>t.move===bestMove).length/Math.max(1,confidenceRecent.length),
          cl(elapsed/1800,0,1)];
        const learnedProbability=1/(1+Math.exp(-cl(confidenceFeatures.reduce((s,v,i)=>s+v*learnedWeights[i],0),-30,30)));
        const learnedProof=adaptive&&!rootInCheck&&lastFullDepth>=10&&completedDepth===lastFullDepth
          &&confidenceRecent.length>=3&&prevScore>=-80&&prevScore<=300&&learnedProbability>=${threshold};
        const proofStable = learnedProof || !sharp || tightClose ||`);
 src=patch(src,'&& depth <= targetDepth && bestMove === prevBestMove','&& depth <= targetDepth && (bestMove === prevBestMove || learnedProof)');
 src=patch(src,'&& completedRootRun >= 3 && prevScore < MATE_BOUND','&& (completedRootRun >= 3 || learnedProof) && prevScore < MATE_BOUND');
 src=patch(src,'(dominance || closeProof || tightClose)','(dominance || closeProof || tightClose || learnedProof)');
 src=patch(src,'allRivalAttempts++;','allRivalAttempts++;\n          if(learnedProof)learnedProofAttempts++;');
 src=patch(src,'const floor = prevScore - (dominance ? 18 : tightClose ? 4 : 8);','const floor = prevScore - (learnedProof ? 4 : dominance ? 18 : tightClose ? 4 : 8);');
 src=patch(src,'const threshold = floor + (dominance ? -10 : tightClose ? 4 : 12);','const threshold = floor + (learnedProof ? 0 : dominance ? -10 : tightClose ? 4 : 12);');
 src=patch(src,'allRivalConfirmed++;','allRivalConfirmed++;\n            if(learnedProof)learnedProofConfirmed++;');
 const a='secondBestGap = iterSecondScore > -INF ? Math.max(0, iterBestScore - iterSecondScore) : 0;';
 src=patch(src,a,a+'\n        if(adaptive){if(reducedRoot)confidenceRecent.length=0;else{confidenceRecent.push({move:bestMove,score:prevScore});if(confidenceRecent.length>3)confidenceRecent.shift();}}');
 src=patch(src,'        allRivalAttempts,','        allRivalAttempts,\n        learnedProofAttempts,learnedProofConfirmed,');
 return src;
}
async function main(){
 const uci=await req('uci',l=>l==='uciok');send('setoption name Threads value 1');send('setoption name Hash value 32');await ready();
 console.log(JSON.stringify({type:'reference',name:uci.find(l=>l.startsWith('id name ')),nodes:100000}));
 const groups=new Map();
 for(const f of fixtures){const k=f.sourceJob+'|'+f.gameId;const a=groups.get(k)||[];a.push(f);groups.set(k,a);}
 const chosen=[...groups.values()].flatMap(a=>a.filter((_,i)=>i%2===1)); // six per game, outcome-independent
 const roots=[],seen=new Set();
 for(const f of [...chosen].sort((a,b)=>Number(a.split==='validation')-Number(b.split==='validation'))){
  const g=new c.Chess();const make=m=>assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);
  f.opening.split(' ').forEach(make);g.armxObservationStartPly=g.historyStack.length;if(f.moves)f.moves.split(' ').forEach(make);
  const fen=g.fen(),key=fen.split(' ').slice(0,4).join(' '),history=JSON.stringify([...g.positionCounts]);
  if(seen.has(key)||g.game_over()||g.in_check())continue;seen.add(key);
  c.stonefishV65ResetSearch();const m=c.getStonefishV65Move(g),s=c.SF65_LAST_SEARCH;
  assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),history);assert.ok(m);
  const final=m.from+m.to+(m.promotion||''),path=s.trajectory||[];
  if(!path.length||Math.abs(s.score)>700||s.ms<350)continue;
  const candidates=[],recent=[];
  for(const t of path){
   if(t.reduced){recent.length=0;continue;}
   recent.push(t);if(recent.length>3)recent.shift();
   if(t.full<10||t.check||t.rootLen>48||t.score< -80||t.score>300||t.ms<120||t.ms>=t.fullMaxTimeMs*.65||t.depth>=t.targetDepth||t.drift>18||s.ms-t.ms<250||recent.length<3||t.full%2!==0)continue;
   candidates.push({...t,x:feature(t,recent)});
  }
  if(!candidates.length)continue;
  const cache=new Map();
  for(const move of new Set([final,...candidates.map(t=>t.move)]))cache.set(move,await reference(f,move));
  const finalRef=cache.get(final);if(finalRef===null)continue;
  const rows=candidates.flatMap(t=>cache.get(t.move)===null?[]:[{...t,regret:finalRef-cache.get(t.move)}]);
  if(!rows.length)continue;
  const row={...f,fen,final,finalRef,ms:s.ms,rows};
  roots.push(row);console.log(JSON.stringify({type:'root',group:f.group,split:f.split,ms:s.ms,choices:rows.length,regrets:rows.map(r=>r.regret)}));
 }
 const train=roots.filter(r=>r.split==='train'),validation=roots.filter(r=>r.split==='validation'),examples=train.flatMap(r=>r.rows);
 assert.ok(examples.length>=40&&validation.length>=8,JSON.stringify({train:train.length,examples:examples.length,validation:validation.length}));
 assert.ok(!validation.some(r=>train.some(t=>t.group===r.group||t.fen.split(' ').slice(0,4).join(' ')===r.fen.split(' ').slice(0,4).join(' '))));
 const w=fit(examples);
 const options=[.7,.75,.8,.85,.9,.925,.95,.975].map(threshold=>({threshold,...assess(train,w,threshold)}));
 const eligible=options.filter(o=>o.chosen>=5&&o.large===0&&o.meanRegret<=5).sort((a,b)=>b.potentialFraction-a.potentialFraction);
 const threshold=eligible[0]?.threshold??1.1,training=assess(train,w,threshold),validationResult=assess(validation,w,threshold);
 const gate=threshold<=1&&validationResult.chosen>=4&&validationResult.large===0&&validationResult.meanRegret<=5&&validationResult.potentialFraction>=.1;
 const report={type:'summary',roots:roots.length,examples:examples.length,weights:w,threshold,options,training,validation:validationResult,gate,note:'Hypothetical early-move estimates versus final choice, not measured speed. Candidate only requests all-rival verification; no early stop solely from learned probability.'};
 fs.writeFileSync(out+'/labels.json',JSON.stringify(roots));fs.writeFileSync(out+'/summary.json',JSON.stringify(report,null,2));fs.writeFileSync(out+'/candidate.js',learnedSource(original,w,threshold));console.log(JSON.stringify(report));
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(child.exitCode===null){send('quit');child.stdin.end();}rl.close();});
