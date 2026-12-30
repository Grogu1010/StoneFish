# StoneFish Warehouse

Use a separate checkout of the warehouse branch. Keep your normal StoneFish installation for Lichess. The native build needs Linux ARM64 (AArch64 with NEON) or Linux x86-64 with AVX2, at least two logical CPUs, g++ with C++20, curl and Node 22 with development headers. Windows users can run it inside Ubuntu on WSL2.

On Ubuntu ARM64, install the SIMDe headers for the native NEON build. Use the Ubuntu terminal for both compilation and startup. A checkout in your Linux home directory avoids Windows line endings and slow mounted-drive writes.

```bash
sudo apt update
sudo apt install -y build-essential libsimde-dev nodejs libnode-dev curl git
cd ~
git clone --branch warehouse --single-branch https://github.com/Grogu1010/StoneFish.git StoneFish-Warehouse
cd StoneFish-Warehouse
bash warehouse/build.sh && node warehouse/server.cjs
```

Open http://127.0.0.1:7347 in your browser. The first build downloads the pinned Ember weights and checks their digest. If using distro Node with headers under /usr/include/node, prefix the build command with NODE_INCLUDE=/usr/include/node. After building, start with just the node command in the same directory.

## Run

Leave the upload empty for Gravity I. The drop zone recognises the matching Gravity I models/dev/v7.js host, or imports a Warehouse compact.json policy for further development. It never runs uploaded JavaScript. This branch uses the Gravity Ultra II native framework with the review rules initially empty. The reference Gravity I uses a separate native module with review disabled. An alternative opponent is v6.7. Games start at opening seed 90001. Each position is played once per colour. Every game starts in a fresh process, with V7_THREADS=2 for native search. Choose workers according to CPU and RAM. A small first run could use two games, two workers and a two-generation limit.

1. The baseline records eligible proposal features during real searches. Only proposals where an appended rule could fire are needed. Earlier rules have priority.
2. For unresolved games, sample candidate decisions and greedily combine feature thresholds until all recorded winning decisions are excluded. Remove redundant conditions. Try different anchors and search modes in successive generations. There is no fixed condition or rule count. This is heuristic and can miss improvements.
3. Each candidate has a complete new policy. The compiled kernel stays fixed. Node loads the new rules into the existing search callback, which can probe alternatives and switch moves. Only draws and losses are replayed. Keep a generation only if it gains outright wins. Equal scores are rejected.
4. Once the projected target is reached, replay the complete opening set. A failed replay replaces assumed outcomes and development continues within the generation limit. A successful replay starts a second full benchmark on separate opening IDs. The holdout is informational. Verified means the original target passed on replay. It does not guarantee determinism or a similar score elsewhere.

A generation limit includes the baseline. Zero allows unlimited attempts, which can run indefinitely. Search stops if there are no separable decisions. Pause or stop terminates unfinished games. Resume starts them over and keeps completed games. The local .warehouse directory retains run data and only the latest dashboard resumes automatically. Do not run multiple servers in one checkout. Keep that directory out of commits. Large runs can consume considerable disk space. Remove old run folders only when you no longer need them.

## Export

Use one export method in a clean Warehouse checkout. Replace native/v7/index.cjs with the full wrapper, replace native/v7/compact.json with the best rules, or run git apply warehouse.patch from the repository root. The patch targets this branch's original compact.json. The wrapper embeds the policy and still needs the rest of the native engine. Current trial exports can include unverified or rejected rules. Best rules are suitable for re-import. The browser host alone does not contain the native review logic.

Run node warehouse/test.cjs for rule tests. The GitHub smoke workflow checks a real native game and verifies that eligible training decisions were recorded.
