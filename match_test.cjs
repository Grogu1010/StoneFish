const fs = require('node:fs');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const files = [
  'StonefishChess.js','models/v1.js','models/v2.js','models/v3.js','models/v4.js',
  'models/v4_5.js','models/v5.js','models/v5_pro.js','models/v5_5.js',
  'models/v6.js','models/v6_1.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js'
];
globalThis.self = globalThis;
vm.runInThisContext(files.map(file => fs.readFileSync(file, 'utf8')).join('\n\n'));

let workerCode = fs.readFileSync('test-worker.js', 'utf8');
workerCode = workerCode.replace(/importScripts\([\s\S]*?\);/, '');
workerCode = workerCode.replace(/self\.onmessage = [\s\S]*$/, '');
vm.runInThisContext(workerCode);

console.log('Testing 10 games v6.1 vs v6...');
let v61Score = 0;
let totalGames = 10;
for (let i = 0; i < 5; i++) {
  // Game A: v61 as White, v6 as Black
  const g1 = playTestGame('v61', 'v6', 150, i);
  let s1 = g1.outcome === 'white' ? 1 : g1.outcome === 'draw' ? 0.5 : 0;
  v61Score += s1;
  console.log(`Game ${i*2}: v6.1(W) vs v6(B) => ${g1.outcome} (${s1}) in ${g1.plies} plies`);

  // Game B: v6 as White, v61 as Black
  const g2 = playTestGame('v6', 'v61', 150, i);
  let s2 = g2.outcome === 'black' ? 1 : g2.outcome === 'draw' ? 0.5 : 0;
  v61Score += s2;
  console.log(`Game ${i*2+1}: v6(W) vs v6.1(B) => ${g2.outcome} (${s2}) in ${g2.plies} plies`);
}

console.log(`Final score: v6.1 scored ${v61Score}/${totalGames} = ${(v61Score/totalGames*100).toFixed(1)}%`);
