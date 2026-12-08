'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { games } = require('./v6_2_zero_100.cjs');

const reference = '34861a7512ed7b9aeb5666c494bdc22c0ceeded9';
const files = ['StonefishChess.js', 'ARMX/ARMX-preview.js', 'ARMX/ARMX.js',
  'ARMX/ARMX_1_1.js', 'ARMX/ARMX_1_5.js', 'ARMX/ARMX_1_5_Ultra.js',
  'models/v6_2.js', 'models/v6_2_zero.js', 'models/v6_3.js'];
const suite = games.filter(({ id }) => (id - 1) % 10 < 2);

function load(original, clock) {
  const ctx = vm.createContext({ performance: clock });
  for (const path of files) {
    const source = original ? execFileSync('git', ['show', reference + ':' + path], { encoding: 'utf8' })
      : fs.readFileSync(path, 'utf8');
    vm.runInContext(source, ctx, { filename: path });
  }
  return ctx;
}

function play({ id, opening, zeroSide }) {
  const ticks = [];
  let pos = 0;
  const original = load(true, { now() {
    const t = performance.now();
    ticks.push(t);
    return t;
  } });
  const candidate = load(false, { now() {
    assert.ok(pos < ticks.length, 'Candidate requested an extra clock reading');
    return ticks[pos++];
  } });
  const live = load(false, performance);
  const zero = load(true, performance);
  const game = vm.runInContext('new Chess()', zero);
  for (const move of opening.split(' ')) {
    assert.ok(game.move({ from: move.slice(0, 2), to: move.slice(2) }));
  }
  let replayMs = 0, liveDifferences = 0, firstDifference = null;
  let candidateMs = 0, zeroMs = 0, referenceMs = 0, checked = 0, plies = 0;
  while (!game.game_over()) {
    assert.ok(plies++ < 600, 'Game did not finish');
    let move;
    if (game.side === zeroSide) {
      const start = performance.now();
      move = zero.getStonefishV62ZeroMove(game);
      zeroMs += performance.now() - start;
    } else {
      ticks.length = 0;
      pos = 0;
      const start = performance.now();
      const expected = original.getStonefishV63Move(game);
      referenceMs += performance.now() - start;
      const beforeReplay = performance.now();
      move = candidate.getStonefishV63Move(game);
      replayMs += performance.now() - beforeReplay;
      assert.equal(JSON.stringify(move), JSON.stringify(expected), 'Move mismatch at ' + game.fen());
      assert.equal(pos, ticks.length);
      assert.equal(JSON.stringify(candidate.SF63_LAST_SEARCH), JSON.stringify(original.SF63_LAST_SEARCH),
        'Search mismatch at ' + game.fen());
      checked++;
      const liveStart = performance.now();
      const ending = live.stonefishZeroEndings.inspectMaterial(game).endgame;
      move = live.getStonefishV63Move(game, { timeMs: (ending ? 3600 : 4900) * 0.9 });
      candidateMs += performance.now() - liveStart;
      if (JSON.stringify(move) !== JSON.stringify(expected)) {
        liveDifferences++;
        firstDifference ??= { fen: game.fen(), move, expected };
      }
    }
    assert.ok(game.move(move));
  }
  const result = { id, plies, checked, liveDifferences, firstDifference, candidateMs, zeroMs, referenceMs, replayMs };
  fs.writeFileSync('game-' + id + '.json', JSON.stringify(result));
  console.log(result);
}

if (process.argv[2] === '--summary') {
  const rows = suite.map(({ id }) => {
    const row = JSON.parse(fs.readFileSync('game-' + id + '.json'));
    assert.equal(row.id, id);
    return row;
  });
  const sum = key => rows.reduce((n, row) => n + row[key], 0);
  const summary = { games: rows.length, replayIdentical: sum('checked'), liveDifferences: sum('liveDifferences'), replaySeconds: sum('replayMs') / 1000, v63Seconds: sum('candidateMs') / 1000,
    zeroSeconds: sum('zeroMs') / 1000, originalSeconds: sum('referenceMs') / 1000 };
  console.log(summary);
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '\n```json\n' + JSON.stringify(summary, null, 2) + '\n```\n');
  assert.equal(summary.liveDifferences, 0, 'Shorter live clock changed moves');
  assert.ok(summary.v63Seconds < summary.zeroSeconds, 'v6.3 took longer than Zero');
} else {
  const game = suite.find(g => g.id === Number(process.argv[2]));
  assert.ok(game);
  play(game);
}
