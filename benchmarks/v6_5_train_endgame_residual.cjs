'use strict';

// Offline training for a bounded correction in endgames where both sides
// retain material. Only newly generated teacher positions are used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const [input, output] = process.argv.slice(2);
assert.ok(input && output);
const hidden = 12;
const cap = 150;
const scale = 256;
const phaseWeight = [0, 1, 1, 2, 4, 0];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function features(row) {
  const [board, turn] = row.fen.split(' ');
  const armies = Array.from({ length: 2 }, () => Array.from({ length: 6 }, () => []));
  let square = 56;
  let phase = 0;
  for (const char of board) {
    if (char === '/') { square -= 16; continue; }
    if (char >= '1' && char <= '8') { square += Number(char); continue; }
    const type = 'pnbrqk'.indexOf(char.toLowerCase());
    const friendly = (char === char.toUpperCase()) === (turn === 'w');
    assert.ok(type >= 0 && square >= 0 && square < 64);
    armies[Number(!friendly)][type].push(turn === 'b' ? square ^ 56 : square);
    phase += phaseWeight[type];
    square++;
  }
  assert.equal(square, 8);
  assert.ok(phase <= 6 && armies.every(a => a[5].length === 1 && a.slice(0, 5).some(p => p.length)));
  const [own, opp] = armies;
  const distance = (a, b) => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
  const center = k => (Math.abs((k & 7) - 3.5) + Math.abs((k >> 3) - 3.5)) / 7;
  const passers = (pawns, rivals, dir) => pawns.filter(pawn => !rivals.some(other =>
    Math.abs((pawn & 7) - (other & 7)) <= 1 && ((other >> 3) - (pawn >> 3)) * dir > 0));
  const mine = passers(own[0], opp[0], 1);
  const theirs = passers(opp[0], own[0], -1);
  const rank = (list, mirror) => Math.max(0, ...list.map(sq => (sq ^ mirror) >> 3)) / 7;
  const nearest = (king, pawns) => Math.min(7, ...pawns.map(pawn => distance(king, pawn))) / 7;
  const extent = a => a.length > 1 ? (Math.max(...a.map(s => s & 7)) - Math.min(...a.map(s => s & 7))) / 7 : 0;
  const bishopColor = sq => ((sq & 7) + (sq >> 3)) & 1;
  const oppositeBishops = own[2].length === 1 && opp[2].length === 1
    && bishopColor(own[2][0]) !== bishopColor(opp[2][0]);
  const raw = clamp(row.raw / 400, -3, 3);
  return [raw, phase / 6, raw * phase / 6, raw * Number(oppositeBishops),
    ...own.slice(0, 5).map((p, i) => (p.length - opp[i].length) / (i === 0 ? 4 : 2)),
    own[0].length / 8, opp[0].length / 8, (mine.length - theirs.length) / 4,
    rank(mine, 0), rank(theirs, 56), extent(own[0]), extent(opp[0]),
    center(own[5][0]), center(opp[5][0]), distance(own[5][0], opp[5][0]) / 7,
    nearest(own[5][0], mine), nearest(opp[5][0], mine),
    nearest(opp[5][0], theirs), nearest(own[5][0], theirs)];
}

const files = fs.readdirSync(input).filter(name => /^teacher-\d+\.json$/.test(name)).sort();
assert.equal(files.length, 8);
const shards = files.map(name => JSON.parse(fs.readFileSync(path.join(input, name), 'utf8')));
assert.deepEqual(shards.map(s => s.shard), [0, 1, 2, 3, 4, 5, 6, 7]);
const key = row => row.fen.split(' ').slice(0, 4).join(' ');
const seen = new Set();
const held = shards.slice(4).flatMap(shard => shard.rows);
const heldKeys = new Set(held.map(key));
const heldGroups = new Set(held.map(r => r.group));
function collect(rows) {
  return rows.flatMap(r => {
    const k = key(r);
    if (seen.has(k)) return [];
    seen.add(k);
    assert.ok(Number.isFinite(r.raw) && Number.isFinite(r.target));
    return [{ ...r, features: features(r) }];
  });
}
const train = collect(shards.slice(0, 4).flatMap(s => s.rows)
  .filter(r => !heldKeys.has(key(r)) && !heldGroups.has(r.group)));
const validation = collect(held);
const trainGroups = new Set(train.map(r => r.group));
const validationGroups = new Set(validation.map(r => r.group));
assert.ok(train.length >= 200 && validation.length >= 100 && trainGroups.size >= 20 && validationGroups.size >= 10,
  JSON.stringify({ train: train.length, validation: validation.length, trainGroups: trainGroups.size,
    validationGroups: validationGroups.size }));
