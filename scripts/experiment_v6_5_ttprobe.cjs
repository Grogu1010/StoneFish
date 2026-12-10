'use strict';
// Replace the primary TT hit-validity branch with a Boolean assignment.
// Preserve primary precedence, invalid flags and every miss-side local.
const fs=require('node:fs'),path=require('node:path');
const p=path.resolve(__dirname,'wasm_v64_search.cjs');
let s=fs.readFileSync(p,'utf8');
const old=`      d.if_(d.ne(d.get('flag'), d.i32(0)), [
        d.set('ttHit', d.i32(1))
      ])`;
const replacement=`      d.set('ttHit', d.ne(d.get('flag'), d.i32(0)))`;
if(s.split(old).length!==2)throw Error('Primary TT probe anchor mismatch');
s=s.replace(old,replacement);
fs.writeFileSync(p,s);
console.log('Branchless primary TT validity test applied.');
