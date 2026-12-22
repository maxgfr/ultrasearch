# Deep research

For an explicit "deep research", or a decision that is expensive to get wrong. It adds two things to the run in SKILL.md: the question is split into sub-questions with their own searches, and every claim is judged against the source it cites. Do both or neither: half of it is not a stricter report.

`<US>` below stands for `node <skill-dir>/scripts/ultrasearch.mjs`. Write it out in full.

## 1. Split and gather

```
<US> plan --q "<question>" --mode <m> --depth deep --run-root <RUN>
<US> orchestrate --run <RUN> --phase gather
```

`plan` writes `PLAN.json` with up to 6 sub-questions and one directory each (`<RUN>/q1`, …). Its split follows the report outline; give a better one with `--subquestions "a|b|c"`. Split only into parts you would search differently. Each sub-question needs its own web search, passed as `--web-results`.

## 2. Merge and write

```
<US> merge --runs "<RUN>/q1,<RUN>/q2" --master <RUN> --q "<question>" --mode <m>
```

Merging removes duplicates and renumbers the sources: from here only the `[S#]` of `<RUN>/DOSSIER.md` exist. Write `REPORT.md` and `SUMMARY.md` in `<RUN>`.

## 3. Judge each claim

```
<US> verify --run <RUN>
<US> orchestrate --run <RUN> --phase verify
```

`verify` writes one entry per claim and cited source in `VERIFY.todo.json`. Open the extract and try to refute the claim:

- `supported`: the source states it.
- `partial`: the source states part of it, or something weaker. This is the ceiling when a figure or date of the claim is not in the extract (`numeralsAbsent`).
- `unsupported`: the source does not speak of it.
- `refuted`: the source says the opposite.

When unsure, take the harsher one. Each verdict has a one-line note based on the extract. Save them as `<RUN>/verdicts.<i>.json`.

The list stops at 40 pairs and says so when it cut some. Uncovered pairs fail the gate, so rerun with `--max-verify <total>`.

## 4. The gate

```
<US> verify --apply <RUN> --run <RUN>
<US> render --run <RUN>
<US> check --semantic --require-verify --run <RUN>
```

Correct, weaken or remove what fails, or fetch a better source, then verify again. Present nothing as verified before this passes. When two cited sources disagree, `check` warns: explain the disagreement in the report.

**Before a second round of `verify`, move the old `verdicts*.json` away.** The new list renumbers the claims, and `--apply <RUN>` reads every file whose name contains "verdict", so old ones would land on other claims.

If a round opens a new question that matters, search for it and `ingest` the pages into `<RUN>`: that keeps the source numbers, while merging again changes them and needs `--force` and a rewritten report. Stop when a round brings nothing new; nothing in the engine counts rounds.

## Orchestration — route by harness

`orchestrate --run <RUN> [--phase gather|verify] [--eco] [--list]` turns the current worklist into ready instructions under `<RUN>/orchestration/`. Run it again when the worklist changes. Asked for a phase whose worklist does not exist, it exits 2 and names the command to run.

| You have | Use |
|---|---|
| Subagents | One per batch listed in `RUNBOOK.md`, each following `agents/gatherer.md` or `agents/skeptic.md`. These files already carry the rule on untrusted text and absolute paths. |
| No subagents, or a small budget | `--eco`, then `RUNBOOK.md` in order. The result is the same. |
| Claude Code's Workflow tool | `Workflow({ scriptPath: "<RUN>/orchestration/<phase>.workflow.mjs" })` |

Parallel subagents are an *optimization*, never a requirement. Gatherers write only in their own directory, and judges write nothing: you alone run `merge` and `verify --apply`.
