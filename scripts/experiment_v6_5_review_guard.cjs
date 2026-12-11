'use strict';
// An isolated learned-proof correctness hypothesis: force a live search
// at the root child during evalCandidate, retaining TT move ordering and
// cached raw static evaluation. All deeper TT behavior and budgets unchanged.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs'),l=path.join(__dirname,'wasm_v64_layout.cjs');
let s=fs.readFileSync(p,'utf8'),layout=fs.readFileSync(l,'utf8');
function patch(src,a,b){if(src.split(a).length!==2)throw Error('ReviewGuard anchor '+a);return src.replace(a,b);}
layout=patch(layout,"    ['nodeCount', 0],","    ['reviewActive',0],\n    ['nodeCount', 0],");
const a="  if(process.env.STONEFISH_V65_TT_DRAW_GUARD!=='1')return cond;";
s=patch(s,a,"  cond=andThen(cond,d.eqz(d.and(d.gget('reviewActive'),d.eq(d.get('ply'),d.i32(1)))));\n"+a);
const start=s.indexOf("  b.addFunc('evalCandidate'"),end=s.indexOf('  // 21.',start);
if(start<0||end<0)throw Error('evalCandidate missing');
let q=s.slice(start,end);
q=patch(q,"    d.set('sc', d.neg(d.call('alphaBeta'","    d.gset('reviewActive',d.i32(1)),\n    d.set('sc', d.neg(d.call('alphaBeta'");
q=patch(q,"    d.call('unmakeMove', d.get('m'), d.i32(0)),","    d.gset('reviewActive',d.i32(0)),\n    d.call('unmakeMove', d.get('m'), d.i32(0)),");
fs.writeFileSync(p,s.slice(0,start)+q+s.slice(end));fs.writeFileSync(l,layout);
