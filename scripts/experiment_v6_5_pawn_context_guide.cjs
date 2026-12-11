'use strict';
// Frozen 18-feature policy: evaluate each eligible quiet child once in
// the existing native kernel; no recursive search and no leaf changes.
const fs=require('node:fs'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const [control,contextNet,v4Net,out]=process.argv.slice(2);
const hash=x=>createHash('sha256').update(x).digest('hex');
let s=fs.readFileSync(control,'utf8');assert.equal(hash(s),'816377aecac4b88f71a5bd57a87ae80810602778630016a5a1b518af8d01b30e');
const bytes=fs.readFileSync(contextNet),parentBytes=fs.readFileSync(v4Net);assert.equal(hash(parentBytes),'94fae5b0be3caed34bf93d56656c5cd8e743e6b610afcb6062b40e75f6966546');
assert.equal(hash(bytes),'69892eb6b4755ab27dd66470f1b24aae792243f00076a62bce9e8448b94edd13');
const net=JSON.parse(bytes),v4=JSON.parse(parentBytes);
assert.ok(net.gate&&net.format==='stonefish-context-policy-v1'&&net.hidden===12&&net.features===18&&net.scale===256&&net.correctionCapCp===100);
assert.equal(net.weights.length,241);assert.ok(net.weights.every(x=>Number.isInteger(x)&&Math.abs(x)<=768));
assert.ok(v4.gate&&v4.weights.length===12337);
function contextPolicy(W,board,side,phase,raw,moves,scores,q,w){
 const H=16,B=12288,O=B+H,E=O+H,T=E+H;
 const a=new Int32Array(H),b=new Int32Array(H);
 const clip=(x,l,h)=>Math.max(l,Math.min(h,x)),relu=x=>clip(x,0,512);
 const idx=(p,sq,mirror)=>((Math.abs(p)-1+(mirror?(p>0?6:0):(p>0?0:6)))*64+(mirror?sq^56:sq))*H;
 for(let h=0;h<H;h++)a[h]=b[h]=q[B+h];
 for(let sq=0;sq<64;sq++){const p=board[sq];if(!p)continue;const wi=idx(p,sq,false),bi=idx(p,sq,true);for(let h=0;h<H;h++){a[h]+=q[wi+h];b[h]+=q[bi+h];}}
 const rank=s=>(side===1?s>>>3:7-(s>>>3))/7,file=s=>(s&7)/7,center=s=>(Math.abs((s&7)-3.5)+Math.abs((s>>>3)-3.5))/7;
 const slots=[],rows=[];
 for(let i=0;i<moves.length;i++){
  const m=moves[i],from=m&63,to=m>>>6&63,p=board[from],native=scores[i];
  if(native>=100000000||((m>>>15)&63)||((m>>>21)&14)||!p||Math.sign(p)!==side||board[to])continue;
  if(!W.makeMove(m,0,0))continue;
  let childRaw;
  try{if(W.cachedCheckState(1))continue;childRaw=W.evaluate();}finally{W.unmakeMove(m,0);}
  if(Math.abs(childRaw)>1200)continue;
  const wf=idx(p,from,false),wt=idx(p,to,false),bf=idx(p,from,true),bt=idx(p,to,true);
  let mg=0,eg=0;for(let h=0;h<H;h++){const d=relu(a[h]-q[wf+h]+q[wt+h])-relu(b[h]-q[bf+h]+q[bt+h]);mg+=d*q[O+h];eg+=d*q[E+h];}
  const ph=Math.min(24,phase),z=-side*Math.trunc(Math.trunc((ph*mg+(24-ph)*eg)/24)*100/65536)+Math.trunc(q[T]*100/256);
  const v4=Math.sign(z)*Math.round(150*Math.tanh(Math.min(1200,Math.abs(z))/150));
  const v=[clip(native/100,-4,4),clip((-childRaw-raw)/100,-6,6),clip(-v4/100,-1.5,1.5),phase/24,clip(raw/600,-2,2),rank(from),rank(to),file(from),file(to),center(from)-center(to),Math.abs((from&7)-(to&7))/7,Math.abs((from>>>3)-(to>>>3))/7,...Array.from({length:6},(_,j)=>Number(Math.abs(p)===j+1))];
  let output=w[240];for(let h=0;h<12;h++){let x=w[216+h];for(let j=0;j<18;j++)x+=w[h*18+j]*v[j];output+=Math.tanh(x)*w[228+h];}
  const prediction=-childRaw+Math.round(100*Math.tanh(output));
  slots.push(i);rows.push({i,m,s:prediction,native,childRaw,v4,features:v});
 }
 rows.sort((a,b)=>b.s-a.s||a.i-b.i);
 for(let k=0;k<slots.length;k++){moves[slots[k]]=rows[k].m;scores[slots[k]]=rows[k].s;}
 return {count:slots.length,changed:rows.some((r,k)=>r.i!==slots[k]),rows};
}
function once(a,b){assert.equal(s.split(a).length,2,'wrapper anchor '+a);s=s.replace(a,b);}
once('  const M_BOARD = 0x0000;','  const contextV4=Int16Array.from('+JSON.stringify(v4.weights)+');\n  const contextWeights=Float64Array.from('+JSON.stringify(net.weights)+',x=>x/256);\n  '+contextPolicy.toString()+'\n  const M_BOARD = 0x0000;');
once('      W.orderRootMoves(phase);',`      W.orderRootMoves(phase);
      let contextGuideMs=0,contextGuideCount=0,contextGuideChanged=false;
      if(adaptive && options.depth===undefined && !rootInCheck && phase>6 && Math.abs(staticScore)<=1000){
        const t=performance.now(),scoreBase=M_ROOT_SCORE_BUF>>>2;
        const guide=contextPolicy(W,game.boardState,game.side,phase,staticScore,memI32.subarray(rootMoveBase,rootMoveBase+rootLen),memI32.subarray(scoreBase,scoreBase+rootLen),contextV4,contextWeights);
        contextGuideCount=guide.count;contextGuideChanged=guide.changed;contextGuideMs=performance.now()-t;
      }`);
once('      const startTime = performance.now();','      const startTime = performance.now() - contextGuideMs;');
once('        sharpContext: sharp,','        sharpContext: sharp, contextGuideMs, contextGuideCount, contextGuideChanged,');
fs.writeFileSync(out,s);
console.log(JSON.stringify({type:'candidate',sha256:hash(s),networkSha256:hash(bytes),note:'Exact PawnGeometry kernel plus unchanged frozen V1 root guide; no extra depth.'}));
