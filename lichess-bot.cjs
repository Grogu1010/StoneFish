#!/usr/bin/env node
// StoneFish <-> Lichess Bot API bridge.
// Requires Node.js 18+ and a Lichess BOT account token with bot:play.

'use strict';

// On some Windows/Node setups, Node's automatic IPv4/IPv6 family selection can
// time out even when curl/browser networking works. Disable it when supported.
try {
  require('node:net').setDefaultAutoSelectFamily(false);
} catch (_) {
  // Older Node versions may not expose this API. The bot can still be launched
  // with: node --no-network-family-autoselection lichess-bot.cjs
}

const StonefishAPI = require('./stonefish-node.cjs');

const BASE = 'https://lichess.org';
const TOKEN = process.env.LICHESS_TOKEN;
const MODEL = (process.env.STONEFISH_MODEL || 'v62').toLowerCase();

const RATED_ONLY = /^(1|true|yes)$/i.test(process.env.RATED_ONLY || 'false');
const MIN_INITIAL_SECONDS = Number(process.env.MIN_INITIAL_SECONDS || 0);
const MIN_INCREMENT_SECONDS = Number(process.env.MIN_INCREMENT_SECONDS || 0);
const MAX_CONCURRENT_GAMES = Math.max(1, Number(process.env.MAX_CONCURRENT_GAMES || 1));

// Auto-matchmaking is ON by default. StoneFish rotates through rated Standard
// Bullet, Blitz, and Rapid games so it can establish all three Lichess ratings.
// Set AUTO_MATCH=false if you only want to accept incoming challenges.
const AUTO_MATCH = !/^(0|false|no)$/i.test(process.env.AUTO_MATCH || 'true');
const AUTO_CHALLENGE_TIMEOUT_MS = Number(process.env.AUTO_CHALLENGE_TIMEOUT_MS || 20_000);
const AUTO_MATCH_RETRY_MS = Number(process.env.AUTO_MATCH_RETRY_MS || 12_000);

// Human auto-challenges are ON by default. We discover public human accounts
// through Lichess TV's official API, keep them in a pool, then use the official
// real-time status API to prefer people who are online and not currently playing.
// Set AUTO_HUMAN_MATCH=false to disable this without disabling bot matchmaking.
const AUTO_HUMAN_MATCH = !/^(0|false|no)$/i.test(process.env.AUTO_HUMAN_MATCH || 'false');
const AUTO_HUMAN_RATED = /^(1|true|yes)$/i.test(process.env.AUTO_HUMAN_RATED || 'false');
const AUTO_HUMAN_COOLDOWN_MS = Number(process.env.AUTO_HUMAN_COOLDOWN_MS || 6 * 60 * 60_000);
const HUMAN_POOL_REFRESH_MS = Number(process.env.HUMAN_POOL_REFRESH_MS || 60_000);
const HUMAN_STATUS_BATCH = Math.max(1, Math.min(100, Number(process.env.HUMAN_STATUS_BATCH || 40)));
const HUMAN_TIME_CONTROL = { name: 'Blitz', limit: 180, increment: 2 };

// Matchmaking activity heuristic. Lichess does not expose the hidden daily
// bot-vs-bot counter before a challenge, so we sample recent public game
// activity and prefer less-active bots. This is only a bias, not a guarantee.
const AUTO_ACTIVITY_LOOKBACK_MS = Number(process.env.AUTO_ACTIVITY_LOOKBACK_MS || 24 * 60 * 60_000);
const AUTO_ACTIVITY_CACHE_MS = Number(process.env.AUTO_ACTIVITY_CACHE_MS || 15 * 60_000);
const AUTO_ACTIVITY_SAMPLE_SIZE = Math.max(1, Number(process.env.AUTO_ACTIVITY_SAMPLE_SIZE || 4));
const AUTO_ACTIVITY_MAX_GAMES = Math.max(1, Number(process.env.AUTO_ACTIVITY_MAX_GAMES || 100));

// This does NOT terminate a long game. It only logs a warning if a game stream
// has produced no events for a long time. Lichess's clocks still decide the game.
// Each live game keeps its own StoneFish game object and ARMX state.
const GAME_INACTIVITY_WARNING_MS = Number(process.env.GAME_INACTIVITY_WARNING_MS || 15 * 60_000);

const AUTO_TIME_CONTROLS = [
  { name: 'Bullet', limit: 60, increment: 0 },
  { name: 'Blitz', limit: 180, increment: 2 },
  { name: 'Rapid', limit: 600, increment: 0 }
];

let autoTimeControlIndex = 0;
let autoTargetKind = AUTO_HUMAN_MATCH ? 'human' : 'bot';

if (!TOKEN) {
  console.error('Missing LICHESS_TOKEN. Set it in your environment before starting the bot.');
  process.exit(1);
}

