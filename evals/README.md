# evals

Two suites exercise the committed bundle (`scripts/ultrasearch.mjs`):

```bash
pnpm run eval           # offline — deterministic, gates CI
pnpm run eval:network   # network — hits the real upstreams, weekly
```

## offline (`--suite offline`)

Runs the cases in `cases/offline/*.json` against the built-in **fixture**
backend (no network), asserting each writes a dossier with the expected sources
(and, for research, `refs.bib`). Any failure exits non-zero — this is a
regression gate in CI.

Each offline case: `{ id, question, mode, backends, minSources, mustInclude?, expectFile? }`.

Four probes then exercise behaviour the cases can't, end-to-end through the
committed bundle:

| Probe | Asserts |
|---|---|
| `[example]` | the committed `assets/example-dossier` still passes `check` (stays grounded) |
| `[semantic-gate]` | RED: a `refuted` verdict fails `verify --apply` **and** `check --semantic`. GREEN: a `supported` one passes both. And `--require-verify` fails when nothing was adjudicated. |
| `[numeral-gate]` | a claim asserting a figure its source never states WARNS by default (exit 0) and FAILS under `--strict-numerals` |
| `[signals]` | `gather` names the under-covered question terms (manifest + `DOSSIER.md` + report) and says out loud when `--backends` voided `--seed-domains`/`--rounds` |

## network (`--suite network`)

Runs `cases/network/*.json` against the real backends (Wikipedia, arXiv, Hacker
News, …) plus one live Google Flights read, checks that no raw HTML entity leaks
into a title, and drives the deep pipeline once end to end. It runs weekly and on
manual dispatch, never on a PR.

`evals/canary.mjs` decides what an empty case means, from what the run recorded:

| Verdict | Meaning | The run |
|---|---|---|
| `ok` | at least one result | green |
| `drift` | the upstream answered twice and nothing was read from it, or answered in another shape or with a 404/410 | red at once |
| `silent` | it refused, throttled or did not answer | red after three runs in a row |

A case with `"mayBlock": true` turns CI addresses away by policy (scraped search
engines, shared public keys): its silence is printed as "not verified" and never
turns the run red. The count of silent runs lives in the `canary-state` artifact
(`--state <file>`).
