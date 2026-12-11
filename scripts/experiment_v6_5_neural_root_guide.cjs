'use strict';
// Inject a root-only V4 guide into the exact StaticContext artifact.
// No network work at internal search nodes; no altered evaluator/cache keys.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const [control,network,out]=process.argv.slice(2);assert.ok(control&&network&&out);
const source=fs.readFileSync(control,'utf8'),bytes=fs.readFileSync(network);
const hash=x=>createHash('sha256').update(x).digest('hex');
assert.equal(hash(source),'d441059836c6671f49fbe4b95ca037e009318ad46f244af1491ba8593dd4d60c');
assert.equal(hash(bytes),'94fae5b0be3caed34bf93d56656c5cd8e743e6b610afcb6062b40e75f6966546');
const net=JSON.parse(bytes);assert.ok(net.gate&&net.format==='stonefish-neural-residual-pilot-v4'&&net.hidden===16&&net.scale===256&&net.weights.length===12337);
function rootGuide(board,side,phase,moves,scores,q){
 const H=16,B=12288,O=B+H,E=O+H,T=E+H;
 const a=new Int32Array(H),b=new Int32Array(H);
 const clip=x=>Math.max(0,Math.min(512,x));
 for(let h=0;h<H;h++)a[h]=b[h]=q[B+h];
 function index(p,sq,mirror){return ((Math.abs(p)-1+(mirror?(p>0?6:0):(p>0?0:6)))*64+(mirror?sq^56:sq))*H;}
 for(let sq=0;sq<64;sq++){const p=board[sq];if(!p)continue;const w=index(p,sq,false),k=index(p,sq,true);for(let h=0;h<H;h++){a[h]+=q[w+h];b[h]+=q[k+h];}}
 const slots=[],rows=[];
 for(let i=0;i<moves.length;i++){
  const m=moves[i],from=m&63,to=(m>>>6)&63,p=board[from],s=scores[i];
  // Preserve TT leader, captures, promotions, castling and en-passant.
  if(s>=100000000||((m>>>15)&63)||((m>>>21)&14)||!p||Math.sign(p)!==side||board[to])continue;
  const wf=index(p,from,false),wt=index(p,to,false),bf=index(p,from,true),bt=index(p,to,true);
  let mg=0,eg=0;
  for(let h=0;h<H;h++){const diff=clip(a[h]-q[wf+h]+q[wt+h])-clip(b[h]-q[bf+h]+q[bt+h]);mg+=diff*q[O+h];eg+=diff*q[E+h];}
  const ph=Math.min(24,phase),blend=Math.trunc((ph*mg+(24-ph)*eg)/24);
  const linear=-side*Math.trunc(blend*100/65536)+Math.trunc(q[T]*100/256);
  const correction=Math.sign(linear)*Math.round(150*Math.tanh(Math.min(1200,Math.abs(linear))/150));
  // Child side-to-move score is negated for the mover. Only ordering,
  // not an evaluation or proof. Bounded half-weight prior.
  slots.push(i);rows.push({m,s:s-Math.trunc(correction/2),i,correction});
 }
 rows.sort((x,y)=>y.s-x.s||x.i-y.i);
 for(let k=0;k<slots.length;k++){moves[slots[k]]=rows[k].m;scores[slots[k]]=rows[k].s;}
 return {count:slots.length,changed:rows.some((r,k)=>r.i!==slots[k]),rows};
}
// Independent direct accumulator rebuild verifies the delta calculation.
function direct(board,side,phase,q){
 let own=new Int32Array(16),opp=new Int32Array(16);for(let h=0;h<16;h++)own[h]=opp[h]=q[12288+h];
 for(let sq=0;sq<64;sq++){const p=board[sq];if(!p)continue;const white=p>0;for(let h=0;h<16;h++){own[h]+=q[((Math.abs(p)-1+(white?0:6))*64+sq)*16+h];opp[h]+=q[((Math.abs(p)-1+(white?6:0))*64+(sq^56))*16+h];}}
 let mg=0,eg=0;for(let h=0;h<16;h++){const d=Math.max(0,Math.min(512,own[h]))-Math.max(0,Math.min(512,opp[h]));mg+=d*q[12304+h];eg+=d*q[12320+h];}
 const blend=Math.trunc((Math.min(24,phase)*mg+(24-Math.min(24,phase))*eg)/24),v=side*Math.trunc(blend*100/65536)+Math.trunc(q[12336]*100/256);
 return Math.sign(v)*Math.round(150*Math.tanh(Math.min(1200,Math.abs(v))/150));
}
let checks=0;
for(const side of [1,-1])for(let phase=7;phase<=24;phase++)for(let from=0;from<64;from++)for(let to=0;to<64;to+=7){
 if(to===from||to===4||to===60||from===4||from===60)continue;
 const board=new Int8Array(64);board[4]=6;board[60]=-6;board[from]=side*(1+from%5);
 const moves=Int32Array.of(from|(to<<6)|((1+from%5)<<12)),scores=Int32Array.of(20);
 const r=rootGuide(board,side,phase,moves,scores,net.weights);assert.equal(r.count,1);
 const child=board.slice();child[to]=child[from];child[from]=0;
 assert.equal(r.rows[0].correction,direct(child,-side,phase,net.weights));checks++;
}
console.log(JSON.stringify({type:'root-guide-delta-parity',checks}));
let s=source;
function once(a,b){assert.equal(s.split(a).length,2,'wrapper anchor '+a);s=s.replace(a,b);}
once("  const M_BOARD = 0x0000;","  const rootGuideWeights = Int16Array.from("+JSON.stringify(net.weights)+");\n  "+rootGuide.toString()+"\n  const M_BOARD = 0x0000;");
once("      W.orderRootMoves(phase);","      W.orderRootMoves(phase);\n      let rootGuideMs=0,rootGuideCount=0,rootGuideChanged=false;\n      if (adaptive && !rootInCheck && phase>6 && Math.abs(staticScore)<=1000) {\n        const t=performance.now(), scoreBase=M_ROOT_SCORE_BUF>>>2;\n        const guide=rootGuide(game.boardState,game.side,phase,memI32.subarray(rootMoveBase,rootMoveBase+rootLen),memI32.subarray(scoreBase,scoreBase+rootLen),rootGuideWeights);\n        rootGuideCount=guide.count;rootGuideChanged=guide.changed;rootGuideMs=performance.now()-t;\n      }");
once("      const startTime = performance.now();","      const startTime = performance.now() - rootGuideMs;");
once("        sharpContext: sharp,","        sharpContext: sharp, rootGuideCount, rootGuideChanged, rootGuideMs,");
fs.writeFileSync(out,s);
console.log(JSON.stringify({type:'candidate',sha256:hash(s),note:'Root-only neural ordering; identical embedded native kernel and fixed-work modes.'}));