if (!StonefishAPI.listModels().some(model => model.id === MODEL)) {
  console.error(`Unknown STONEFISH_MODEL "${MODEL}". Available: ${StonefishAPI.listModels().map(m => m.id).join(', ')}`);
  process.exit(1);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let postChain = Promise.resolve();
const runningGames = new Set();
const fs = require('node:fs');
const path = require('node:path');
const history = new Map();
const rematches = [];
let historyFile;
function loadHistory(username) {
  historyFile = path.join(require('node:os').homedir(), '.stonefish-' + username.toLowerCase() + '.json');
  try {
    const saved = JSON.parse(fs.readFileSync(historyFile, 'utf8'));
    for (const [id, record] of saved.players) history.set(id, record);
    outgoingChallengesPausedUntil = Number(saved.pause) || 0;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.warn('Cannot load matchmaking history:', error.message);
      historyFile = null;
    }
  }
}
function saveHistory() {
  if (!historyFile) return;
  try {
    const tmp = historyFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({players:[...history], pause:outgoingChallengesPausedUntil}), {mode:0o600});
    fs.renameSync(tmp, historyFile);
  } catch (error) { console.warn('Cannot save matchmaking history:', error.message); }
}
function profile(name) {
  const id = name.toLowerCase();
  if (!history.has(id)) history.set(id, {until:0, modes:{}, misses:0});
  return history.get(id);
}
function recordOutcome(pending, outcome) {
  if (pending?.kind !== 'bot' || pending.resolved) return;
  pending.resolved = true;
  const p = profile(pending.username);
  const stats = p.modes[pending.clock] ||= {accepted:0, declined:0, timeout:0};
  stats[outcome]++;
  p.misses = outcome === 'accepted' ? 0 : p.misses + 1;
  p.until = Date.now() + Math.min(720, 30 * 2 ** Math.max(0,p.misses-1)) * 60000;
  saveHistory();
}
const clockKey = tc => tc.limit + '+' + tc.increment;
let refreshRatings = false;
const recentActivityCache = new Map();
const knownHumans = new Map();
const recentHumanTargets = new Map();
let humanPoolRefreshedAt = 0;

let pendingOutgoingChallenge = null;
const outgoingChallengeIds = new Set();
const pendingIncomingChallenges = new Set();
let accountInfo = null;
let apiCooldownUntil = 0;

function startApiCooldown(ms = 60_000) {
  apiCooldownUntil = Math.max(apiCooldownUntil, Date.now() + ms);
}

async function waitForApiCooldown() {
  while (apiCooldownUntil > Date.now()) await sleep(apiCooldownUntil - Date.now());
}

function occupiedGameSlots() {
  return runningGames.size + pendingIncomingChallenges.size + (pendingOutgoingChallenge ? 1 : 0);
}

function hasGameCapacity() {
  return occupiedGameSlots() < MAX_CONCURRENT_GAMES;
}

function authHeaders(extra = {}) {
  return { Authorization: `Bearer ${TOKEN}`, 'User-Agent': 'StoneFish/1.0 (https://github.com/Grogu1010/StoneFish)', ...extra };
}

let diagnosticRequestCount = 0;
let requestChain = Promise.resolve();
let outgoingChallengesPausedUntil = 0;
async function diagnosticFetch(url, options = {}) {
  const task = () => performRequest(url, options);
  const result = requestChain.then(task, task);
  requestChain = result.catch(() => {});
  return result;
}
async function performRequest(url, options) {
  await waitForApiCooldown();
  const number = ++diagnosticRequestCount;
  const method = options.method || 'GET';
  const endpoint = new URL(url).pathname;
  const response = await fetch(url, options);
  // Keep long-lived event streams open; consume finite responses before the next request.
  if (response.status === 429) {
    const retry = response.headers.get('retry-after');
    const delay = retry === null ? 0 : /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
    startApiCooldown(Math.max(60_000, Number.isFinite(delay) ? delay : 0));
    if (method === 'POST' && /^\/api\/challenge\/[^/]+$/.test(endpoint)) {
      outgoingChallengesPausedUntil = Math.max(outgoingChallengesPausedUntil, Date.now() + Math.max(900_000, Number.isFinite(delay) ? delay : 0));
      saveHistory();
      console.warn(`Outgoing matchmaking paused until ${new Date(outgoingChallengesPausedUntil).toISOString()} after challenge rate limit.`);
    }
  }
  if (!response.ok || !/^\/api\/(stream\/event|bot\/game\/stream\/[^/]+)$/.test(endpoint)) {
    const bytes = await response.arrayBuffer();
    // Preserve the original response metadata and body for existing callers.
    Object.defineProperty(response, 'text', { value: async () => new TextDecoder().decode(bytes) });
    Object.defineProperty(response, 'json', { value: async () => JSON.parse(new TextDecoder().decode(bytes)) });
    Object.defineProperty(response, 'clone', { value: () => new Response(bytes, {status: response.status, headers: response.headers}) });
  }
  console.log('[API #' + number + '] ' + method + ' ' + endpoint + ' -> ' + response.status);
  if (response.status === 429) {
    const headers = {};
    for (const [name, value] of response.headers) {
      if (/^(retry-after|date|.*rate.?limit.*)$/i.test(name)) headers[name] = value;
    }
    const body = await response.clone().text().catch(() => '(unavailable)');
    const token = process.env.LICHESS_TOKEN;
    const safeBody = token ? body.split(token).join('[REDACTED]') : body;
    console.warn('[API 429] ' + JSON.stringify({ number, method, endpoint, headers, body: safeBody }));
  }
  return response;
}

async function queuedPost(path, body) {
  const task = async () => {
    await waitForApiCooldown();

    let response = await diagnosticFetch(BASE + path, {
      method: 'POST',
      headers: authHeaders(
        body instanceof URLSearchParams
          ? { 'Content-Type': 'application/x-www-form-urlencoded' }
          : {}
      ),
      body
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`${response.status} ${response.statusText}: ${text}`);
    }
    return response;
  };

  const result = postChain.then(task, task);
  postChain = result.catch(() => {});
  return result;
}

async function openStream(path, signal) {
  await waitForApiCooldown();

  const response = await diagnosticFetch(BASE + path, {
    signal, headers: authHeaders({ Accept: 'application/x-ndjson' })
  });
  if (response.status === 429) {
    startApiCooldown(60_000);
    const text = await response.text().catch(() => '');
    const error = new Error(`Failed to open stream ${path}: 429 ${text}`);
    error.rateLimited = true;
    throw error;
  }

  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => '');
    throw new Error(`Failed to open stream ${path}: ${response.status} ${text}`);
  }
  return response.body;
}

