# diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/mumuAP/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/mumuAP/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster, dependency-free drop-in for make.fun's `makefun-diff 1.0.0`. `solve.js` exports `run(input)`, returning byte-for-byte the same patch string the reference returns for every `{ old, new }` input; `main.ts` is the harness driver (reads `/input/cases.json`, writes `/output/answers.json`).

Lines are interned to integer ids and Myers's greedy search runs on a flat `Int32Array` with a compact per-depth trace instead of allocating a path object per step, using the exact same algorithm and tie-break as the reference. Verified byte-identical to the reference on the practice set and on 60,000+ randomized differential cases; about 4x the baseline's speed.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=mumuAP&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
