'use strict';
const fs=require('node:fs'),vm=require('node:vm'),z=require('node:zlib'),assert=require('node:assert/strict');
const c=vm.createContext({});
vm.runInContext(fs.readFileSync('StonefishChess.js','utf8'),c);
const Chess=vm.runInContext('Chess',c);
const sq=s=>s.charCodeAt(0)-97+8*(+s[1]-1);
const mask=56|(56<<6);
const features=Array.from({length:32768},(_,key)=>{
 const p=key>>12,a=key&63,b=(key>>6)&63;
 const df=Math.abs((a&7)-(b&7)),dr=(b>>3)-(a>>3);
 const sym=s=>4*(s>>3)+Math.min(s&7,7-(s&7));
 // The fitted model has no position keys or move identities.
 return [32*p+sym(a),224+32*p+sym(b),448+p*120+8*(7+dr)+df,1288+64*p+a,1736+64*p+b];
});
const seen=new Set();
function rows(dir){
 const data=[];
 for(const fn of fs.readdirSync(dir).sort().filter(x=>x.endsWith('.gz'))){
  const g=JSON.parse(z.gunzipSync(fs.readFileSync(dir+'/'+fn)));
  for(const m of g.moves){
   if(m.model!=='v66'||m.legalMoves<4||m.ply<12||m.move.length!==4||m.search.depth<11||m.search.rootInCheck)continue;
   const board=m.fen.split(' ').slice(0,4).join(' ');
   if(seen.has(board))continue;
   seen.add(board);
   const game=new Chess(m.fen),from=sq(m.move),to=sq(m.move.slice(2));
   const options=game.fastMoves().filter(x=>!x.captured&&!x.promotion);
   const chosen=options.findIndex(x=>x.from===from&&x.to===to);
   if(chosen<0||options.length<3)continue;
   const keys=options.map(x=>((x.piece<<12)|(x.to<<6)|x.from)^(game.side<0?mask:0));
   data.push({keys,chosen});
  }
 }
 return data;
}
const train=rows('train'),test=rows('test');
console.log('Probe cases',train.length,test.length);
assert(train.length>5000&&test.length>1000);
const w=new Float64Array(2184),g=new Float64Array(w.length),p=new Float64Array(256);
function score(k){const f=features[k];return w[f[0]]+w[f[1]]+w[f[2]]+w[f[3]]+w[f[4]]}
function pass(data,fit){
 let loss=0,rank=0,first=0;
 for(const {keys,chosen} of data){
  let sum=0;
  for(let i=0;i<keys.length;i++){p[i]=Math.exp(score(keys[i]));sum+=p[i]}
  let ahead=0,ties=0;
  for(let i=0;i<keys.length;i++){
   if(p[i]>p[chosen])ahead++;
   if(p[i]===p[chosen])ties++;
   if(fit){
    const err=Number(i===chosen)-p[i]/sum;
    for(const j of features[keys[i]])g[j]+=err;
   }
  }
  loss+=Math.log(sum/p[chosen]);rank+=1+ahead+(ties-1)/2;if(!ahead)first+=1/ties;
 }
 return {loss:loss/data.length,rank:rank/data.length,first:first/data.length};
}
const ref=pass(test,false);
for(let i=0;i<60;i++){
 g.fill(0);pass(train,true);
 for(let k=0;k<w.length;k++)w[k]+=Math.max(-0.11,Math.min(0.11,0.00024*(g[k]-w[k]*(k>=1288?36:10))));
}
const out=pass(test,false);
console.log('Probe baseline',JSON.stringify(ref),'fitted',JSON.stringify(out));
assert(out.rank<ref.rank&&out.loss<ref.loss);
fs.writeFileSync('weights.json',JSON.stringify({w:Array.from(w),table:features.map((_,i)=>score(i)),training:train.length,validation:test.length,ref,out}));
