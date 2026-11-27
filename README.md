# diff-speed-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/ehsanef/diff-speed-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/ehsanef/diff-speed-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for make.fun's own makefun-diff 1.0.0: diffs two texts and answers exactly as makefun-diff does on every case, much faster.

## Run it

```sh
node main.ts
```

`main.ts` reads every case from `/input/cases.json` (or `$MAKEFUN_INPUT_DIR`), answers each with `run()` from `solve.js`, and writes `/output/answers.json` (or `$MAKEFUN_OUTPUT_DIR`).

## How it is fast

The reference runs Myers's greedy search with a linked list of path objects, allocating a new path and a new component at every cell of the search. This solver keeps the exact same search and the exact same tie-breaks (deletion wins a tie; no move past either text's end; no edge pruning) but stores only the furthest-x value per diagonal in one flat `Uint16Array`, so the search allocates nothing per cell, and rebuilds the edit script by backtracking through those rows. Lines are compared as strings, with a cheap per-line hash as a filter in the search's hot check (a hash match is always verified by string equality, so a collision costs one extra compare, never a wrong answer). A bare last line never equals a `\n`-terminated line with the same content, exactly as the reference defines it.

Measured locally on the kit's practice set (4 cases, 20,000–40,000 lines each): solve time ~0.07 s per case against makefun-diff 1.0.0's ~0.3 s (~4.5x), with byte-identical answers on all 4 cases, plus 72 cases drawn from the kit's own generator with fresh seeds and 40 hand-made edge cases (empty texts, bare endings, CRLF, all-identical lines, moved blocks, unicode) all matching the reference exactly.

## Layout

- `solve.js` — the fast differ: `run({ old, new })` returns makefun-diff's patch string
- `main.ts` — the harness driver (the kit's driver, unchanged)

---

<sub>Entered on [make.fun](https://make.fun/?ref=qzcjfqr9&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
