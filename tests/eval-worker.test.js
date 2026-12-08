const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const workerSource = fs.readFileSync(require.resolve('../eval-worker.js'), 'utf8');

async function runWorker({ side, searchScore, staticScore = 0, positionCounts = [], historyStack = [] }) {
  const messages = [];
  let receivedGame = null;
  const context = {
    location: { search: '' },
    importScripts() {},
    performance: { now: () => 12 },
    postMessage(message) { messages.push(message); },
    Chess: class {
      constructor(fen) {
        this.side = side;
        this.loadedFen = fen;
        this.positionCounts = new Map();
        this.historyStack = [];
      }
      fen() { return this.loadedFen; }
    },
    stonefishV62EvaluateRaw() { return staticScore; },
    getStonefishV62ZeroMove(game) {
      receivedGame = game;
      if (searchScore !== null) {
        context.SF62_ZERO_LAST_SEARCH = { score: searchScore, depth: 9, nodes: 12345, ms: 42 };
      }
      return { from: 'e2', to: 'e4' };
    }
  };
  context.self = context;
  context.globalThis = context;
  vm.runInNewContext(workerSource, context, { filename: 'eval-worker.js' });
  await context.onmessage({
    data: {
      requestId: 7,
      key: 'test-key',
      fen: 'test-fen',
      positionCounts,
      historyStack,
      armxObservationStartPly: 3
    }
  });
  return { message: messages[0], game: receivedGame };
}

test('full-search evaluation is converted from side-to-move to White perspective', async () => {
  const whiteToMove = await runWorker({ side: 1, searchScore: 175 });
  const blackToMove = await runWorker({ side: -1, searchScore: 175 });
  assert.equal(whiteToMove.message.whiteScore, 175);
  assert.equal(blackToMove.message.whiteScore, -175);
  assert.equal(blackToMove.message.source, 'search');
  assert.equal(blackToMove.message.depth, 9);
});

test('worker restores repetition and ARMX move-history context', async () => {
  const counts = [['position-a', 2], ['position-b', 1]];
  const history = [{ side: 1, kingW: 4, kingB: 60, move: { from: 12, to: 28, piece: 1, captured: 0, flags: 0 } }];
  const result = await runWorker({ side: 1, searchScore: 0, positionCounts: counts, historyStack: history });
  assert.equal(JSON.stringify([...result.game.positionCounts.entries()]), JSON.stringify(counts));
  assert.equal(JSON.stringify(result.game.historyStack), JSON.stringify(history));
  assert.equal(result.game.armxObservationStartPly, 3);
});

test('static evaluation is used when Zero has no completed root search', async () => {
  const result = await runWorker({ side: -1, searchScore: null, staticScore: 80 });
  assert.equal(result.message.whiteScore, -80);
  assert.equal(result.message.source, 'static');
});