async function* ndjson(stream) {
  const reader = stream.getReader();
  // Count blank keepalive lines as activity, even during long thinks.
  let lastByte = Date.now();
  const watchdog = setInterval(() => {
    if (Date.now() - lastByte > 90_000) {
      console.warn('Silent Lichess stream, reconnecting.');
      reader.cancel().catch(() => {});
    }
  }, 15_000);
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      lastByte = Date.now();
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        yield JSON.parse(line);
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) yield JSON.parse(buffer);
  } finally {
    clearInterval(watchdog);
    reader.releaseLock();
  }
}

function challengerName(challenge) {
  return String(
    challenge?.challenger?.id ||
    challenge?.challenger?.name ||
    challenge?.challenger?.username ||
    ''
  ).toLowerCase();
}

function challengeIsOurs(challenge) {
  const me = String(accountInfo?.username || accountInfo?.id || '').toLowerCase();
  return Boolean(me && challengerName(challenge) === me);
}

function challengerIsBot(challenge) {
  return Boolean(
    challenge?.challenger?.title === 'BOT' ||
    challenge?.challenger?.isBot === true
  );
}

function rememberHuman(username, source = 'challenge') {
  const name = String(username || '').trim();
  if (!name) return;
  const key = name.toLowerCase();
  const me = String(accountInfo?.username || accountInfo?.id || '').toLowerCase();
  if (key === me) return;
  knownHumans.set(key, { username: name, source, seenAt: Date.now() });
}

function challengeAllowed(challenge) {
  if (!challenge || challenge.variant?.key !== 'standard') return { ok: false, reason: 'variant' };
  if (RATED_ONLY && !challenge.rated) return { ok: false, reason: 'casual' };

  if (challenge.timeControl?.type === 'clock') {
    const initial = Number(challenge.timeControl.limit || 0);
    const increment = Number(challenge.timeControl.increment || 0);
    if (initial < MIN_INITIAL_SECONDS || increment < MIN_INCREMENT_SECONDS) {
      return { ok: false, reason: 'tooFast' };
    }
  }

  return { ok: true };
}

let sending = null;
let earlyDecline = null;
const finishing = new Map();
const completed = new Set();

async function offer(send) {
  if (!AUTO_MATCH || Date.now() < outgoingChallengesPausedUntil || sending || pendingOutgoingChallenge || !hasGameCapacity()) return false;
  earlyDecline = null;
  sending = send();
  try { return await sending; }
  finally { sending = null; }
}

async function acceptChallenge(challenge) {
  if (!challenge?.id || pendingIncomingChallenges.has(challenge.id) || runningGames.has(challenge.id)) return;
  // Lichess echoes our own outgoing challenge through /api/stream/event.
  // That echo can arrive before the POST response returns, so checking only
  // outgoingChallengeIds is racy. Ignore any challenge whose challenger is us.
  if (
    challengeIsOurs(challenge) ||
    (challenge?.id && outgoingChallengeIds.has(challenge.id))
  ) {
    return;
  }

  if (!challengerIsBot(challenge)) {
    rememberHuman(
      challenge?.challenger?.name ||
      challenge?.challenger?.username ||
      challenge?.challenger?.id,
      'incoming challenge'
    );
  }

  const allowed = challengeAllowed(challenge);
  if (!allowed.ok) {
    console.log(`Declining challenge ${challenge.id}: ${allowed.reason}`);
    await queuedPost(
      `/api/challenge/${challenge.id}/decline`,
      new URLSearchParams({ reason: allowed.reason })
    );
    return;
  }

  if (runningGames.size + pendingIncomingChallenges.size >= MAX_CONCURRENT_GAMES) {
    console.log(`Declining challenge ${challenge.id}: already at ${MAX_CONCURRENT_GAMES} games`);
    await queuedPost(
      `/api/challenge/${challenge.id}/decline`,
      new URLSearchParams({ reason: 'later' })
    );
    return;
  }

  pendingIncomingChallenges.add(challenge.id);
  console.log(
    `Accepting ${challenge.rated ? 'rated' : 'casual'} ${challengerIsBot(challenge) ? 'bot' : 'human'} challenge ${challenge.id} ` +
    `(slots ${runningGames.size + pendingIncomingChallenges.size}/${MAX_CONCURRENT_GAMES})`
  );
  try {
    if (sending) await sending.catch(() => {});
    if (pendingOutgoingChallenge && occupiedGameSlots() > MAX_CONCURRENT_GAMES) {
      if (!await cancelPendingOutgoing('incoming challenge')) throw new Error('Outgoing challenge may already be accepted');
    }
    if (!pendingIncomingChallenges.has(challenge.id) || occupiedGameSlots() > MAX_CONCURRENT_GAMES) {
      pendingIncomingChallenges.delete(challenge.id);
      return;
    }
    await queuedPost(`/api/challenge/${challenge.id}/accept`);
  } catch (error) {
    pendingIncomingChallenges.delete(challenge.id);
    throw error;
  }
}

function splitMoves(moves) {
  const value = String(moves || '').trim();
  return value ? value.split(/\s+/) : [];
}

function isOurTurn(moveCount, ourColor) {
  return ourColor === 'white' ? moveCount % 2 === 0 : moveCount % 2 === 1;
}

async function submitMove(gameId, uci) {
  await queuedPost(`/api/bot/game/${gameId}/move/${uci}`);
}

