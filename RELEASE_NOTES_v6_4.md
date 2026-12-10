# Stonefish v6.4

Promotes the existing optimized native WebAssembly engine to the public flagship. The website, evaluation worker, public browser API and Node API now default to v6.4; v6.3 remains selectable. The shipped v6.4 kernel uses live search, compact two-way transposition tables and ARMX 1.5 Ultra. This promotion does not change the engine binary. No new speed or playing-strength claims are made by this release.

## Known performance limitation

Release validation passed 10 of 11 tests, including move legality, mate tactics, deterministic fixed work, evaluation cache, public model integration and worker delivery. The existing comparative assertion that v6.4 visits fewer nodes than v6.3 at depth 8 failed (124,348 versus 60,181 nodes). This is not a wall-clock speed comparison. The comparative test remains intact and is reported separately from functional release validation; no superiority claim is made.
