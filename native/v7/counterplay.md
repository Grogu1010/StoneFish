# Counterplay benchmark

Each match used v6.7 with its normal settings, 50 paired openings from seed 701 and 16 GitHub workers. The difficult subset uses the reference engine's first search score of −100 cp or below. That score includes positional factors and differs from the material-only trigger in the restricted build.

| Build | Wins | Draws | Losses | Score | Difficult subset W/D/L | ms/move |
|---|---:|---:|---:|---:|---:|---:|
| [Cache fix](https://github.com/Grogu1010/StoneFish/actions/runs/51230346521) | 50 | 14 | 36 | 57% | 1/5/33 | 1013 |
| [General counterplay](https://github.com/Grogu1010/StoneFish/actions/runs/51254967811) | 43 | 19 | 38 | 52.5% | 2/2/35 | 1118 |
| [Restricted counterplay](https://github.com/Grogu1010/StoneFish/actions/runs/51258141472) | 49 | 11 | 40 | 54.5% | 2/4/33 | 1191 |

The general version rewards queen retention, pressure on loose pieces and checks when behind. The restricted version applies those terms only for the searching side when already trailing by at least 140 material points at the root. Neither earned more wins overall. The restricted version improved 10 outcomes and worsened 15 relative to the cache fix. Its paired score difference was −2.5 points with an approximate 95% margin of ±6.3 points. Keep the cache fix as the experimental reference.
