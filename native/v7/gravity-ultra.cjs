'use strict';
// Gravity Ultra I. This module sees only the current legal choices and a short
// history of our own searches. No opening index, position book or opponent eval.
const mean3 = xs => (xs.at(-1) + xs.at(-2) + xs.at(-3)) / 3;

function observe(previous, score, quiet, repeat) {
  // Forced turns report a static eval. The caller breaks continuity there.
  if (!Number.isFinite(score) || Math.abs(score) >= 29000) return { state: null };
  const scores = [...(previous?.scores || []).slice(-5), score];
  const run = quiet ? (previous?.run || 0) + 1 : 0;
  const history = previous?.means || [];
  const state = {scores, run, means: history};
  if (scores.length < 3) return {state};
  const average = mean3(scores);
  state.means = [...history.slice(-11), average];
  const loop = repeat && average <= 90;
  const passive = run >= 6 && average <= -500;
  // Don't wait for a five-pawn deficit if this quiet sequence has already
  // lost a pawn of evaluation and both of the last two changes are negative.
  const drift = run >= 6 && average < 0 && Math.max(...scores) - score >= 100 &&
    scores.at(-3) > scores.at(-2) && scores.at(-2) > score;
  // Catch a collapse earlier than the sixth quiet move. Limit comparisons
  // to recent play so an old advantage can't justify risk indefinitely.
  const peak = Math.max(...history);
  const drop = Math.max(...history.slice(-5)) - average;
  const fading = quiet && average <= 150 &&
    (drop >= 120 || (peak >= 100 && peak - average >= 100));
  const reason = loop ? 'repeat' : passive ? 'passive' : drift ? 'drift' :
    quiet && average <= -650 ? 'deficit' : fading ? 'decline' : null;
  return {state, reason, average, loop, passive};
}

function repeated(game, raw) {
  if (game.halfmove < 3 || raw.captured || raw.piece === 1) return false;
  game._applyRaw(raw, false);
  try { return game.positionCounts.has(game.fastPositionKey()); }
  finally { game._undoRaw(); }
}

// Price practical chances only AFTER a full search. An extra check is less
// useful if it also lets the opponent force the game back into a draw.
function initiative(row) {
  const {check, m, reply, v} = row.plan;
  return 10 * Number(check) + 5 * Number(!!m.promotion) +
    5 * Number(!!v[138] || !!v[149]) + 4 * Number(!!v[142]) +
    3 * Number(m.piece === 1) + 3 * Number(!!m.captured) +
    4 * row.utility - 3 * Math.min(4, reply.checks) -
    2 * Math.min(4, reply.threats) - Math.min(50, reply.count) / 4;
}

function challenge({rows, roots, best, score, depth, probe, cycle, reason}) {
  const original = roots.indexOf(best);
  if (original < 0) throw Error('Missing Gravity principal move');
  const candidates = [];
  for (const row of rows) {
    if (row.word === best || row.plan.draw) continue;
    const risk = cycle(row.plan.m);
    if (!risk.fresh || risk.risk) continue;
    const index = roots.indexOf(row.word);
    if (index < 0) throw Error('Missing Gravity rival');
    candidates.push({index, row, activity: initiative(row)});
  }
  const info = {reason, original:best, score, depth, fresh:candidates.length,
    screened:0, verified:0, changed:false};
  if (!candidates.length) return info;
  // evalCandidate takes reply depth. The extra ply tests the full line at
  // one ply beyond the root that selected Gravity's move.
  const lead = probe(original, depth, -32000, 32000);
  info.lead = lead;
  if (Math.abs(lead) >= 29000) return info;
  const margin = lead <= -450 ? 65 : lead <= -150 ? 35 : 18;
  const floor = lead - margin;
  // On a sustained slide narrow alpha bounds can miss a late recovery.
  // Widen the search window, never the final score margin.
  const searchFloor = reason === 'drift' ? lead - 180 : floor;
  // Don't lose by force to avoid a repetition. Scout every fresh option,
  // then re-search passing bounds at the same depth as the incumbent.
  candidates.sort((a,b) => a.index - b.index);
  const survivors = [];
  let top = searchFloor;
  for (const c of candidates) {
    const limit = Math.max(searchFloor, top - 24);
    info.screened++;
    if (probe(c.index, depth - 2, limit - 1, limit) < limit) continue;
    const value = probe(c.index, depth, limit - 1, 32000);
    info.verified++;
    if (value < limit || value <= -29000) continue;
    const merit = value + Math.max(-12, Math.min(12, c.activity));
    survivors.push({row:c.row, merit, value});
    top = Math.max(top, value);
  }
  // Prefer a check, capture or promotion that actually ends the quiet
  // sequence. If none is competitive, choose a fresh plan within the band.
  const short = survivors.filter(s=>s.value>=floor && s.value>=top-24);
  const active = short.filter(s=>!s.row.plan.quiet);
  const pool = reason!=='repeat' && active.length ? active : short;
  const pick = pool.sort((a,b)=>b.merit-a.merit)[0];
  if (pick) Object.assign(info,{changed:true, word:pick.row.word, value:pick.value,
    quiet:pick.row.plan.quiet});
  return info;
}

function review({prior, game, rows, roots, best, score, depth, probe, cycle, memory, nodes}) {
  const current = rows.find(r => r.word === best);
  if (!current) throw Error('Missing Gravity plan');
  const signal = observe(prior, score, current.plan.quiet, repeated(game, current.plan.m));
  if (!signal.reason || depth < 4) return {state:signal.state};
  const before = nodes();
  // Keep speculative TT bounds, correction history and root ordering out
  // of the next ordinary search. Node counters are native globals.
  const saved = memory.slice();
  let info;
  try {
    info = challenge({rows, roots, best, score, depth, probe, cycle, reason:signal.reason});
  } finally {
    memory.set(saved);
  }
  info.nodes = nodes() - before;
  info.average = signal.average;
  // Carry forward the played choice, never the hypothetical one. A quiet
  // replacement still counts as quiet, so it can't hide a persistent slide.
  const state = info.changed ? observe(prior,info.value,info.quiet,false).state : signal.state;
  return {state, info};
}
module.exports = {observe, repeated, review, challenge};