async function playGame(gameId, username) {
  if (runningGames.has(gameId) || completed.has(gameId)) return;
  let full, result, winner;
  const controller = new AbortController();
  finishing.set(gameId, (status, winningColor) => {
    winner ||= winningColor;
    result ||= status?.name || status || 'unknownFinish';
    controller.abort();
  });

  runningGames.add(gameId);

  let game = null;
  let syncedMoves = [];
  let ourColor = null;
  let thinkingForPly = -1;
  let chatEnabled = true;
  const banter = ['You are making my villain arc remarkably convenient.', 'Come on, give my queen a plot twist!', 'Were you expecting a friendly little fish?', 'You brought a plan, right? Mine has sequels.', 'I admire your optimism. My rooks have other plans.', 'You may want to renegotiate with your king.', 'That defence looked better on paper.', 'My pawns are starting to feel overqualified.', 'You have activated my unnecessarily dramatic endgame.', 'Your counterplay seems to be on annual leave.', 'I would offer you the centre, but I am rather attached to it.', 'You have my attention. And quite a few of your squares.', 'The opening was diplomacy. This is policy.', 'Careful, my bishops are feeling theatrical.', 'You did not think the fish was the final boss, did you?', 'Checkmate is such an elegant conclusion.'];
  let banterIndex = 0;
  async function winningBanter(position, ply) {
    if (result || Math.floor(ply / 2 + 1) % 3 !== 0 || position.game_over()) return;
    let score;
    try { score = StonefishAPI.evaluatePosition(position); } catch { return; }
    if (!Number.isFinite(score) || score * (ourColor === 'white' ? 1 : -1) < 4) return;
    if (Date.now() < apiCooldownUntil) return;
    await announce(banter[banterIndex++ % banter.length]);
  }
  function evaluation(position) {
    let n;
    try { n = StonefishAPI.evaluatePosition(position); }
    catch { return 'Position Eval: unavailable'; }
    if (!Number.isFinite(n)) return 'Position Eval: unavailable';
    return 'Position Eval: ' + (n >= 0 ? '+' : '') + n.toFixed(2);
  }
  async function announce(message) {
    if (!chatEnabled) return;
    try {
      await queuedPost(`/api/bot/game/${gameId}/chat`, new URLSearchParams({room: 'player', text: message}));
    } catch (error) {
      chatEnabled = false;
      console.warn(`Game ${gameId}: chat disabled after error: ${error.message}`);
    }
  }
  let lastEventAt = Date.now();

  const watchdog = setInterval(() => {
    const silentFor = Date.now() - lastEventAt;
    if (silentFor >= GAME_INACTIVITY_WARNING_MS) {
      console.warn(
        `Game ${gameId} has had no stream event for ${Math.round(silentFor / 60_000)} minutes. Still waiting; the bot will not start another game while this one is active.`
      );
    }
  }, Math.min(60_000, GAME_INACTIVITY_WARNING_MS));

  try {
    console.log(`Starting Lichess game ${gameId} with StoneFish ${MODEL}`);
    while (!result) {
      try {
        const stream = await openStream(`/api/bot/game/stream/${gameId}`, controller.signal);

        for await (const event of ndjson(stream)) {
          lastEventAt = Date.now();

          if (event.type === 'gameFull') {
            full = event;
            const whiteId = String(event.white?.id || event.white?.name || '').toLowerCase();
            const blackId = String(event.black?.id || event.black?.name || '').toLowerCase();
            const me = username.toLowerCase();
            ourColor = whiteId === me ? 'white' : blackId === me ? 'black' : null;
            if (!ourColor) throw new Error('Could not determine StoneFish color from gameFull.');

            syncedMoves = splitMoves(event.state?.moves);
            game = StonefishAPI.createGame();
            for (let i = 0; i < syncedMoves.length; i++) {
              StonefishAPI.playMove(game, syncedMoves[i]);
              console.log(`Game ${gameId} ply ${i + 1} ${i % 2 ? 'Black' : 'White'}: ${syncedMoves[i]} | ${evaluation(game)}`);
            }
            console.log(`Game ${gameId}: playing ${ourColor}`);
            if (ended(event.state)) break;
            await maybeMove(event.state);
            continue;
          }

          if (event.type === 'gameState') {
            if (!game) continue;
            const officialMoves = splitMoves(event.moves);

            // Preserve the same game object for the entire game so ARMX's WeakMap
            // profile and per-game history remain intact.
            if (officialMoves.length < syncedMoves.length) {
              throw new Error('Lichess move history moved backwards unexpectedly.');
            }
            for (let i = syncedMoves.length; i < officialMoves.length; i++) {
              StonefishAPI.playMove(game, officialMoves[i]);
              console.log(`Game ${gameId} ply ${i + 1} ${i % 2 ? 'Black' : 'White'}: ${officialMoves[i]} | ${evaluation(game)}`);
            }
            syncedMoves = officialMoves;

            if (ended(event)) break;
            await maybeMove(event);
          }
        }
      } catch (error) {
        if (result) break;
        console.warn('Game stream error', gameId, error.message);
        if (/Failed to open stream .*: (404|410)\b/.test(error.message)) break;
      }
      if (!result) {
        console.warn('Reconnecting game', gameId);
        await sleep(2000);
      }
    }

    function ended(state) {
      if (!state?.status || ['started', 'created'].includes(state.status)) return false;
      result = state.status;
      winner ||= state.winner;
      return true;
    }

    async function maybeMove(state) {
      if (result || !game || !ourColor || state?.status !== 'started') return;
      const ply = syncedMoves.length;
      if (!isOurTurn(ply, ourColor) || thinkingForPly === ply) return;

      thinkingForPly = ply;
      try {
        const started = performance.now();
        const choice = StonefishAPI.getMove(MODEL, game);
        if (!choice.move?.uci) return;

        const elapsed = Math.round(performance.now() - started);
        console.log(`Game ${gameId} ply ${ply + 1}: ${choice.move.uci} (${elapsed} ms)`);
        if (ourColor === 'white') {
          const message = evaluation(game);
          console.log(`Game ${gameId} before White move: ${message}`);
        }
        if (result) return;
        await submitMove(gameId, choice.move.uci);
        const position = StonefishAPI.createGame([...syncedMoves, choice.move.uci]);
        if (ourColor === 'black') {
          const message = evaluation(position);
          console.log(`Game ${gameId} after Black move: ${message}`);
        }
        await winningBanter(position, ply);
      } catch (error) {
        console.error(`Move failed in game ${gameId}:`, error);
        thinkingForPly = -1;
        throw error;
      }
    }
  } catch (error) {
    console.error(`Game ${gameId} ended with bridge error:`, error);
  } finally {
    controller.abort();
    finishing.delete(gameId);
    if (result) {
      completed.add(gameId);
      if (completed.size > 512) completed.delete(completed.values().next().value);
    }
    clearInterval(watchdog);
    runningGames.delete(gameId);
    refreshRatings = true;
    console.log(`Game ${gameId} stream closed: ${result || 'disconnected'}.`);
    if (result && ourColor && chatEnabled && Date.now() >= apiCooldownUntil && ['mate','resign','timeout','outoftime','variantEnd'].includes(result)) {
      if (!winner) {
        try {
          const response = await diagnosticFetch(BASE + `/game/export/${gameId}`, {headers: {...authHeaders(), Accept: 'application/json'}});
          if (response.ok) winner = (await response.json()).winner;
        } catch (error) { console.warn(`Game ${gameId}: could not verify winner: ${error.message}`); }
      }
      if (['white', 'black'].includes(winner) && Date.now() >= apiCooldownUntil) await announce(winner === ourColor ? 'Haha' : ':(');
    }
    const color = ourColor === 'white' ? 'black' : 'white';
    const opponent = full?.[color];
    if ((opponent?.title === 'BOT' || opponent?.isBot === true) && full.clock && ourColor &&
        ['mate','resign','stalemate','timeout','draw','outoftime','cheat','variantEnd'].includes(result)) {
      profile(botUsername(opponent)).played = true;
      saveHistory();
      if (AUTO_MATCH) rematches.push({opponent, tc: {
        name: 'rematch', limit: full.clock.initial / 1000, increment: full.clock.increment / 1000
      }, rated:full.rated, color});
      await tryRematch();
    }
  }
}

