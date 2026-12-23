# Stonefish v7 threat evaluator

The file king-net.bin contains the frozen int16 weights from [training run 51266279085](https://github.com/Grogu1010/StoneFish/actions/runs/51266279085). No network access or external chess engine is needed for inference. The training workflow requires the original Pulse position shards from run 51067494571. Keep the existing binary when rebuilding.

The first 768 rows encode pieces by colour and square. The next 40 rows encode attacked non-king pieces. Each side has 20 rows grouped by victim type from pawn to queen. The index within a group is two for a pawn attack plus one for any friendly defence, with zero for neither flag. These rows are added to scratch space at evaluation time from mobility attack maps. They never modify the incremental placement frame.

One bias row and twelve output rows follow. Each row has 128 little-endian values. Both perspectives are updated on moves and restored on undo. King files a–c, d–e and f–h select central, same-wing or opposite-wing outputs. Each layout blends middlegame and endgame weights by material phase. The usual confidence search and ARMX remain active.

From the repository root run `node native/v7/build.cjs` for native C++ or `WASM_CXX=clang++-18 node native/v7/build.cjs --browser` to regenerate the browser module. Run `node --test native/v7/king-test.cjs` after the native build. The browser workflow also checks deterministic parity with native C++ in Chrome.

Use the Stonefish v7 native workflow with seed 701 for the original 50 opening pairs or 1201 for the second set. Each pair uses the same position with colours swapped. Both engines use their normal search settings.
