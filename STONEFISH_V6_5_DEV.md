# Stonefish v6.5 development

Candidate A forks the released v6.4 binary without modifying it. All moves still come from live search. Changes: cap speculative leader/two-rival probes to positions where all rivals can be checked; after two aspiration failures in adaptive mode, widen to a full window instead of risking another narrow retry; expose aspiration re-search counts. These are hypotheses, not measured gains.

## Acceptance targets

- 2.5x faster: v6.4 mean move latency / v6.5 mean move latency >= 2.5 in normal default play (also report median/p95 and fixed-depth throughput). No shorter artificial clocks in the default test.
- 5x stronger: provisional interpretation is at least five decisive wins per loss in a color-balanced head-to-head against v6.4; report draws, score, confidence intervals, and raw counts, and do not accept zero decisive games. This is not a fivefold Elo increase.
- Require legal moves, unchanged caller positions, fixed-work determinism, tactical and perft parity; use disjoint opening holdouts and at least 100 games for the final comparison. Report truncations separately.
- No public promotion until both targets are independently verified. The v6.4 kernel remains the immutable control. No preselected moves, benchmark-specific overrides, or reduced time allowance as a substitute for an actual efficiency gain.
