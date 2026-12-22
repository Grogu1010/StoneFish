// Raw-file fallback for static-only hosting. The Express server serves the
// same dependencies in one response, avoiding worker import network failures.
if (!globalThis.__stonefishBundledWorker) {
  const suffix = self.location && self.location.search ? self.location.search : '';
  const assets = ["StonefishChess.js","models/v1.js","models/v2.js","models/v3.js","models/v4.js","models/v4_5.js","models/v5.js","models/v5_pro.js","models/v5_5.js","models/v6.js","models/v6_1.js","ARMX/ARMX-preview.js","ARMX/ARMX.js","ARMX/ARMX_1_1.js","ARMX/ARMX_1_5.js","ARMX/ARMX_1_5_Ultra.js","models/v6_2.js","models/v6_2_zero.js","models/v6_3.js","models/v6_4.js","models/v6_5.js","models/v6_6.js","models/v6_7.js","models/v6_7_reserve.js","models/v6_7_forge.js","models/v6_7_compass.js","models/v6_7_pulse.js","models/dev/closeproof.js","models/dev/packed-v4.js"];
  for (const asset of assets) importScripts('./'+asset+suffix);
}
// END WORKER IMPORTS

const workerModels = {
  v1: getStonefishMove,
  v2: getStonefishV2Move,
  v3: getStonefishV3Move,
  v4: getStonefishV4Move,
  v45: getStonefishV45Move,
  v5: getStonefishV5Move,
  v5pro: getStonefishV5ProMove,
  v55: getStonefishV55Move,
  v55artemis: getStonefishV55ArtemisMove,
  v6: getStonefishV6Move,
  v61: getStonefishV61Move,
  v62: getStonefishV62Move,
  v62zero: getStonefishV62ZeroMove,
  v63: getStonefishV63Move,
  v64: getStonefishV64Move,
  v65: getStonefishV65Move,
  v66: getStonefishV66Move,
  v67: getStonefishV67Move,
  v67reserve: getStonefishV67ReserveMove,
  v67forge: getStonefishV67ForgeMove,
  v67compass: getStonefishV67CompassMove,
  v67pulse: getStonefishV67PulseMove,
  devcloseproof: globalThis.StonefishDevCloseProof.getStonefishV65Move,
  devpackedv4: globalThis.StonefishDevPackedV4.getStonefishV65Move
};

