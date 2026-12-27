'use strict';
// Exercise the compiler's branch counters only. No chess weights are fitted.
const engine=require('./index.cjs');
const {Chess}=require('./plan-match.cjs').rules();
for(const [fen] of require('./plan-slow.json'))
  engine.move(new Chess(fen),{nodes:131072});