async function tryRematch() {
  if (!rematches.length || sending || pendingOutgoingChallenge || !hasGameCapacity() ||
      Date.now() < outgoingChallengesPausedUntil || Date.now() < apiCooldownUntil) return;
  const {opponent, tc, rated, color} = rematches.shift();
  await offer(() => sendRatedBotChallenge(opponent, tc, rated, color));
}

async function getAccount() {
  await waitForApiCooldown();
  const response = await diagnosticFetch(BASE + '/api/account', { headers: authHeaders() });
  if (!response.ok) throw new Error(`Could not read Lichess account: ${response.status}`);
  return response.json();
}

async function getOnlineBots() {
  await waitForApiCooldown();

  const response = await diagnosticFetch(BASE + '/api/bot/online', {
    headers: authHeaders({ Accept: 'application/x-ndjson' })
  });

  if (response.status === 429) {
    console.warn('Lichess rate limit reached while listing bots; pausing ALL API activity for 60 seconds.');
    startApiCooldown(60_000);
    await waitForApiCooldown();
    return [];
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Could not list online bots: ${response.status} ${text}`);
  }

  const text = await response.text();
  const trimmed = text.trim();
  if (!trimmed) return [];

  // Current endpoint is NDJSON, but this fallback also tolerates a JSON array.
  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [];
  }

  return trimmed
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => JSON.parse(line));
}

async function refreshHumanPoolFromTv() {
  const now = Date.now();
  if (now - humanPoolRefreshedAt < HUMAN_POOL_REFRESH_MS && knownHumans.size > 0) {
    return;
  }

  await waitForApiCooldown();

  try {
    const response = await diagnosticFetch(BASE + '/api/tv/channels', {
      headers: authHeaders({ Accept: 'application/json' })
    });

    if (response.status === 429) {
      console.warn('Lichess rate limit reached while discovering humans; pausing ALL API activity for 60 seconds.');
      startApiCooldown(60_000);
      return;
    }

    if (!response.ok) return;

    const channels = await response.json();
    for (const entry of Object.values(channels || {})) {
      const user = entry?.user;
      const title = String(user?.title || '').toUpperCase();
      const username = String(user?.name || user?.username || user?.id || '').trim();
      if (!username || title === 'BOT') continue;
      rememberHuman(username, 'Lichess TV');
    }

    humanPoolRefreshedAt = now;
  } catch (_) {
    // Best-effort discovery; bot matchmaking continues if this fails.
  }
}

async function getHumanStatuses(usernames) {
  const names = usernames
    .map(name => String(name || '').trim())
    .filter(Boolean)
    .slice(0, HUMAN_STATUS_BATCH);

  if (!names.length) return [];

  await waitForApiCooldown();

  try {
    const params = new URLSearchParams({ ids: names.join(',') });
    const response = await diagnosticFetch(
      BASE + '/api/users/status?' + params.toString(),
      { headers: authHeaders({ Accept: 'application/json' }) }
    );

    if (response.status === 429) {
      console.warn('Lichess rate limit reached while checking human status; pausing ALL API activity for 60 seconds.');
      startApiCooldown(60_000);
      return [];
    }

    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch (_) {
    return [];
  }
}

async function chooseHumanOpponent() {
  if (!AUTO_HUMAN_MATCH) return null;

  await refreshHumanPoolFromTv();

  const now = Date.now();
  for (const [key, when] of recentHumanTargets) {
    if (now - when >= AUTO_HUMAN_COOLDOWN_MS) {
      recentHumanTargets.delete(key);
    }
  }

  const availablePool = [...knownHumans.values()]
    .filter(item => !recentHumanTargets.has(item.username.toLowerCase()));

  if (!availablePool.length) return null;

  const sample = [...availablePool]
    .sort(() => Math.random() - 0.5)
    .slice(0, HUMAN_STATUS_BATCH);

  const statuses = await getHumanStatuses(sample.map(item => item.username));
  const eligible = statuses.filter(status => {
    const title = String(status?.title || '').toUpperCase();
    const username = String(status?.name || status?.username || status?.id || '').trim();
    if (!username || title === 'BOT') return false;
    if (status?.online !== true) return false;
    if (status?.playing) return false;
    return !recentHumanTargets.has(username.toLowerCase());
  });

  if (!eligible.length) return null;
  return eligible[Math.floor(Math.random() * eligible.length)];
}

function botUsername(bot) {
  return String(bot?.username || bot?.id || bot?.name || '').trim();
}

function modeRating(user, mode) {
  const value = Number(user?.perfs?.[mode]?.rating);
  return Number.isFinite(value) ? value : null;
}

async function getRecentActivity(username) {
  const key = String(username || '').toLowerCase();
  if (!key) return null;

  const cached = recentActivityCache.get(key);
  if (cached && Date.now() - cached.checkedAt < AUTO_ACTIVITY_CACHE_MS) {
    return cached;
  }

  await waitForApiCooldown();

  const since = Date.now() - AUTO_ACTIVITY_LOOKBACK_MS;
  const params = new URLSearchParams({
    since: String(since),
    max: String(AUTO_ACTIVITY_MAX_GAMES),
    moves: 'false',
    clocks: 'false',
    evals: 'false',
    opening: 'false'
  });

  try {
    const response = await diagnosticFetch(
      `${BASE}/api/games/user/${encodeURIComponent(username)}?${params.toString()}`,
      { headers: authHeaders({ Accept: 'application/x-ndjson' }) }
    );

    if (response.status === 429) {
      console.warn('Lichess rate limit reached while checking bot activity; pausing ALL API activity for 60 seconds.');
      startApiCooldown(60_000);
      return null;
    }

    if (!response.ok) return null;

    const text = await response.text();
    const info = summarizeGames(text, key);
    recentActivityCache.set(key, info);
    return info;
  } catch (_) { return null; }
}

function summarizeGames(text, key) {
  const info = {checkedAt:Date.now(), total:0, bots:0, clocks:{}, speeds:{}};
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line.trim()) continue;
    const game = JSON.parse(line);
    if (['aborted','noStart'].includes(game.status)) continue;
    const players = Object.values(game.players || {}).map(side => side.user);
    const other = players.find(u => u && (u.id || u.name || '').toLowerCase() !== key);
    info.total++;
    if (other?.title !== 'BOT') continue;
    info.bots++;
    if (game.variant !== 'standard' || !game.rated) continue;
    const clock = game.clock?.initial + '+' + game.clock?.increment;
    info.clocks[clock] = (info.clocks[clock] || 0) + 1;
    info.speeds[game.speed] = (info.speeds[game.speed] || 0) + 1;
  }
  return info;
}

function rankPair(bot, tc, info) {
  const p = profile(botUsername(bot));
  const key = clockKey(tc);
  const stats = p.modes[key];
  const mode = tc.name.toLowerCase();
  const distance = Math.abs((modeRating(bot, mode) ?? 1500) - (modeRating(accountInfo, mode) ?? 1500));
  const prior = stats ? (stats.accepted + 1) / (stats.accepted + stats.declined + stats.timeout + 3) : 1/3;
  const activity = info?.total ? 40 * info.bots / info.total - 15 : 0;
  const exact = info?.clocks[key] || 0;
  const similar = info?.speeds[mode] || 0;
  // Public games are a sample. Only a server response establishes a hard limit.
  const remaining = Math.max(0, 100 - (info?.bots || 0));
  const score = 120 * prior + activity + 15 * Math.log1p(exact) + 6 * Math.log1p(similar)
    - Math.max(0, 15 - remaining) * 6 - distance / 25 - p.misses * 12
    + (p.played ? 10 : 0) + (tc === AUTO_TIME_CONTROLS[autoTimeControlIndex] ? 4 : 0);
  return {bot, tc, score, exact, remaining};
}

async function chooseOpponent(bots, ownUsername) {
  const now = Date.now();
  const candidates = [];
  for (const bot of bots) {
    const id = botUsername(bot).toLowerCase();
    if (!id || id === ownUsername.toLowerCase() || bot.disabled || bot.playing ||
        bot.online === false || (bot.title && bot.title !== 'BOT') || history.get(id)?.until > now) continue;
    const cached = recentActivityCache.get(id);
    const info = cached && now - cached.checkedAt < AUTO_ACTIVITY_CACHE_MS ? cached : null;
    candidates.push({bot, score:Math.max(...AUTO_TIME_CONTROLS.map(tc => rankPair(bot,tc,info).score))});
  }
  candidates.sort((a,b) => b.score - a.score);
  const sample = candidates.slice(0,AUTO_ACTIVITY_SAMPLE_SIZE);
  if (sample.length > 1 && candidates.length > sample.length) {
    sample[sample.length-1] = candidates[sample.length + Math.floor(Math.random()*(candidates.length-sample.length))];
  }
  const pairs = [];
  for (const {bot} of sample) {
    if (runningGames.size || rematches.length || !hasGameCapacity()) return null;
    const info = await getRecentActivity(botUsername(bot));
    for (const tc of AUTO_TIME_CONTROLS) pairs.push(rankPair(bot,tc,info));
  }
  return pairs.sort((a,b) => b.score-a.score)[0];
}

async function cancelPendingOutgoing(reason = 'timeout') {
  if (!pendingOutgoingChallenge) return;
  const pending = pendingOutgoingChallenge;
  if (pending.cancelling) return pending.cancelling;
  pending.cancelling = resolveCancellation();
  return pending.cancelling;

  async function resolveCancellation() {
    try {
      console.log(`Cancelling challenge ${pending.id} to ${pending.username}: ${reason}`);
      await queuedPost(`/api/challenge/${pending.id}/cancel`);
      if (reason === 'no response') recordOutcome(pending, 'timeout');
      return true;
    } catch (error) {
      // It may already have been declined/accepted/cancelled, which is harmless.
      console.log(`Could not confirm cancellation of ${pending.id}.`);
      return false;
    } finally {
      if (pendingOutgoingChallenge === pending) pendingOutgoingChallenge = null;
      outgoingChallengeIds.delete(pending.id);
    }
  }
}

async function sendHumanChallenge(opponent) {
  const username = String(
    opponent?.name || opponent?.username || opponent?.id || ''
  ).trim();
  if (!username) return false;

  const body = new URLSearchParams({
    rated: AUTO_HUMAN_RATED ? 'true' : 'false',
    'clock.limit': String(HUMAN_TIME_CONTROL.limit),
    'clock.increment': String(HUMAN_TIME_CONTROL.increment),
    color: 'random',
    variant: 'standard',
    keepAliveStream: 'false'
  });

  console.log(
    'Auto-human: challenging ' + username + ' to ' +
    (AUTO_HUMAN_RATED ? 'rated' : 'casual') + ' ' +
    HUMAN_TIME_CONTROL.name + ' (' + HUMAN_TIME_CONTROL.limit + 's+' +
    HUMAN_TIME_CONTROL.increment + 's).'
  );

  recentHumanTargets.set(username.toLowerCase(), Date.now());

  try {
    const response = await queuedPost(
      '/api/challenge/' + encodeURIComponent(username),
      body
    );
    const data = await response.json().catch(() => ({}));
    const challenge = data.challenge || data;

    if (!challenge?.id) {
      throw new Error('Lichess created no challenge ID.');
    }

    if (earlyDecline === challenge.id) return false;
    pendingOutgoingChallenge = {
      id: challenge.id,
      username,
      kind: 'human',
      createdAt: Date.now()
    };
    outgoingChallengeIds.add(challenge.id);
    console.log('Auto-human: challenge ' + challenge.id + ' sent to ' + username + '.');
    return true;
  } catch (error) {
    console.log('Auto-human: ' + username + ' was unavailable or declined the request: ' + error.message);
    return false;
  }
}

async function sendRatedBotChallenge(opponent, timeControl, rated = true, color = 'random') {
  const username = botUsername(opponent);
  if (!username) return false;

  const body = new URLSearchParams({
    rated: String(rated),
    'clock.limit': String(timeControl.limit),
    'clock.increment': String(timeControl.increment),
    color,
    variant: 'standard',
    keepAliveStream: 'false'
  });

  console.log(
    `Auto-match: challenging ${username} to ${rated ? 'rated' : 'casual'} ${timeControl.name} (${timeControl.limit}s+${timeControl.increment}s).`
  );

  try {
    const response = await queuedPost(
      `/api/challenge/${encodeURIComponent(username)}`,
      body
    );
    const data = await response.json().catch(() => ({}));
    const challenge = data.challenge || data;

    if (!challenge?.id) {
      throw new Error('Lichess created no challenge ID.');
    }

    const clock = clockKey(timeControl);
    if (earlyDecline === challenge.id) {
      recordOutcome({username,clock,kind:'bot'}, 'declined');
      return false;
    }
    if (runningGames.has(challenge.id) || completed.has(challenge.id)) {
      recordOutcome({username, clock, kind:'bot'}, 'accepted');
      return true;
    }
    pendingOutgoingChallenge = {
      id: challenge.id,
      username,
      kind: 'bot', clock,
      createdAt: Date.now()
    };
    outgoingChallengeIds.add(challenge.id);
    profile(username).until = Date.now() + 30 * 60_000;
    saveHistory();
    console.log(`Auto-match: challenge ${challenge.id} sent to ${username}.`);
    return true;
  } catch (error) {
    const key = username.toLowerCase();

    // If Lichess reports that this bot has reached its daily bot-vs-bot cap,
    // avoid trying the same opponent again for the rest of the day.
    const resetMatch = String(error.message || '').match(/wait until ([0-9T:.\-]+Z)/i);
    if (resetMatch) {
      const resetAt = Date.parse(resetMatch[1]);
      profile(key).until = Number.isFinite(resetAt) ? resetAt : Date.now() + 12 * 60 * 60_000;
    } else if (!String(error.message).startsWith('429')) {
      profile(key).until = Date.now() + 30 * 60_000;
    }
    saveHistory();

    console.log(`Auto-match: ${username} was unavailable or declined the request: ${error.message}`);
    return false;
  }
}

async function autoMatchLoop(username) {
  if (!AUTO_MATCH) return;

  console.log(
    AUTO_HUMAN_MATCH
      ? 'Auto-match enabled: alternating online humans with rated bot games; human challenges are casual Blitz 3+2 by default.'
      : 'Auto-match enabled: adaptive rated Bullet, Blitz and Rapid with bot rematch priority.'
  );

  while (true) {
    try {
      if (Date.now() < outgoingChallengesPausedUntil) {
        await sleep(outgoingChallengesPausedUntil - Date.now());
        continue;
      }
      await waitForApiCooldown();

      if (pendingOutgoingChallenge) {
        if (Date.now() - pendingOutgoingChallenge.createdAt >= AUTO_CHALLENGE_TIMEOUT_MS) {
          await cancelPendingOutgoing('no response');
        } else {
          await sleep(3_000);
          continue;
        }
      }

      if (rematches.length && !sending && hasGameCapacity()) {
        await tryRematch();
        await sleep(500);
        continue;
      }
      if (runningGames.size || sending || !hasGameCapacity()) {
        await sleep(3_000);
        continue;
      }

      let sent = false;

      if (AUTO_HUMAN_MATCH && autoTargetKind === 'human') {
        const human = await chooseHumanOpponent();
        if (human && !runningGames.size && !rematches.length) {
          sent = await offer(() => sendHumanChallenge(human));
          if (sent) autoTargetKind = 'bot';
        } else {
          console.log('Auto-human: no known online idle human found right now; falling back to bot matchmaking.');
        }
      }

      if (!sent && !runningGames.size && !rematches.length && Date.now() >= outgoingChallengesPausedUntil) {
        if (refreshRatings) {
          refreshRatings = false;
          accountInfo = await getAccount();
        }
        const bots = await getOnlineBots();
        const pair = await chooseOpponent(bots, username);

        if (runningGames.size || rematches.length) continue;
        if (!pair) {
          console.log('Auto-match: no available online bot found; trying again soon.');
          await sleep(AUTO_MATCH_RETRY_MS);
          continue;
        }

        const {bot:opponent, tc:timeControl, exact, remaining} = pair;
        console.log(`Match choice: ${botUsername(opponent)}, ${exact} recent rated bot games at this clock, estimated remaining allowance ${remaining}.`);
        if (!hasGameCapacity()) continue;
        sent = await offer(() => sendRatedBotChallenge(opponent, timeControl));

        if (sent) {
          autoTimeControlIndex = (autoTimeControlIndex + 1) % AUTO_TIME_CONTROLS.length;
          autoTargetKind = AUTO_HUMAN_MATCH ? 'human' : 'bot';
        }
      }

      await sleep(sent ? 3_000 : AUTO_MATCH_RETRY_MS);
    } catch (error) {
      console.error('Auto-match error:', error.message);
      await sleep(AUTO_MATCH_RETRY_MS);
    }
  }
}

async function run() {
  while (!accountInfo) {
    try { accountInfo = await getAccount(); }
    catch (error) {
      if (/account: (401|403)/.test(error.message)) throw error;
      console.warn('Account unavailable, retrying:', error.message);
      await sleep(10_000);
    }
  }
  loadHistory(accountInfo.username);
  console.log(`StoneFish bridge connected as ${accountInfo.username} using ${MODEL}.`);

  if (AUTO_MATCH) {
    console.log(
      'StoneFish will auto-seek rated bot games' +
      (AUTO_HUMAN_MATCH ? ' plus online human opponents' : '') +
      ' and accept rated or casual incoming challenges, up to ' +
      MAX_CONCURRENT_GAMES + ' games at once.'
    );
    autoMatchLoop(accountInfo.username).catch(error => console.error('Auto-match loop stopped:', error));
  } else {
    console.log('Auto-match disabled. Waiting for Lichess challenges...');
  }

  while (true) {
    try {
      const stream = await openStream('/api/stream/event');

      for await (const event of ndjson(stream)) {
        if (event.type === 'challenge') {
          acceptChallenge(event.challenge).catch(error => console.error('Challenge handling failed:', error));
          continue;
        }

        if (event.type === 'challengeDeclined' || event.type === 'challengeCanceled') {
          const id = event.challenge?.id;

          if (sending && event.type === 'challengeDeclined') earlyDecline = id;
          if (id && outgoingChallengeIds.has(id)) {
            outgoingChallengeIds.delete(id);

            if (pendingOutgoingChallenge && pendingOutgoingChallenge.id === id) {
              console.log(
                `Auto-match: challenge ${pendingOutgoingChallenge.id} to ${pendingOutgoingChallenge.username} was not accepted.`
              );
              if (!pendingOutgoingChallenge.cancelling) recordOutcome(pendingOutgoingChallenge, 'declined');
              pendingOutgoingChallenge = null;
            }
          } else if (id) {
            pendingIncomingChallenges.delete(id);
          }

          continue;
        }

        if (event.type === 'gameFinish' && event.game?.id) {
          if (event.game.status) finishing.get(event.game.id)?.(event.game.status, event.game.winner);
          continue;
        }
        if (event.type === 'gameStart' && event.game?.id) {
          const wasOutgoing = Boolean(pendingOutgoingChallenge);

          if (wasOutgoing && pendingOutgoingChallenge.id === event.game.id) {
            if (pendingOutgoingChallenge.kind === 'bot') {
              recordOutcome(pendingOutgoingChallenge, 'accepted');
            }
            outgoingChallengeIds.delete(pendingOutgoingChallenge.id);
            pendingOutgoingChallenge = null;
          } else if (pendingIncomingChallenges.size > 0) {
            const firstPending = pendingIncomingChallenges.values().next().value;
            pendingIncomingChallenges.delete(firstPending);
          }

          playGame(event.game.id, accountInfo.username)
            .catch(error => console.error('Game runner failed:', error));
        }
      }
      await sleep(2000);
    } catch (error) {
      console.error('Account event stream disconnected:', error.message);

      if (error.rateLimited || /\b429\b/.test(String(error.message || ''))) {
        console.warn('Lichess rate limit reached; pausing ALL API activity for 60 seconds before reconnecting.');
        startApiCooldown(60_000);
        await waitForApiCooldown();
      } else {
        await sleep(5_000);
      }
    }
  }
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
