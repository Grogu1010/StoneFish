'use strict';
// Recreate the fitted variant without depending on expiring game artifacts.
// fitBC.cjs trained on AY and AZ only. The BA replay selected scale 1.
const fs=require('node:fs');
require('./buildBB.cjs');
const source=fs.readFileSync('focus.js','utf8');
const weights=require('./piece-squares-BC.json');
const anchor=/const correction = (\[[^\]]+\]);/;
const old=JSON.parse(source.match(anchor)[1]);
if(weights.length!==384||old.length!==384||
   weights.some((v,i)=>!Number.isInteger(v)||Math.abs(v-old[i])>12))
 throw Error('Unexpected piece-square table');
const variant=source.replace(anchor,'const correction = '+JSON.stringify(weights)+';')
 .replaceAll('ultra-v67-bb-focus','ultra-v67-bc-atlas').replace('v6.7 BB focus','v6.7 BC Atlas');
fs.writeFileSync('v6_7.js',variant);
