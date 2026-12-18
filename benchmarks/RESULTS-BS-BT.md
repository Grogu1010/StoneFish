# Diagonal, Development and ARMX 1.6

The 100-game matches use both colours on each of the same 50 field openings with natural search, no reviewer and at most 16 simultaneous games. v6.6 remains flagship.

| Trial vs v6.6 | W/D/L | Points | Speed |
| --- | --- | ---: | ---: |
| [Development](field/RESULTS.md) | 38/17/45 | 46.5 | 3.377× |
| [Diagonal](https://github.com/Grogu1010/StoneFish/actions/runs/50384974791) | 20/23/57 | 31.5 | 3.264× |
| [Diagonal Development](https://github.com/Grogu1010/StoneFish/actions/runs/50397249542) | 28/20/52 | 38 | 3.104× |

The combined model improved on Diagonal on 19 opening pairs, tied 22 and declined on 9. Against Development it improved on 8, tied 26 and declined on 16. The comparison was rerun from saved games after correcting the reference batch to 11. These are shared development openings and do not provide independent confirmation.

## ARMX 1.6

[Isolated match](https://github.com/Grogu1010/StoneFish/actions/runs/50385862088) on the same Diagonal engine with both versions of the controller gave 1.6 a 44/21/35 record. The mean move took 284.0 ms vs 273.5 ms for 1.5. The 3.8% extra time is acceptable for further experimentation. The margin of 12 opening pairs won to 9 lost with 29 tied is too narrow to establish general superiority.

ARMX 1.6 ranks opportunities to exchange a restricted bishop for an opposing minor piece. With one bishop left it promotes connected pawn pushes on the opposite colour. The native evaluator also rewards support and penalises blocked same-colour pawns. Development adds a phase-dependent penalty for early queen development with minors still on their home rank.

The combined run recorded 13 immediate recaptures following a targeted bishop capture of a minor. In 11 games it later played a linked pawn push on the preferred colour. The measure excludes indirect trades. The observation does not imply the plan caused the outcome.

## Building

Use Node 24 and WABT in the repository root. Run `node benchmarks/buildBT.cjs` for the combined engine or `node benchmarks/build16.cjs` for Diagonal. Both produce v6_7.js. The [combined build](https://github.com/Grogu1010/StoneFish/actions/runs/50387963682) ran both checkBT.cjs and check16.cjs.
