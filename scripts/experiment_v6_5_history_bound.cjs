'use strict';
// Experimental: near-draw TT bounds can depend on the path leading to
// the cached position, even within one root search. Keep the move and
// raw eval, but re-search sensitive bounds after a reversible sequence.
// This is not a complete history-key solution or a proven speed gain.
const fs=require('node:fs'),path=require('node:path');
const p=path.join(__dirname,'wasm_v64_search.cjs');
let s=fs.readFileSync(p,'utf8');
const anchor="  if(process.env.STONEFISH_V65_TT_DRAW_GUARD!=='1')return cond;";
if(s.split(anchor).length!==2)throw Error('TT draw guard anchor');
s=s.replace(anchor,`  if(process.env.STONEFISH_V65_TT_DRAW_GUARD!=='1')return andThen(cond,d.or(
    d.lt(d.gget('halfmove'),d.i32(8)),d.gt(d.abs32(d.get('ttVal')),d.i32(48))));
`);
fs.writeFileSync(p,s);
