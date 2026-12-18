# Deep Verify and speed variants

The goal is at least 50 points and 3× mean move speed in one complete 100-game match against unmodified v6.6. The new report in matchBN.cjs checks both on unrounded times. Each win earns one point and each draw half a point. All three runs used 16 GitHub runners, natural player settings and the same 50 distinct starts (indices 3200–3249), once per colour. No reviewer searches were used.

| Build | W/D/L | Points | Mean ms, trial / v6.6 | Speed | Meets both |
| --- | --- | ---: | --- | ---: | --- |
| [Deep Verify](https://github.com/Grogu1010/StoneFish/actions/runs/50236456253) | 33/19/48 | 42.5 | 467.9 / 1050.4 | 2.245× | No |
| [Verify Lean](https://github.com/Grogu1010/StoneFish/actions/runs/50238918964) | 25/26/49 | 38 | 355.5 / 1023.4 | 2.879× | No |
| [Verify Select](https://github.com/Grogu1010/StoneFish/actions/runs/50241337118) | 31/24/45 | 43 | 332.2 / 1034.2 | 3.113× | No |

Deep Verify scored 51.5 at 2.284× on the [previous opening schedule](RESULTS-BH-BL.md). The fresh run did not reproduce the lead. Across both schedules it scored 94/200 (73 wins, 42 draws, 85 losses).

[Profiling](https://github.com/Grogu1010/StoneFish/actions/runs/50236895885) found that 74.9% of Deep Verify's non-forced thinking time went to moves with the full 85% budget increase. Lean scaled that increase down according to risk. Select also allowed a single recovery of up to 260 ms when a late full-depth evaluation dropped by 35 centipawns or more, provided recovery had not already occurred.

Against Deep Verify's results, Lean improved on 14 starts, tied on 19 and declined on 17. Select improved on 12, tied on 28 and declined on 10. Select's half-point gain does not establish a strength improvement. It cut average time from 467.9 to 332.2 ms. On non-forced moves it averaged 939,786 search nodes vs 3,054,494 for v6.6 and 15.67 plies vs 18.27.

Retain v6.6 as flagship. Select is the faster experimental starting point from this schedule. The comparison is exploratory because the same starts were used across the variants.
