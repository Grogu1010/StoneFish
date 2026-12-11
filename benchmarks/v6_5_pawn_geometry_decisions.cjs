'use strict';

// Select real decision points from the completed 100-game development
// benchmark. Preserve the exact move history for the independent reference.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { analyze } = require('./v6_5_diagnostics.cjs');

const [dir, out] = process.argv.slice(2);
const files = fs.readdirSync(dir).filter(name => /^results-\d+\.jsonl$/.test(name)).sort();
assert.equal(files.length, 25);
const games = [];
for (const file of files) {
  const rows = fs.readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/)
    .filter(line => line.startsWith('{')).map(JSON.parse);
  const suites = rows.filter(row => row.type === 'suite');
  assert.equal(suites.length, 1);
  const [suite] = suites;
  assert.equal(suite.mode, 'default');
  assert.equal(suite.split, 'all');
  assert.equal(suite.baseline, 'v6.4');
  assert.equal(suite.candidateHash, '816377aecac4b88f71a5bd57a87ae80810602778630016a5a1b518af8d01b30e');
  assert.equal(suite.baselineHash, '9a9814092ac5832f82e867768bac78b00ef1542e44c4ab4ecc0bc3cb72464833');
  const shard = rows.filter(row => row.type === 'game');
  assert.deepEqual(shard.map(game => game.id).sort((a, b) => a - b), suite.ids.slice().sort((a, b) => a - b));
  games.push(...shard);
}
assert.equal(games.length, 100);
const diagnostics = analyze(games);
assert.equal(diagnostics.summary.completePairs, 50);

const fixtures = [];
const finite = move => move && Number.isFinite(move.score) && Math.abs(move.score) < 29000;
for (const g of games.sort((a, b) => a.id - b.id)) {
  if (g.outcome === 'win') continue;
  const roots = g.trace.map((search, ply) => ({ search, ply })).filter(x => x.search.side === 'v65');
  const picks = new Map();
  const pick = (index, reason) => {
    if (index >= 0 && finite(roots[index]?.search) && !picks.has(index)) picks.set(index, reason);
  };
  if (g.outcome === 'draw') {
    const leads = roots.flatMap(({ search }, i) => finite(search) && search.score >= 150 ? [i] : []);
    if (leads.length >= 3) {
      const peak = leads.reduce((best, i) => roots[i].search.score > roots[best].search.score ? i : best);
      pick(leads[0], 'first-sustained-reported-lead');
      pick(peak, 'peak-reported-lead');
      pick(leads.at(-1), 'last-reported-lead');
    }
  } else {
    const firstDanger = roots.findIndex(({ search }) => finite(search) && search.score <= -100);
    pick(firstDanger - 1, 'before-first-reported-danger');
    pick(firstDanger - 3, 'earlier-than-first-reported-danger');
    let maxDrop = 0;
    let turn = -1;
    for (let i = 0; i + 1 < roots.length; i++) {
      const a = roots[i].search;
      const b = roots[i + 1].search;
      if (!finite(a) || !finite(b) || a.score < -350) continue;
      if (a.score - b.score > maxDrop) {
        maxDrop = a.score - b.score;
        turn = i;
      }
    }
    pick(turn, 'largest-drop-from-a-contested-position');
  }
  for (const [index, kind] of picks) {
    const { search, ply } = roots[index];
    fixtures.push({
      gameId: g.id, outcome: g.outcome, kind, termination: g.termination,
      opening: g.opening, moves: g.trace.slice(0, ply).map(move => move.move).join(' '),
      played: search.move, selfScore: search.score, nextSelfScore: roots[index + 1]?.search.score,
      ms: search.ms, depth: search.fullRootDepth
    });
  }
}
assert.ok(fixtures.length >= 40);
fs.mkdirSync(out, { recursive: true });
const groups = new Map();
for (const f of fixtures) {
  const group = groups.get(f.opening) ?? [];
  group.push(f);
  groups.set(f.opening, group);
}
const shards = Array.from({ length: 4 }, () => []);
for (const [i, group] of [...groups.values()].entries()) shards[i % shards.length].push(...group);
for (const [i, shard] of shards.entries()) {
  assert.ok(shard.some(f => f.outcome === 'draw') && shard.some(f => f.outcome === 'loss'));
  fs.writeFileSync(path.join(out, 'fixtures-' + i + '.json'), JSON.stringify({ sourceRun: 48809522813, fixtures: shard }, null, 2));
}
console.log(JSON.stringify({
  games: games.length, drawGames: new Set(fixtures.filter(f => f.outcome === 'draw').map(f => f.gameId)).size,
  lossGames: new Set(fixtures.filter(f => f.outcome === 'loss').map(f => f.gameId)).size,
  positions: fixtures.length, shards: shards.map(s => s.length), sourceRun: 48809522813
}));
