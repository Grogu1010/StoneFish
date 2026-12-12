# StoneFish v6.5 — RazorRescue

**RazorRescue** is the released v6.5 model and Home default, also available in the Dev tab, browser tournament worker and `v65` API. v6.4 remains available.

RazorRescue checks a tactical search before pruning at depth one. If the result beats alpha, ordinary search continues.

The [first 16 games](https://github.com/Grogu1010/StoneFish/actions/runs/48935255141) and [32 additional games](https://github.com/Grogu1010/StoneFish/actions/runs/48936428640) against v6.4 produced 17 wins, 28 draws and 3 losses. The pooled score was 64.58% with 5.67 wins per loss. Mean move times were 1,094 ms for RazorRescue and 1,525 ms for v6.4, a 1.394× speedup. The score and speed targets remain open. These were development games. The final holdout is untouched.

SHA-256 of `models/v6_5.js` is `9af1cef84db4b911093eeddbb3f7d894c944d4ad4cfae7e9abab3ea239477e5d`.
