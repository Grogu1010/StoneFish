# Self-play & Match Diagnostics

Open the site's Dev page, scroll below Round-Robin Tournament, and find **Self-play & Match Diagnostics**. The default runs 100 games of v6.6 self-play on seeded openings 0–99, with 16 games at a time. For precise move timing choose one concurrent game.

- Choose v6.6, v6.5 or v6.4 independently for each side. Identical models get distinct seeded opening indices; different models alternate colors on paired opening indices (an odd final game is unpaired).
- Natural search settings are used for play. No match clock or externally imposed equal time. Each side owns its own engine instance, reset between games.
- The opening generator is the same as the tournament; the 10 opening plies are recorded but excluded from timing/evaluation-loss calculations. Standard starts are available, but deterministic games may repeat. Distinct openings and move sequences are reported.
- Reports use the two players’ live search scores in White’s perspective. There is no extra search. In v2 JSON, `reviewBefore` and `reviewAfter` hold consecutive live estimates, and `loss` measures how much worse the opponent thinks the position is for the mover. `nextTurnLoss` compares the mover’s evaluation with its own next turn after the reply. These are changes in estimates, not proof of a blunder. Forced moves, missing scores and mate scores are excluded from centipawn comparisons.
- The report includes timings by model and rough ply phase, two-times-mean flags, estimated centipawn losses of 100/200+, lost advantages, falling behind, mate transitions, repeated positions, termination reasons, every move and key FENs. JSON includes pre/post FEN and engine search telemetry per move.
- A 1000-ply default safety cap marks a game unfinished, not a draw. Finish active games stops the queue and lets running games finish. Cancel active games stops them immediately. Both keep completed games. Reports sort by game number and skip unfinished jobs in the selected range. Results stay in the page's memory; export before closing/reloading. The text report includes a batch summary and all game records. Copy a selected game range if a full report is too large for chat; the text/JSON downloads always contain the entire completed batch.

For engine improvement, send the full .txt and .json reports. Prefer the same opening indices and hardware/browser settings when comparing versions. Keep the tab active and avoid concurrent benchmarks. The timing results measure the machine running the browser, not an abstract engine speed.

## v6.6 flagship

The [released build](https://github.com/Grogu1010/StoneFish/actions/runs/49071976050) scored 55 wins, 22 draws and 23 losses against v6.5. Its average was 852.9 ms per move against 1,283.0 ms on the same runners. Its learned evaluation can still choose 30.Nc3 in the Game 3 regression below. The retreat correction is a separate development build.

## Earlier ReplyGuard development notes

The December 13 self-play sample contained 55 completed games and 8,375 timed moves. In 22 of the 40 decisive games the losing engine's first timed evaluation was already at least 200 cp behind. The opening generator can produce large disadvantages. Compare both colours of each opening before drawing conclusions about strength.

- In game 3 White spent 216 ms on 30.Nc3, reversing its last knight move. White expected −22 cp. After …Nc6, White's next estimate was −168 cp. Separate v6.5 searches with 6 million nodes per reply estimated −159 after Nc3 and −77 after Rd2. These are estimates from the same engine family.
- In game 25 the king was on e4 facing a queen and two rooks. The deeper search still preferred 26.Nd5 despite the deterioration after …Re8. Treating every swing as a mistake would penalise plausible best defences.
- Of 252 losses flagged at 200 cp or more, 23 were forced moves. The forced-move path returns a static score. Check the preceding decision before attributing blame.
- The 2,489 moves taking at least twice the reported mean used 75% of total thinking time. ReplyGuard reduces the default allowance in lopsided and queenless positions. It also skips expensive final iterations when the leading move and score have stabilised and the forecast is poor.

With an enemy queen present, the engine checks a close defensive leader two plies deeper before accepting an early all-rival cutoff. An advanced king counts as exposed even with a nearby pawn. For a quiet reversal at depth 14 in a close position, the engine can spend up to 700,000 nodes finding an alternative and 1,048,576 nodes each on fresh opponent replies. These extra searches can exceed the normal time estimate on slow devices. The text export reports these checks and the JSON includes their node counts. No game-specific moves or positions are built into the engine.

Run `node --test tests/v6_6.test.cjs` for deterministic regressions. Run `node scripts/replay_v6_6.cjs diagnostics.txt` for a natural-speed sample of up to 24 positions, or append `3:59 15:31 25:51 43:25` for specific game and ply numbers. The replay rebuilds move history and resets search tables before each position. Full matches retain tables between turns, so the move can differ. Use the Dev diagnostic match for win, draw and loss counts.

### Initial local replay

Both models ran at their natural settings, alternating which engine ran first. The 24 sampled positions averaged 2,107 ms for v6.5 and 1,658 ms for v6.6. The four targeted positions averaged 3,865 ms and 4,801 ms respectively. Combined, v6.6 used about 11% less time. Other searches shared the machine, so timing is noisy. In game 3 the extra checks took the move from 3.13 to 6.57 seconds.

The engines disagreed on six moves across both sets. A separate v6.5 review at 1,048,576 nodes per reply favoured v6.6 in games 3 and 25, favoured v6.5 in games 23 and 27, and gave the alternatives within 4 cp in games 19 and 35. The largest negative difference was in game 23, already evaluated at more than 17 pawns behind. These results support keeping the candidate in Dev pending full paired matches.
