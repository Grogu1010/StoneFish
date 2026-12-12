# Self-play & Match Diagnostics

Open the site's Dev page, scroll below Round-Robin Tournament, and find **Self-play & Match Diagnostics**. The default is v6.5 vs v6.5, 100 games, one worker, varied opening indices 0–99. Try 1 game first to confirm the browser can load the worker and produce a report.

- Choose v6.5 or v6.4 independently for each side. Identical models get distinct seeded opening indices; different models alternate colors on paired opening indices (an odd final game is unpaired).
- Natural search settings are used for play. No match clock or externally imposed equal time. Each side owns its own engine instance, reset between games.
- The opening generator is the same as the tournament; the 10 opening plies are recorded but excluded from timing/evaluation-loss calculations. Standard starts are available, but deterministic games may repeat. Distinct openings and move sequences are reported.
- A third isolated v6.5 reviewer replays the game with full repetition history and uses the same requested fixed node budget on each nonterminal position. This review is performed after timed gameplay. Its estimates are not ground truth. Comparing successive positions can expose possible mistakes, but search noise, contempt, forced moves and mate scores can affect the result. A stronger independent reviewer would improve validation.
- The report includes timings by model and rough ply phase, two-times-mean flags, estimated centipawn losses of 100/200+, lost advantages, falling behind, mate transitions, repeated positions, termination reasons, every move and key FENs. JSON includes pre/post FEN and engine search telemetry per move.
- A 1000-ply default safety cap marks a game unfinished, not a draw. Stop after the current game or cancel it immediately, retaining completed games. Results stay in the page's memory; export before closing/reloading. The text report includes a batch summary and all game records. Copy a selected game range if a full report is too large for chat; the text/JSON downloads always contain the entire completed batch.

For engine improvement, send the full .txt and .json reports. Prefer the same opening indices and hardware/browser settings when comparing versions. Keep the tab active and avoid concurrent benchmarks. The timing results measure the machine running the browser, not an abstract engine speed.
