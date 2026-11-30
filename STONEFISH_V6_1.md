# StoneFish v6.1 development notes

## Target
- Approximately v6 playing strength or better.
- Same completed search depth / ply at matched fixed depth, with strong node-throughput speedups.
- v6 remains the frozen comparison engine; v6.1 is separately selectable.

## Optimization passes
`models/v6_1.js` preserves the v6 evaluator weights, search principles, ARMX 1.1 planning, and bounded finalist verification while upgrading the hot paths:

1. **Exact static-evaluation cache & pawn-structure TT.** Full evaluation entries are indexed by the 64-bit Zobrist key (both 32-bit halves validated) with epoch-based clearing and selective middlegame caching (12–30 pieces), plus a 16K-entry pawn-structure hash table (`PAWN_TT_SIZE`) keyed by pawn Zobrist hash.
2. **Adaptive repetition-history lookup.** Short root histories (< 8 entries) use linear scan; longer histories use open-addressed hash lookup with exact 64-bit key checks.
3. **Incremental board accumulators & bitboard move/attack paths.** Maintains incremental occupancy, pawn, and non-pawn bitboards alongside incremental MG/EG PST, phase, raw-material, and pawn-hash state across `makeMove`/`unmakeMove`, paired with bitboard-only `generateCaptures`, `generateQuietMoves`, `isSquareAttacked`, `seeCapture`, `evaluatePins`, and `evaluateMobility`.
4. **Search-overhead & ordering refinements.** Adds lazy evaluation bounds, static-eval storage in the 262K-entry TT (`ttEval`), continuation history (`contHist`), pre-makeMove check detection (`quietGivesCheckBeforeMake`), and pre-computed `BETWEEN`/`RAY`/`LINE_TYPE` tables.

## Validation
Run:
- `npm run lint`
- `node --test tests/v6_engine.test.js tests/v6_1_engine.test.js`
- `node benchmarks/v6_1_benchmark.cjs`

The benchmark uses the same fixed depth (7 plies) and budgets for both engines and reports medians across opening, middlegame, tactical, endgame, and 32-ply-history positions (~2.1x–9.4x faster at matched depth 7).