const width = train[0].features.length;
const bias = width * hidden;
const head = bias + hidden;
const finalBias = head + hidden;
const weights = new Float64Array(finalBias + 1);
const activations = new Float64Array(hidden);
const grad = new Float64Array(weights.length);
const firstMoment = new Float64Array(weights.length);
const secondMoment = new Float64Array(weights.length);
let seed = 0x857298ad;
function random() {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
  return (seed >>> 0) / 4294967296;
}
for (let i = 0; i < weights.length; i++) weights[i] = (random() - 0.5) * 0.2;
function residual(row, values) {
  let sum = values[finalBias];
  for (let h = 0; h < hidden; h++) {
    let node = values[bias + h];
    for (let j = 0; j < width; j++) node += values[h * width + j] * row.features[j];
    activations[h] = Math.tanh(node);
    sum += activations[h] * values[head + h];
  }
  return Math.tanh(sum);
}

const order = train.map((_, i) => i);
let update = 0;
for (let epoch = 0; epoch < 24; epoch++) {
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let start = 0; start < order.length; start += 64) {
    const count = Math.min(64, order.length - start);
    grad.fill(0);
    for (let n = 0; n < count; n++) {
      const row = train[order[start + n]];
      const z = residual(row, weights);
      const slope = clamp((row.raw + cap * z - row.target) / 100, -1.5, 1.5) * (1 - z * z);
      grad[finalBias] += slope;
      for (let h = 0; h < hidden; h++) {
        const active = activations[h];
        grad[head + h] += slope * active;
        const delta = slope * weights[head + h] * (1 - active * active);
        grad[bias + h] += delta;
        for (let j = 0; j < width; j++) grad[h * width + j] += delta * row.features[j];
      }
    }
    update++;
    const step = 0.002 * (1 - epoch / 48) * Math.sqrt(1 - 0.999 ** update) / (1 - 0.9 ** update);
    for (let i = 0; i < weights.length; i++) {
      const g = grad[i] / count + 0.004 * weights[i];
      firstMoment[i] = 0.9 * firstMoment[i] + 0.1 * g;
      secondMoment[i] = 0.999 * secondMoment[i] + 0.001 * g * g;
      weights[i] = clamp(weights[i] - step * firstMoment[i] / (Math.sqrt(secondMoment[i]) + 1e-8), -3, 3);
    }
  }
}
const quantized = Array.from(weights, x => Math.round(x * scale));
const integerWeights = Float64Array.from(quantized, x => x / scale);
const predict = (r, w) => r.raw + Math.round(cap * residual(r, w));
const raw = r => r.raw;
const ratio = clamp(train.reduce((a, r) => a + r.raw * r.target, 0)
  / Math.max(1, train.reduce((a, r) => a + r.raw * r.raw, 0)), 0, 1.5);
const shrink = r => r.raw + clamp(r.raw * (ratio - 1), -cap, cap);
const neural = r => predict(r, integerWeights);
function metrics(rows, evaluate) {
  let abs = 0, squared = 0, direction = 0;
  for (const r of rows) {
    const score = evaluate(r);
    const error = score - r.target;
    abs += Math.abs(error);
    squared += error * error;
    direction += Number(Math.sign(score) === Math.sign(r.target));
  }
  return { mae: abs / rows.length, rmse: Math.sqrt(squared / rows.length), sign: direction / rows.length };
}
const baseline = metrics(validation, raw);
const scaled = metrics(validation, shrink);
const candidate = metrics(validation, neural);
const quantError = Math.max(...validation.map(r => Math.abs(neural(r) - predict(r, weights))));
const groupErrors = new Map();
for (const r of validation) {
  const g = groupErrors.get(r.group) ?? [0, 0];
  g[0] += Math.abs(raw(r) - r.target);
  g[1] += Math.abs(neural(r) - r.target);
  groupErrors.set(r.group, g);
}
const improvedGroups = [...groupErrors.values()].filter(([before, after]) => after < before).length;
const gate = candidate.mae <= baseline.mae * 0.95 && candidate.mae < scaled.mae
  && candidate.rmse <= Math.min(baseline.rmse, scaled.rmse)
  && candidate.sign >= baseline.sign - 0.01 && quantError <= 5
  && improvedGroups >= validationGroups.size * 0.6;
const report = { train: train.length, validation: validation.length, trainGroups: trainGroups.size,
  validationGroups: validationGroups.size, baseline, scaled, candidate, quantError, improvedGroups, gate };
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, 'summary.json'), JSON.stringify(report, null, 2));
fs.writeFileSync(path.join(output, 'network.json'), JSON.stringify({
  format: 'stonefish-endgame-context-residual-v1', width, hidden, scale, cap, weights: quantized, gate
}));
console.log(JSON.stringify(report));
