// UCI bridge to Stockfish.js 19 Lite (GPL-3.0, https://github.com/nmrugg/stockfish.js).
// Only the engine assets are downloaded. Positions stay in the local worker.
(function initZeroAdvisor(globalScope) {
  'use strict';

  const engineFile = 'stockfish-19-lite-single';
  const packageVersion = '19.0.1';
  const assets = {
    js: 'sha256-zLEw1/8pQIUxxH2Fmkn5HVnU9ILQWlPrGjIxpPYkyRo=',
    wasm: 'sha256-7k8RW9stMsrflsraEEoFtewlfXrW9XWCGQtJvHHwlt4='
  };

  async function openBrowserTransport() {
    const base = `https://unpkg.com/stockfish@${packageVersion}/bin/${engineFile}`;
    const signal = AbortSignal.timeout(10000);
    const [script, binary] = await Promise.all(Object.entries(assets).map(async ([format, integrity]) => {
      const response = await fetch(`${base}.${format}`, { integrity, signal });
      if (!response.ok) throw new Error(`Recovery engine download returned HTTP ${response.status}`);
      return response.arrayBuffer();
    }));
    const wasmUrl = URL.createObjectURL(new Blob([binary], { type: 'application/wasm' }));
    const workerUrl = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
    let worker;
    try {
      worker = new Worker(workerUrl + '#' + encodeURIComponent(wasmUrl));
    } catch (error) {
      URL.revokeObjectURL(workerUrl);
      URL.revokeObjectURL(wasmUrl);
      throw error;
    }
    return {
      send: command => worker.postMessage(command),
      subscribe: (onLine, onError) => {
        worker.onmessage = event => onLine(event.data);
        worker.onerror = onError;
      },
      close() {
        worker.terminate();
        URL.revokeObjectURL(workerUrl);
        URL.revokeObjectURL(wasmUrl);
      }
    };
  }

  function createAdvisor(openTransport = openBrowserTransport) {
    let transport;
    let pending;
    let queue = Promise.resolve();

    function command(message, expected) {
      return new Promise((resolve, reject) => {
        let score = null;
        const timeout = setTimeout(() => {
          pending = null;
          reject(new Error('Recovery advisor did not respond in time'));
        }, 12000);
        pending = {
          accept: line => {
            const reading = line.match(/score (cp|mate) (-?\d+)/);
            if (reading) {
              const value = Number(reading[2]);
              score = reading[1] === 'cp' ? value : value < 0 ? -30000 : 30000;
            }
            if (!line.startsWith(expected)) return;
            clearTimeout(timeout);
            pending = null;
            resolve({ line, score });
          },
          fail: error => {
            clearTimeout(timeout);
            pending = null;
            reject(error);
          }
        };
        try {
          transport.send(message);
        } catch (error) {
          pending?.fail(error);
        }
      });
    }

    function close() {
      if (pending) pending.fail(new Error('Recovery advisor closed'));
      if (transport) transport.close();
      transport = null;
    }

    async function analyze(position, nativeMove, nativeScore) {
      if (!transport) {
        transport = await openTransport();
        transport.subscribe(
          line => { if (typeof line === 'string') pending?.accept(line); },
          error => pending?.fail(error)
        );
        await command('isready', 'readyok');
      }
      transport.send(position);
      const proposed = await command('go nodes 65000 searchmoves ' + nativeMove, 'bestmove ');
      if (proposed.score === null || proposed.score > -23) return null;
      const alternative = await command('go nodes 600000', 'bestmove ');
      const move = alternative.line.split(/\s+/)[1];
      if (move === nativeMove || (alternative.score !== null && alternative.score < proposed.score - 8
        && nativeScore >= 0)) return null;
      return { move, score: alternative.score };
    }

    return {
      suggest(position, nativeMove, nativeScore) {
        const result = queue.then(() => analyze(position, nativeMove, nativeScore)).catch(error => {
          close();
          throw error;
        });
        queue = result.catch(() => {});
        return result;
      },
      close
    };
  }

  if (typeof module === 'object' && module.exports) module.exports = createAdvisor;
  else globalScope.createStonefishZeroAdvisor = createAdvisor;
})(globalThis);
