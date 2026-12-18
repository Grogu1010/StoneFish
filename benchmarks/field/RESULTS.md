# Stonefish v6.7 field results

[All 5,000 game records checked](https://github.com/Grogu1010/StoneFish/actions/runs/50387110206) · [Original tournament](https://github.com/Grogu1010/StoneFish/actions/runs/50273464389) · [Candidate designs](README.md)

All 50 candidates finished 100 games against v6.6 on identical openings. 43 met the 3× speed target. None reached 50 points, so the reserved confirmation set was not used. Development led with 46.5 points at 3.377×. Selecting the top score from 50 trials can overstate the true improvement. The 13 individual games lost by all 50 candidates include the effects of the starting positions.

Each win earns one point and each draw half a point. Speed is v6.6 mean time per move divided by candidate mean time. These comparisons include forced moves. The 50 pairs use 50 distinct opening boards, once per colour. No equal-time limit or external reviewer was used.

| Rank | Candidate | W / D / L | Points | Mean ms | Baseline ms | Speed |
| ---: | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Development | 38 / 17 / 45 | 46.5 | 307.2 | 1037.3 | 3.377× |
| 2 | SafePush | 34 / 22 / 44 | 45 | 316.6 | 987.4 | 3.119× |
| 3 | Resupply | 28 / 30 / 42 | 43 | 306.4 | 1028.7 | 3.357× |
| 4 | FullBoard | 28 / 29 / 43 | 42.5 | 339.7 | 1000.9 | 2.946× |
| 5 | Chain | 32 / 20 / 48 | 42 | 288.3 | 1006.7 | 3.492× |
| 6 | Follow | 33 / 18 / 49 | 42 | 335.5 | 1011.1 | 3.013× |
| 7 | LateLeader | 29 / 26 / 45 | 42 | 318.3 | 926.1 | 2.910× |
| 8 | Trust | 30 / 23 / 47 | 41.5 | 304.3 | 1022.5 | 3.361× |
| 9 | Disputed | 26 / 30 / 44 | 41 | 317.7 | 1021.6 | 3.216× |
| 10 | Recapture | 24 / 34 / 42 | 41 | 329.6 | 1024.7 | 3.109× |
| 11 | GuardDuty | 28 / 26 / 46 | 41 | 327.3 | 1012.4 | 3.093× |
| 12 | MaterialOdds | 27 / 27 / 46 | 40.5 | 318.6 | 962.0 | 3.019× |
| 13 | Seventh | 29 / 22 / 49 | 40 | 337.9 | 1062.0 | 3.143× |
| 14 | Battery | 28 / 23 / 49 | 39.5 | 298.5 | 1018.2 | 3.411× |
| 15 | Recheck | 30 / 19 / 51 | 39.5 | 325.0 | 1016.8 | 3.128× |
| 16 | TwoWings | 27 / 24 / 49 | 39 | 311.5 | 1058.2 | 3.397× |
| 17 | BishopColour | 26 / 26 / 48 | 39 | 331.3 | 1055.5 | 3.185× |
| 18 | ConnectedRooks | 28 / 22 / 50 | 39 | 329.4 | 991.7 | 3.011× |
| 19 | RootShare | 26 / 25 / 49 | 38.5 | 315.1 | 1004.0 | 3.186× |
| 20 | Volatility | 28 / 21 / 51 | 38.5 | 324.8 | 984.7 | 3.032× |
| 21 | Islands | 26 / 24 / 50 | 38 | 303.8 | 973.0 | 3.203× |
| 22 | Scarcity | 27 / 22 / 51 | 38 | 309.2 | 985.3 | 3.187× |
| 23 | FileGate | 23 / 30 / 47 | 38 | 316.6 | 1007.0 | 3.180× |
| 24 | Breakthrough | 24 / 28 / 48 | 38 | 338.8 | 1052.4 | 3.106× |
| 25 | BackRank | 26 / 24 / 50 | 38 | 323.7 | 975.3 | 3.013× |
| 26 | Blockade | 26 / 24 / 50 | 38 | 330.1 | 993.3 | 3.009× |
| 27 | MinorBalance | 29 / 18 / 53 | 38 | 319.8 | 952.0 | 2.977× |
| 28 | Opposition | 26 / 23 / 51 | 37.5 | 329.0 | 1052.8 | 3.200× |
| 29 | Elastic | 22 / 31 / 47 | 37.5 | 367.7 | 1084.5 | 2.950× |
| 30 | StormGuard | 26 / 22 / 52 | 37 | 295.9 | 990.1 | 3.346× |
| 31 | Deadlock | 24 / 26 / 50 | 37 | 336.3 | 1007.0 | 2.994× |
| 32 | PawnStorm | 24 / 25 / 51 | 36.5 | 309.6 | 1034.7 | 3.342× |
| 33 | Sprint | 25 / 23 / 52 | 36.5 | 303.2 | 950.4 | 3.134× |
| 34 | Contact | 27 / 19 / 54 | 36.5 | 325.4 | 995.3 | 3.058× |
| 35 | Binder | 22 / 29 / 49 | 36.5 | 329.5 | 1006.8 | 3.056× |
| 36 | KingEscort | 24 / 24 / 52 | 36 | 322.1 | 987.5 | 3.066× |
| 37 | WideRetry | 25 / 22 / 53 | 36 | 329.8 | 1008.5 | 3.058× |
| 38 | Space | 21 / 29 / 50 | 35.5 | 307.3 | 1005.4 | 3.271× |
| 39 | Fork | 22 / 27 / 51 | 35.5 | 307.5 | 964.8 | 3.137× |
| 40 | ColdStart | 23 / 25 / 52 | 35.5 | 320.7 | 994.3 | 3.100× |
| 41 | Momentum | 22 / 26 / 52 | 35 | 315.7 | 972.5 | 3.080× |
| 42 | Centralise | 26 / 18 / 56 | 35 | 339.3 | 1017.2 | 2.998× |
| 43 | Exchange | 25 / 19 / 56 | 34.5 | 321.6 | 1025.5 | 3.189× |
| 44 | Outpost | 25 / 19 / 56 | 34.5 | 341.1 | 1065.4 | 3.124× |
| 45 | Retreat | 22 / 25 / 53 | 34.5 | 322.5 | 990.3 | 3.071× |
| 46 | Evacuate | 22 / 25 / 53 | 34.5 | 326.2 | 996.5 | 3.054× |
| 47 | Phalanx | 20 / 26 / 54 | 33 | 328.9 | 1027.3 | 3.124× |
| 48 | KingMarch | 22 / 22 / 56 | 33 | 332.0 | 991.9 | 2.988× |
| 49 | Infiltrate | 22 / 20 / 58 | 32 | 314.3 | 998.4 | 3.177× |
| 50 | Shelter | 21 / 16 / 63 | 29 | 304.9 | 1045.8 | 3.430× |
