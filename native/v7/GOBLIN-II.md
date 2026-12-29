# StoneFish v7 Goblin II

The native trial branches directly from Gravity I at `587631bfc13b42b43fcb89fdb0c822ecf4c54d77`. Goblin I's reply selector and extra king pressure term are absent. StoneFish owns the search, legal move generation, draw handling, ARMX planning, root verification and final move choice. The browser version and v6.7 opponent are unchanged.

## Parameters and inference

The position evaluator uses the [public CC0 weights](https://github.com/official-stockfish/networks/tree/2ddb40413c0117e522038ebbf0ecce1adcbef36c) for `nn-1c0000000000.nnue` from the Stockfish network collection. Only the parameter file is fetched. Its Git blob, digest and format are checked before packing. The compiled code uses StoneFish's C++ implementation. It keeps separate views for both sides and each king square, updates only changed pieces, and selects one of eight output layers by the remaining material count. Sparse input groups are skipped when zero. The independent scalar reference reads the original parameters and recomputes each position from scratch.

## Running the native build

From the repository root on x86-64 Linux with the Node development headers and a C++20 compiler, run

```sh
curl -fLsS --retry 3 https://raw.githubusercontent.com/Disservin/Smallbrain/68574c255590f9ea99008190c1fb8d146895da6d/src/nn-7e82d78ef76a870-450.nnue -o native/v7/ember.bin
curl -fsSL --retry 3 https://raw.githubusercontent.com/official-stockfish/networks/2ddb40413c0117e522038ebbf0ecce1adcbef36c/nn-1c0000000000.nnue -o native/v7/nn-1c0000000000.nnue
node native/v7/build.cjs --profile --goblin
node native/v7/goblin-test.cjs
```

The benchmark runs 16 workers on the original 50 openings, playing both colours. A draw contributes half a point to match score. The target is 82 outright wins and a mean move time no greater than six times v6.7's. Match records stay on their own progress branches. No positions or moves from those records are embedded in the engine.

## Search and speed

Before starting a search the engine selects the full 3,072-unit network, or Gravity's faster Ember network for a material lead of four pawns or a deficit of seven. Pawn-only and bare-king evaluations retain the native endgame logic. A mode change invalidates search bounds and raw evaluations. Helpers use the same mode as the coordinator. With the full network the search asks for fewer completed iterations when the tree grows quickly. It still waits for confidence or a conclusive result without a fixed clock or node cap.

Both downloads are checked on every build.
