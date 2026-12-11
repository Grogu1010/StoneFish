'use strict';
// Preserve the score-first 7-bit rank, but use a monotonic logarithmic
// encoding of effort rather than saturation at 16256 nodes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const p=path.join(__dirname,'wasm_v64_search.cjs');let s=fs.readFileSync(p,'utf8');
function once(a,b){assert.equal(s.split(a).length,2,'anchor '+a);s=s.replace(a,b);}
once("['leaderSc', T_I32], ['nodesBeforeRoot', T_I32], ['effortRank', T_I32]","['leaderSc', T_I32], ['nodesBeforeRoot', T_I32], ['effortRank', T_I32], ['rootWork', T_I32], ['rootClz', T_I32]");
once("d.set('effortRank', d.min32(d.i32(127), d.shru(d.sub(d.gget('nodeCount'), d.get('nodesBeforeRoot')), d.i32(7)))),","d.set('rootWork', d.add(d.sub(d.gget('nodeCount'), d.get('nodesBeforeRoot')),d.i32(1))),\n          d.set('rootClz',d.clz(d.get('rootWork'))),\n          d.set('effortRank',d.add(d.shl(d.sub(d.i32(31),d.get('rootClz')),d.i32(2)),d.and(d.shru(d.shl(d.get('rootWork'),d.get('rootClz')),d.i32(29)),d.i32(3)))),");
const rank=n=>{const x=n+1,k=Math.clz32(x);return 4*(31-k)+(((x<<k)>>>29)&3);};
let prev=-1;for(let n=0;n<=12000000;n++){const v=rank(n);assert.ok(v>=prev&&v>=0&&v<=127);prev=v;}
fs.writeFileSync(p,s);console.log(JSON.stringify({type:'effort-rank',samples:[0,128,1024,16256,100000,1000000,12000000].map(n=>({nodes:n,old:Math.min(127,n>>>7),next:rank(n)})),checked:12000001}));
