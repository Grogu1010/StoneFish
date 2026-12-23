# Stonefish v7 native candidate

This branch keeps the v6.7 chess logic and weights. The C++20 backend translates the embedded v6.7 module into native functions at build time. It uses SSE intrinsics for vector operations. The resulting addon runs move generation, evaluation, the transposition table and recursive search without a Wasm runtime. Node still handles the game, iterative deepening, search termination and public move format.

## Build and play

Use Linux x86-64 with SSE4.1, Node with development headers and a C++20 compiler. The default compiler is g++. Set NODE_INCLUDE to the directory containing node_api.h if the headers are outside the Node installation prefix. Build on the target CPU because the compiler uses -march=native.

From the repository root, run `node native/v7/build.cjs`. This generates engine.cpp and engine.node. Use the candidate from Node as follows.

```js
const api = require('./stonefish-node.cjs');
const v7 = require('./native/v7/index.cjs');
const game = api.createGame();
v7.reset();
const move = v7.move(game);
console.log(move, v7.last);
```

Use one active game per worker and reset between games. The addon assumes trusted engine code and valid Stonefish game state. It uses native memory without WebAssembly bounds checks. Keep the low-level addon private. Rebuild whenever the underlying engine changes.

Normal v7 play has no time multiplier or target duration. The baseline keeps the v6.7 search, evaluation and weights. It clears search state for each position. A stable move and score across successive depths trigger a deeper reply check. A forced move, mate score, depth bound or 4,194,304-node ceiling can also end a search. See last.stopReason and last.nodes. Reproduce the board and repetition history when comparing runs. Explicit nodes, depth and timeMs remain available for tests. Only timeMs opts into clock-based stopping. Previous timed benchmark results do not describe the new policy.

## Built-in ARMX

Normal play incorporates the opponent-history features of ARMX 1.5 and the recency weighting of 1.5 Ultra inside the iterative-deepening controller. Only the current game's last 24 plies after the opening boundary are visible. Recent captures, forcing moves, exchanges and king pressure guide aspiration windows, root reductions, draw scores and the tolerance for competing moves. The search record exposes these observations under last.armx. An identical board with a different move history can legitimately receive a different move.

There is a single native or browser search instance. No external ARMX script, opponent engine, second move selector, randomness or separate clock is used. Explicit search limits remain available for isolated kernel tests. A stable leader must pass a deeper search and every alternative is challenged at that same depth. An incomplete check is never treated as confirmation.

## Positional tables and search

The positioning experiment uses 656 integer adjustments to the v7 instance's private tables. They cover mirrored piece placement, mobility outside enemy pawn attacks and passed-pawn ranks for both phases. The frozen Pulse network stays in place. The offline training program fits the remaining error against the earlier Pulse labels. Its held-out result is a proxy based on the stored classical score and an additive phase blend. Full matches measure playing strength. See the [fit log](https://github.com/Grogu1010/StoneFish/actions/runs/51205078760).

For a stable move, v7 jumps to a full root search two plies deeper. A completed search can replace the leader and update the score directly. If interrupted at the node limit it uses the last completed result.

## Measurement

The native workflow compares the compiled engine with the browser kernel at fixed node limits before each shard starts.

The match uses the existing test worker with 50 distinct seeded openings, both colours, normal play and no ply cap. Artifacts contain game records. Each move records coordinate notation, nodes, depth, score and elapsed milliseconds. Scores count draws as half a point. The approximate 95% interval uses the 50 opening-pair totals as observations. The previous timed matches below predate this baseline.

The [initial match](https://github.com/Grogu1010/StoneFish/actions/runs/51087792813) with 3x budgets measured 2.25x actual time, 2.21x nodes per move and 1.038x fixed-work throughput. It scored 52 wins, 17 draws and 31 losses. The calibrated run repeats those openings, so these are related tests.

## Dev browser build

Dev loads the same generated C++ search compiled to WebAssembly SIMD. The browser target replaces the native Node interface with direct exports and maps vector operations to wasm_simd128.h. JavaScript provides the game interface and convergence checks. No server-side engine or local compiler is needed to play.

To regenerate the checked-in browser bundle on Ubuntu 24.04 with clang-18 and lld-18, run `WASM_CXX=clang++-18 node native/v7/build.cjs --browser` from the repository root. Commit models/dev/v7-kernel.js with any changes affecting generated code. The browser workflow checks the bundle and compares Chrome with native C++ at fixed node limits. The 100-game benchmarks above used native C++ on GitHub runners. Browser move times depend on the device.
