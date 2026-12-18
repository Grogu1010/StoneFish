# Development and bishop trials for StoneFish v6.7

[Compiled engines and schedules](https://github.com/Grogu1010/StoneFish/actions/runs/50403099597/artifacts/17274125607) · [Tournament and results](https://github.com/Grogu1010/StoneFish/actions/runs/50403398632)

All ten use the Development evaluation and ARMX 1.6 at the same search pace. Development16 isolates the controller change from the previous Development entry. Models 2–5 each add one development idea. Models 6–10 each change both the choice of bishop to keep and how positions are evaluated during search. They encourage exchanging the more restricted bishop for a minor piece and linking pawns on squares opposite the remaining bishop's colour. Search can reject an exchange.

| File | Model | Aim |
|---|---|---|
| 1.js | Development16 | Original Development evaluation plus ARMX 1.6. |
| 2.js | Mobilise | Develop central minor pieces and release home-rank bishops blocked by their own pawns. |
| 3.js | Sanctuary | Balance development against king shelter when the enemy queen remains. |
| 4.js | Centre | Reward supported minor pieces on safe central squares and pawn control of the core. |
| 5.js | Connection | Develop to clear the back rank between the rooks and challenge open files. |
| 6.js | Panorama | Keep the bishop with the widest safe diagonals. Reward pawn moves that open its lines. |
| 7.js | Hunter | Keep the bishop that can attack enemy pawns fixed on its colour. |
| 8.js | Spear | Keep the bishop that can reach the opposing king ring, especially with a queen. |
| 9.js | Anchor | Keep a bishop controlling the squares immediately ahead of linked pawns so they can advance. |
| 10.js | Crosswind | Keep a bishop with influence on both wings and pressure on enemy heavy pieces. |

## Match design

Each model plays unchanged v6.6 with natural move timing on 16 GitHub runners. Every pair uses the same opening twice with colours reversed. All ten see the same 50 openings. Each match produces 100 game records and a score report. A win earns one point and a draw earns half. Speed is v6.6 mean move time divided by candidate mean move time, pooling moves across the match.

Qualification requires 100 completed games, at least 50 points and at least 3× speed before rounding. Qualifiers rank by points, then speed, then ID. The top qualifier plays 50 fresh pairs. No release happens automatically. Screening ten ideas on shared positions can favour a lucky result, so read the confirmation separately.

## Reading the reports

The tournament summary and standings.json combine results with observations from non-forced candidate turns. Raw records are retained for 14 days. Each scores artifact also includes a JSON-formatted activity text file.

- Direct trades count a capture by the designated exchange bishop of an enemy bishop or knight followed immediately by a recapture on that square. Opponent-initiated exchanges are excluded.
- Linked after trade counts games with a later pawn move linking two friendly pawns diagonally on the preferred colour while the retained bishop is in the plan.
- Linked and active counts games where a subsequent observed position still has a link on that colour and the bishop can reach at least five squares. The link need not involve the original two pawns.
- Reach counts empty squares and the first enemy on each open ray. It measures geometry, including squares that may be unsafe or illegal owing to pins. The mean covers all turns with a selected pawn colour. postTradeReach narrows this to the retained colour after a direct trade.
- King pressure, major attacks and both-wing influence are fractions of those planned turns. They track access to the king's neighbourhood, a rook or queen, and both files a–c and f–h respectively.

These observations help explain behaviour. They do not determine qualification.

## Rebuilding on GitHub Actions

Use the ten-build workflow in a clean checkout of [the tournament revision](https://github.com/Grogu1010/StoneFish/tree/865853f8680aa8e9f7945214247d91b0a70ab4f9). The job uses Node 24 with WABT, runs `node benchmarks/ten/build.cjs` and then `node benchmarks/field/play.cjs schedule`. The build writes intermediate files in the checkout, including v6_7.js. Use the numbered scripts in the field directory as the actual candidates. models.json contains the kernel hashes and test results.

The cup is pinned to the verified ten-models artifact from run 50403099597. For a new build or after artifact expiry, update the prepare job's run ID in ten-cup.yml on bench/v67-live. Pushing that workflow starts a new tournament.
