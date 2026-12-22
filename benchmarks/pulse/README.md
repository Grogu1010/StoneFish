# Stonefish v6.7 Pulse

Pulse adds a two-perspective neural correction to the classical evaluation, with 64 channels per perspective, squared clipped activations and separate middlegame and endgame outputs. Each real move updates an accumulator on the search stack. Undo restores the previous frame. Null moves switch perspectives without changing piece placement. Pure pawn endings and bare-king conversions retain their dedicated evaluation paths.

The browser runs a self-contained WebAssembly engine. The offline training process used Stockfish 16 as a scoring reference for positions generated from 1,300 Stonefish games and randomized legal continuations. No Stockfish executable, network or move list is used during play. The quantized correction reduced validation mean absolute error from 129.447 to 87.832 centipawns against the scaled reference on 101,988 deduplicated held-out positions. These positions come from the same family of games as the training set. Playing strength is measured separately.

- [Label generation](https://github.com/Grogu1010/StoneFish/actions/runs/51067494571) uses the game artifacts specified in the [data workflow](https://github.com/Grogu1010/StoneFish/blob/d69550300d42b2e864407eb7d17a5d6d582ae1c9/.github/workflows/pulse-data.yml).
- [Training](https://github.com/Grogu1010/StoneFish/actions/runs/51069772953) uses 1,514,293 training positions. The last shard was set aside for validation.
- [Playing benchmark](https://github.com/Grogu1010/StoneFish/actions/runs/51069991125) uses 100 distinct opening positions, each played with colours swapped against v6.6. Each engine uses its normal timing. GitHub artifacts can expire.

Run `node scripts/build_v6_7.cjs --inject-model` to rebuild Pulse using the checked-in weights. Add `--vanguard` or `--reserve` for the earlier models. The default key is `v67`. Older models remain available in browser matches under `v67vanguard` and `v67reserve`.