function seededRandom(seed) {
  let x = seed >>> 0;
  return function random() {
    x += 0x6D2B79F5;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function withSeed(seed, fn) {
  const old = Math.random;
  Math.random = seededRandom(seed);
  try { return fn(); } finally { Math.random = old; }
}

// Match the CI benchmark's varied-opening generator. Each opening index is used
// for a color-swapped pair, so both engines see the exact same starting history
// from opposite colors instead of replaying one deterministic initial-position game.
function applyVariedOpening(game, openingIndex = 0) {
  const index = Math.max(0, Number(openingIndex) || 0);
  const plies = 10;
  const pick = seededRandom((0xA551000 + index * 977) >>> 0);

  withSeed((0xB771000 + index * 131) >>> 0, () => {
    for (let ply = 0; ply < plies && !game.game_over(); ply += 1) {
      const scored = stonefishV5ScoreAllMoves(game);
      if (!scored.length) break;
      const width = Math.min(4, scored.length);
      const r = pick();
      const rank = Math.min(width - 1, r < 0.48 ? 0 : r < 0.76 ? 1 : r < 0.93 ? 2 : 3);
      const entry = scored[rank];
      if (!entry || !entry.raw) break;
      game._applyRaw(entry.raw, true);
    }
  });
  game.armxObservationStartPly = game.historyStack.length;
}

function commitChosenMove(game, move) {
  if (move && move._raw) {
    game._applyRaw(move._raw, true);
    return;
  }

  const played = game.move({
    from: move.from,
    to: move.to,
    promotion: move.promotion || 'q'
  });
  if (!played) throw new Error(`Engine returned illegal move: ${move.from}-${move.to}`);
}

function cheapDrawReached(game) {
  if (game.halfmove >= 100) return true;
  if (game._insufficientMaterial()) return true;
  return (game.positionCounts.get(game.fastPositionKey()) || 0) >= 3;
}

async function playTestGame(whiteModelKey, blackModelKey, maxPlies = Infinity, openingIndex = 0, onProgress = null) {
  const game = new Chess();
  // Each independent game starts with clean search state. The three v6.5
  // binaries own separate instances and caches; no prior-game warmup.
  if ([whiteModelKey,blackModelKey].includes('v66')) stonefishV66ResetSearch();
  if ([whiteModelKey,blackModelKey].includes('v67reserve')) stonefishV67ReserveResetSearch();
  if ([whiteModelKey,blackModelKey].includes('v67forge')) stonefishV67ForgeResetSearch();
  if ([whiteModelKey,blackModelKey].includes('v67compass')) stonefishV67CompassResetSearch();
  if ([whiteModelKey,blackModelKey].includes('v67pulse')) stonefishV67PulseResetSearch();
  if ([whiteModelKey,blackModelKey].includes('v67')) stonefishV67ResetSearch();
  if ([whiteModelKey,blackModelKey].includes('v65')) stonefishV65ResetSearch();
  if ([whiteModelKey,blackModelKey].includes('devcloseproof')) globalThis.StonefishDevCloseProof.stonefishV65ResetSearch();
  if ([whiteModelKey,blackModelKey].includes('devpackedv4')) globalThis.StonefishDevPackedV4.stonefishV65ResetSearch();
  applyVariedOpening(game, openingIndex);
  let plies = game.historyStack.length;
  const nativeKernelAvailable = typeof SF55C_KERNEL !== 'undefined' && !!SF55C_KERNEL;
  const metrics = {
    [whiteModelKey]: { moves: 0, thinkMs: 0, nativeKernelAvailable, compiledMoves: 0, fallbackMoves: 0 },
    [blackModelKey]: { moves: 0, thinkMs: 0, nativeKernelAvailable, compiledMoves: 0, fallbackMoves: 0 }
  };

  // Match CI exactly after the mirrored opening: both color-swapped games for
  // an opening index start from the same deterministic random stream. This
  // makes v5.5's randomized opening-book/tie behavior reproducible regardless
  // of worker scheduling.
  const oldRandom = Math.random;
  Math.random = seededRandom((0xC550000 + openingIndex * 977) >>> 0);
  try {
    while (plies < maxPlies) {
    const modelKey = game.turn() === 'w' ? whiteModelKey : blackModelKey;
    const getMove = workerModels[modelKey];
    if (!getMove) throw new Error(`Unknown model: ${modelKey}`);

    const started = performance.now();
    const move = await getMove(game);
    const elapsed = performance.now() - started;
    if (!move) {
      const raw = game.in_check() ? (game.turn() === 'w' ? 'black' : 'white') : 'draw';
      return {
        outcome: raw,
        metrics,
        plies,
        openingIndex
      };
    }

    metrics[modelKey].moves += 1;
    metrics[modelKey].thinkMs += elapsed;
    if (modelKey === 'v55' || modelKey === 'v55artemis') {
      const compiled = !!(globalThis.SF55C_LAST && globalThis.SF55C_LAST.refutationGuard
        && globalThis.SF55C_LAST.refutationGuard.compiledSearch);
      if (compiled) metrics[modelKey].compiledMoves += 1;
      else metrics[modelKey].fallbackMoves += 1;
    }
    commitChosenMove(game, move);
    plies += 1;
    if (onProgress) onProgress(metrics);
    if (game.in_checkmate()) return { outcome: game.side === 1 ? 'black' : 'white', metrics, plies, openingIndex };
    if (cheapDrawReached(game)) return { outcome: 'draw', metrics, plies, openingIndex };
  }

    return { outcome: 'draw', metrics, plies, openingIndex };
  } finally {
    Math.random = oldRandom;
  }
}

let matchQueue = Promise.resolve();
self.onmessage = event => {
  matchQueue = matchQueue.then(() => runMatch(event.data));
};

async function runMatch(data) {
  const { jobId, whiteModelKey, blackModelKey, maxPlies, openingIndex, liveProgress } = data;

  try {
    const result = await playTestGame(
      whiteModelKey,
      blackModelKey,
      maxPlies ?? Infinity,
      Number.isFinite(Number(openingIndex)) ? Number(openingIndex) : 0,
      liveProgress ? metrics => self.postMessage({ jobId, progress: metrics }) : null
    );
    self.postMessage({ jobId, result });
  } catch (error) {
    const msg = error instanceof Error
      ? (error.stack && error.stack.includes(error.message) ? error.stack : `${error.message}${error.stack ? `\n${error.stack}` : ''}`)
      : String(error);
    self.postMessage({
      jobId,
      error: msg
    });
  }
}
