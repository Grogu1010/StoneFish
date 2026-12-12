# StoneFish v6.5 Dev Testunit

**ExposedDefensive (ExposedLead + DefensiveProof)** is the experimental v6.5 model for the Dev tab, browser tournament worker and `v65` API preview. Home uses released v6.4.

The model retains ExposedLead's efficient repetition checks and exposed-king safeguards, and extends all-rival verification to deep, stable disadvantaged positions without changing draw scores or search limits.

In the [16-game natural development screen](https://github.com/Grogu1010/StoneFish/actions/runs/48908522870), it scored 2 wins, 13 draws, 1 loss (53.125%, 2:1) and 1.263x pooled mean move speed, with five repetition draws. The 32-position cold replay was 1.228575x faster than ExposedLead with 30/32 move agreements. This is an experimental balance choice among recent tested variants, not evidence that it is universally strongest. ExposedLead's separate 48-game sample is larger; MajorFork had higher observed speed but lower score. The acceptance targets remain unverified.

SHA-256 of `models/v6_5.js`: `24a851fea0a314f42500a34e50c63fa8abe0067cb04ff4bcf158da65cedac039`.

v6.4 and the final holdout are unchanged.
