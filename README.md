# ultrasearch

## Invocation

**On request by default.** `ultrasearch` runs when you ask for it: `$ultrasearch` in Codex,
`/ultrasearch` in Claude Code or OpenCode, or simply asking the agent for web research. Its
description restricts it to explicit requests, so the agent calls it when you
ask, not on its own, and CLI commands are unchanged. One setting makes
it explicit-only — see [On request or explicit-only](#on-request-or-explicit-only).

**Recap everything the web says about a topic — grounded, not guessed.**

`ultrasearch` is a [skills.sh](https://skills.sh) agent skill. Give it a
topic or question and it fans out **keyless web search across many backends**,
fetches and de-duplicates the pages into an **evidence dossier**, then has the
agent write a **citation-checked research report** in two tiers (a TL;DR
`SUMMARY` and a complete `REPORT`) plus a **self-contained HTML** (and portable
markdown) you can open and read.

It's the web-facing sibling of [`ultradoc`](https://github.com/maxgfr/ultradoc):
same machine (one committed, zero-dependency Node bundle; deterministic
retrieval; a `check` command that fails on ungrounded claims), pointed at the
open web instead of a git repo.

```bash
npx skills add maxgfr/ultrasearch          # optional: -a <agent> to target one agent (e.g. -a codex)
```

## Why

Ask a model about a topic and it answers from stale training memory. ultrasearch
**retrieves first**: it searches, fetches real pages, and writes each source's
cleaned text to disk. The agent then writes an answer where **every factual
claim cites a fetched source** (`[S3]`), and `ultrasearch check` fails the report
if any citation is dangling or any claim is unsourced. The model may still add
its own background knowledge — but only as a **clearly flagged "model hint"**
(`> [model-hint] …`), never disguised as a source.

## What you get

A run writes an output folder:

```
<out>/
  manifest.json   run metadata (question, mode, depth, backends, source count)
  sources.json    the dossier: S1…Sn with url, title, backend, trust, extract path
  sources/S#.md   cleaned, readable text of each fetched source
  DOSSIER.md      model-facing digest + the template + citation rules
  SUMMARY.md      TL;DR tier            ┐ written by the agent, cited [S#]
  REPORT.md       complete report tier  ┘
  glossary.md     (learn mode)   refs.bib (research/clinical)
  index.html      self-contained HTML report (embedded CSS + TOC), easy to read
  index.md        consolidated markdown report (all tiers + sources), portable
```

> `render` writes **both** `index.html` and `index.md` by default (`--no-html` /
> `--no-md` skip either).

### …or nothing at all

For a planning phase, a read-only sandbox, or any harness that forbids writes,
add `--stdout` (or set `ULTRASEARCH_NO_WRITE=1`). Nothing reaches the disk — not
the dossier, not the fetch cache — and what would have been written is streamed
instead:

```bash
ultrasearch gather --q "what is rate limiting" --stdout   # DOSSIER.md + every source extract
```

`brainstorm`, `plan` and `render` stream their own artifacts the same way;
`--json` gives the parse-safe `{ dir: null, manifest, artifacts }` form. Commands
whose product **is** a file for a later process — `merge`, `fetch`, `verify`,
`orchestrate` — exit 2 rather than pretend. Note the trade: `check` validates a
`REPORT.md` against a `sources.json`, so with no files there is no mechanical
grounding gate.

## Six modes

Each mode is a **report template** + a **backend-priority profile**:

| Mode | For | Favors |
|------|-----|--------|
| `topic` *(default)* | a general briefing on any subject | Wikipedia + general web |
| `bug` | debugging an error / symptom | Stack Overflow, GitHub issues, Hacker News, changelogs |
| `research` | a scholarly literature review | arXiv, Crossref, OpenAlex, Semantic Scholar, Europe PMC, PubMed, dblp, Zenodo (+ `refs.bib`) |
| `clinical` | a clinical / biomedical evidence review | PubMed, Europe PMC, ClinicalTrials.gov, Crossref — no arXiv (+ `refs.bib`) |
| `learn` | learning a topic from scratch | general web + docs → glossary, lesson, exercises, rich HTML |
| `startup` | market research for a product/idea | general web → competitors, market sizing, pricing, GTM |
| `flights` | flight prices, baggage and nearby alternatives | Google Flights, Skyscanner and seller pages |
| `deals` | coupons & discount codes for a merchant, by country | Dealabs/hotukdeals/mydealz…, Reddit, general web → ranked, UNVERIFIED candidates (+ `codes.json`) |

Every mode carries a report template; `--template <t>` swaps it for another one
(any mode's, or `verification`). Headings are free — `check` only expects an
"Open questions" section.

**Checking a bibliography** is a command, not a mode: `refcheck --refs
<thesis.docx|refs.txt|refs.bib>` resolves each reference on PubMed or Crossref,
diffs every Vancouver field against the record, checks DOIs on doi.org, and
reads the citing text for orphans, order and figures absent from the cited
abstracts — see `skills/ultrasearch/references/refcheck.md`.

## How it's used (the agent's loop)

> Paths below are relative to a repo checkout. An **installed** skill runs from
> its own folder, so the agent substitutes an absolute `<skill-dir>/` prefix
> (wherever `skills add` put it for that agent, e.g. `.agents/skills/ultrasearch/…`) — see `SKILL.md`.

```bash
# 1. Sweep — what to search, and how wide
node scripts/ultrasearch.mjs queries --q "how does HTTP rate limiting work" \
  --mode topic --depth standard
#    The agent runs its OWN web search once per angle and pools every hit into
#    /tmp/rl-hits.json:  [{"url":"…","title":"…","snippet":"…"}, …]

# 2. Retrieve — fetch, clean, rank and de-duplicate every page into the dossier
node scripts/ultrasearch.mjs gather --q "how does HTTP rate limiting work" \
  --mode topic --depth standard --web-results /tmp/rl-hits.json --out /tmp/rl
#    add --search full to fuse the keyless engines in on top

# 3. The agent reads DOSSIER.md and tops up the gaps — a whole round, one process
node scripts/ultrasearch.mjs ingest --run /tmp/rl --web-results /tmp/rl-round2.json

# 4. The agent writes SUMMARY.md / REPORT.md, citing every claim [S#]

# 5. Render + verify grounding
node scripts/ultrasearch.mjs render --run /tmp/rl     # → index.html
node scripts/ultrasearch.mjs check  --run /tmp/rl     # exit≠0 if ungrounded
```

## Deep research tier (opt-in)

For an exhaustive, *verified* deep-dive, ultrasearch runs an agentic loop instead
of a single pass — **decompose → fan out → merge → adversarially verify →
loop-until-dry** — grafted onto the same keyless engine. Every step is a plain
CLI call, so it works on any harness; parallel subagents are an *optimization*,
never a requirement (`orchestrate` writes the subagent contracts; the playbook:
[`references/deep-research-playbook.md`](skills/ultrasearch/references/deep-research-playbook.md)).

```bash
# decompose into sub-questions, each with a deterministic out dir to gather into
node scripts/ultrasearch.mjs plan   --q "<question>" --run-root /tmp/deep
# fan out one `gather --depth deep` per sub-question (parallel subagents or a loop), then:
node scripts/ultrasearch.mjs merge  --runs "/tmp/deep/q1,/tmp/deep/q2" --master /tmp/deep/master
# write the tiers against the master, then verify every claim against its source:
node scripts/ultrasearch.mjs verify --run /tmp/deep/master [--shards N --shard I]  # one skeptic per shard
node scripts/ultrasearch.mjs verify --apply <verdicts|dir> --run /tmp/deep/master
node scripts/ultrasearch.mjs check  --semantic --require-verify --run /tmp/deep/master   # exit gate: fails on refuted/unsupported/unverified
```

`check --semantic` also surfaces **contradictions** — claims whose cited sources
disagree. Retrieval flags two more quality signals to act on: a **thin dossier**
(too few on-topic sources — `check --min-sources N` enforces a floor) and
**snippet-only** sources (the page fetch failed, so only the search snippet is on
file, marked `⚠ snippet only`).

## The browser rung (on by default, no setup)

A page the built-in reader cannot read — a JS shell, a consent wall, an anti-bot
interstitial — is rendered in a **real, separate Chrome or Brave** with its own
profile (`~/.ultrasearch/browser`, never yours), and the better read is kept.
It is on (`--browser fallback`) wherever a Chrome, Brave, Chromium or Edge is
installed and a window can be shown (macOS, Windows, Linux with a display), off
otherwise; `ULTRASEARCH_BROWSER_FETCH` overrides the default and `--browser
fallback|always|off` overrides both. A window may appear during a run; every
command that reads pages closes it on the way out. It never accepts a consent
wall for you and never solves a challenge: a CAPTCHA is handed to the human with
`ultrasearch browser open <url>`, or — for every such page of a dossier —
`ultrasearch human --run <dir>`, which waits for them and repairs the sources.
An agent's run (`gather --web-results`, `ingest`, `fetch`) asks nobody: it ends
with a worklist of the walled pages (title, DOI) for the agent's web search to
find another copy of, folded in with `ingest --web-results` and `citeUrl`; the
person comes after, for what is still walled. A `gather` you run yourself asks
you first, in one native dialog for the whole batch (Later / Solve it;
`ULTRASEARCH_HUMAN_ASK=ask|always|never`), and brings nothing forward unless you
say yes. Under `--stdout` / `ULTRASEARCH_NO_WRITE=1` it
is off unless asked for, since a browser writes its profile. `ultrasearch doctor`
shows the binary, the mode and why it is off when it is.

## Optional self-hosted containers

Two things can run locally, both keyless, both optional. The compose file is
embedded in the engine and written out on demand, so these work from any install
— there is nothing to clone and no file to find:

```bash
ultrasearch searxng up      # SearXNG on :8888          (compose profile `search`)
ultrasearch firecrawl up    # + Firecrawl on :3002      (+ profile `extract`, or `firecrawl-local`)
ultrasearch doctor          # what is actually available right now
```

Both are **auto-detected on localhost** and used without any flag, each behind a
2s availability probe so an absent one costs a single refused connection. Because
they are skipped in *silence*, every run ends with a `Helpers:` line saying what
they actually did — a container that is up but contributing nothing is exactly
the case worth seeing, and `ultrasearch doctor` says why.

- **SearXNG** (`--profile search`) backs the `searxng` discovery backend. Used on
  `http://localhost:8888` with no flag at all (`--searxng <url>` /
  `ULTRASEARCH_SEARXNG` to point elsewhere, `off` to disable).
- **PDFs** get their own extractor ladder — `npx @firecrawl/pdf-inspector@1`, then
  `npx @firecrawl/anydoc@0.1` (the same conversion, but with a `darwin-x64` binary
  pdf-inspector lacks, so Intel Macs still read PDFs without Docker), then
  Firecrawl, then `pdftotext`, then the built-in reader — stopping at the first
  whose output passes a quality gate, and REFUSING rather than citing a PDF none
  of them could read. `ULTRASEARCH_NO_NPX=1` drops the npx rungs;
  `ULTRASEARCH_PDF_ENGINE=<rung>` pins one. A **scanned** PDF — no text layer at
  all, so every rung above fails — is rescued by a final OCR rung,
  [`copyable-pdf`](https://github.com/maxgfr/copyable-pdf) + `tesseract` when
  both are installed, budgeted at `ULTRASEARCH_OCR_MAX` documents per run. See
  [`references/backend-apis.md`](skills/ultrasearch/references/backend-apis.md).
- **Office documents** (`.docx`, `.pptx`, `.xlsx`, `.odt`, `.rtf`, `.epub`,
  `.csv`, …) are converted to Markdown by [`@firecrawl/anydoc`][anydoc], with
  Firecrawl as the fallback rung — and refused, with a reason, when neither can
  read them. These are ZIP and OLE containers, so the alternative is not a worse
  extract but a fabricated one: before this ladder a `.docx` entered the dossier
  as kilobytes of replacement characters, cited, and silently. Needs Node 20+;
  `ULTRASEARCH_DOC_ENGINE=none` disables it. The same converters back
  `ingest --files <p,...>`, which pins a local document into a dossier.

[anydoc]: https://github.com/firecrawl/anydoc
- **Firecrawl** (`--profile extract`) replaces the built-in regex HTML stripper
  with **browser-rendered main-content markdown**: better on nav/cookie chrome,
  and the only way a JS-rendered page yields text at all. It also *rescues* the
  consent-wall / anti-bot pages the junk detector would otherwise reduce to a
  snippet. No configuration — this self-hosted stack reads every page first when
  it answers on `http://localhost:3002`, and is silently skipped when it does not, so runs never
  fail because of it (`--firecrawl <url>` / `ULTRASEARCH_FIRECRAWL`, `off` to
  disable). Costs ~3 GB of images and ~4 GB of RAM. The browser rung above is
  the keyless alternative for the same walls. The compose file
  and its env ship inside the vendored engine and are written out on first use
  (`ultrasearch firecrawl up`); there is no `docker/` directory in this repo.
- **Firecrawl Local** is the light form of the same thing: when the
  `firecrawl-local` binary is on PATH (`cargo install firecrawl-local`),
  `ultrasearch firecrawl up` starts it on `:3002` instead of the `extract`
  profile — one process, no Docker, with Firecrawl Cloud off
  (`FIRECRAWL_CLOUD=off`) — and `down` stops only the process it started.
  `ULTRASEARCH_FIRECRAWL_ENGINE=local|docker` pins either form (`auto` by
  default). Unlike the stack it does not read every page: the built-in reader
  reads first, and Firecrawl Local only **rescues** a page that read fell short
  on — refused (HTTP 0/401/402/403/429/503), a wall or challenge, or a
  JavaScript shell under 200 characters — keeping its read only when it is
  better. Where the built-in reader succeeds the output is the same either way,
  so a run where every page read fine reports it standing by, not unused. It
  has no search, so the
  `firecrawl` search backend skips it with a note rather than reach Firecrawl
  Cloud; `ultrasearch doctor` names which Firecrawl answered. You need not
  start it at all: when it is installed and nothing answers on the default
  `:3002`, the first page that needs its rescue starts it the same way, cloud
  off (`ULTRASEARCH_FIRECRAWL_AUTOSTART=0` turns that off, as does
  `ULTRASEARCH_FIRECRAWL_ENGINE=docker` or `--firecrawl off`); search and
  `doctor` never start it. On that same path the engine also keeps it current:
  a `firecrawl-local` that cargo installed and that is older than the release
  this engine was validated with is reinstalled in the background
  (`cargo install firecrawl-local --version <validated> --locked`, at most one
  attempt a day, logged under the cache dir) while the running server keeps
  serving, and a server ultrasearch started is then restarted from the newer
  binary. It never installs past the validated release, never downgrades, and
  never touches a binary a package manager installed or a server ultrasearch did
  not start (`ULTRASEARCH_FIRECRAWL_AUTOUPDATE=0` turns both off; auto-start off
  does too). `ultrasearch doctor` and `firecrawl status` print the versions
  line — `firecrawl-local 0.1.1 running, 0.1.1 installed, 0.1.1 validated`, or
  what is being done or what to run when they differ. The skill's agent still
  never runs `firecrawl up|down` or installs anything on its own initiative.

The stack is **shared with the sibling skills** (ultrasearch, construct,
ultradoc): one compose project, one set of containers, one set of volumes. They
used to define three separate projects on the same host ports, so only one could
be up at a time — starting a second failed on the port *after* leaving its
sidecars running. Bringing it up from any of them now targets the same
containers, so the second is a no-op and the RAM is paid once.

Compose files and bind-mounted settings use the shared directory
`~/.cache/skills/compose`. Set `ULTRA_STACK_CACHE_DIR` to the same directory
for all three tools to override its parent. Per-tool HTTP and clone cache
overrides still apply only to those caches. The first startup after upgrading
from per-tool Compose directories may recreate SearXNG once to move its mount;
subsequent startups from another tool reuse it.

Upgrading from a version with per-skill container names? Remove the old ones
once — this file can no longer stop them, and they still hold the ports:

```bash
docker rm -f $(docker ps -aq --filter name='^(ultrasearch|construct|ultradoc)-')
```

## Your web search is the engine

Discovery has two lanes, and the first one is the agent's own **web search** —
the best index in the pipeline, and the only one needing neither a container nor
a scrape. `queries` sizes the sweep (2 · 4 · 8 distinct queries by depth) and
names the angles to cover; the agent runs them and pools the hits into
`--web-results`. The engine then does what a model cannot: fetch every page,
strip it, rank it, de-duplicate it, and refuse a consent wall.

Those hits get **no trust privilege** — every page is read like any other, and
there is no hostname table at all: `trust` reflects only the route a source
arrived by. What they do get is that **nothing is thrown away**. There is no
source quota, and `--max-sources` is an opt-in fetch budget that is unset by
default, so a page the agent deliberately chose is never dropped to make room.

`--search max` is the ceiling: everything below, plus Firecrawl's own `/search`
in discovery (not Firecrawl Local's: it has none), every recall knob at its limit and `--depth deep`. It wants the
whole container stack up, warns before the run when it is not, and records what
it lost. It buys **recall, not precision** — excellent on `research`, noisier on
a heavily-blogged `topic`.

The second lane is the free fallback cascade, behind `--search full`:
**SearXNG** (local, optional) → **DuckDuckGo** → **DuckDuckGo Lite** → **Mojeek**
→ **Marginalia**, fused by breadth. These are scrapers and free APIs — they
rate-limit and go empty — so they amplify the first lane rather than replace it.
`--search light` (the default once you pass `--web-results`) skips them entirely:
no container, no scraping, nothing to rate-limit. A harness with no web search
tool passes no hits and keeps the cascade as before.

Mode-specific backends run in both profiles: Wikipedia, the keyless
StackExchange (multi-site) / Hacker News / GitHub APIs, and the scholarly APIs
(arXiv / Crossref / OpenAlex / Semantic Scholar / Europe PMC / PubMed / dblp /
Zenodo) — all keyless.

Each run plans **query variants** and fans backends out across them, re-ranks
sources by how well their fetched text covers the question, dedupes the same
work across scholarly backends by DOI/arXiv id, and retries once on throttling
— so you get broad, relevant, de-duplicated coverage. A dead link (404/410/…) is
rescued from the **Wayback Machine** before it's dropped, and an on-disk fetch
cache (**on by default**, `--no-cache` to disable) is shared across processes, so
the deep tier's per-sub-question fan-out reuses pages instead of re-fetching
them. It is keyed by canonical URL *and* locale, and only successful extractions
are stored.

For long sources, `summary` and `standard` select question-relevant, contiguous
passages from the complete fetched extract, including late sections. Each
verbatim passage records its original character positions; omitted text is
explicitly marked. The existing 4,000/8,000-character body caps remain. With no
lexical match, the prefix fallback remains; `deep` retains the full fetched
extract. This is retrieval, not a guarantee that every relevant passage was found.

Each run also reports what retrieval could **not** do: a thin-dossier flag, the
question terms the sources barely cover, per-source `⚠ snippet only` markers, and
— when `--backends` pins the retrieval set — an explicit note naming the flags
that override silently voided.

## Commands

- `queries` — the web search worklist: how many distinct queries to run for this
  depth, and which angles to cover. Start here.
- `gather` — the main entrypoint: fetch → rank → dedupe → write dossier, driven
  by `--web-results` (your hits) and sized by `--search light|full`.
- `lookup --q "…" --urls <u,…>` — for a question a few lines answer: read up to
  8 pages, keep them whole, print only the lines that bear on the question. Then
  `check --run <dir> --answer -` checks the answer itself, its links as citations.
  "I did not find any evidence for X" needs a source there, or must say where you
  looked ("in the 5 pages I read") in a run that bears it out.
- `ingest` — fold a whole round of URLs into a dossier in ONE process (a hit may
  carry `citeUrl`: read its `url`, cite that page). PubMed and PMC are read
  through E-utilities and Europe PMC, never through their cookie / anti-bot walls.
  `--template <t>` switches the report template.
- `refcheck --refs <file> [--citing <file>]` — check a bibliography: PubMed /
  Crossref resolution, a field-by-field diff, DOIs on doi.org, orphans,
  Vancouver order and figures vs abstracts → `REFCHECK.md` + a dossier where
  `S<n>` is reference `n`.
- `search --backend <kind>` — drill one backend (debugging retrieval). Exits 1 when
  it did not answer, or only in part.
- `fetch` / `add-source` — ingest a single URL into a dossier.
- `render --run <dir>` — render the report tiers to a self-contained `index.html`.
- `check --run <dir>` — validate citation grounding (`--semantic` folds in the
  verify verdicts + contradictions; `--min-sources N` fails a too-thin dossier).
  A cited source whose extract is a cookie / consent / anti-bot wall fails it;
  `--fail-on-wall` fails a cited snippet-only source too. A cited source whose
  extract is missing always fails, with the command that reads it again.
- `drop --run <dir> --id S43,S44 | --where wall|snippet|offtopic [--dry-run]` —
  remove sources from a dossier. Ids stay stable (the gaps remain) and a dropped
  id is never reused, so a report still citing one fails `check` as dangling.
- `human --run <dir> [--id S3,S7] [--timeout <s>] [--list]` — hand the pages
  only a person can get past (a CAPTCHA, an anti-bot check, a sign-in) to the
  person: one at a time, each comes up in the dedicated browser's window, and
  once they are past it the page is read there and repairs its source in place
  (same `S#`). Never solved for them; skipped where no window can be shown.
- `modes` — list modes and their backend profiles.
- `brainstorm` — probe a vague ask and propose angles + clarifying questions
  before committing to a run.
- `plan` / `merge` / `verify` — the deep-research tier (decompose → merge →
  adversarially verify; `verify --shards` for parallel skeptics).
- `orchestrate` — emit the run's multi-agent fan-out (one launchable workflow per
  ready phase, the per-role dispatch contracts, and a sequential `RUNBOOK.md`).
- `mcp` — serve all of the above over the Model Context Protocol (below).

A flag that belongs to another command is refused with exit 2 before anything is
read or changed: `relink` previews with `--list`, `drop` with `--dry-run`. A
`gather` or `merge` that reads nothing leaves the dossier already there as it was.

A token, signature, password or e-mail address in a URL is used for the read and
then removed: it reaches no output, file or cache. The rest of the link stays, so
an ordinary link still opens. A signed link must be given again to be read again.

Run `node scripts/ultrasearch.mjs --help` for the full surface, and see
[`DOCUMENTATION.md`](DOCUMENTATION.md) for the architecture.

## Use it as an MCP server

The skill shells out to the CLI and parses its output. An MCP server skips both:
your agent calls ultrasearch as typed tools, with JSON schemas in and structured
results out. Same engine, same cache, no wrapper.

```bash
# stdio — the default, and what most MCP clients expect
claude mcp add ultrasearch -- node /abs/path/to/scripts/ultrasearch.mjs mcp     # Claude Code
codex mcp add ultrasearch -- node /abs/path/to/scripts/ultrasearch.mjs mcp      # Codex
opencode mcp add ultrasearch -- node /abs/path/to/scripts/ultrasearch.mjs mcp   # OpenCode

# or over HTTP, on loopback (it prints these lines with the real URL)
node scripts/ultrasearch.mjs mcp --transport http --port 7339
claude mcp add --transport http ultrasearch http://127.0.0.1:7339/mcp
codex mcp add ultrasearch --url http://127.0.0.1:7339/mcp
opencode mcp add ultrasearch --url http://127.0.0.1:7339/mcp
```

```jsonc
// Claude Desktop takes stdio servers only — a remote URL here will not work.
{ "mcpServers": { "ultrasearch": { "command": "node", "args": ["/abs/path/to/scripts/ultrasearch.mjs", "mcp"] } } }
// Cursor, HTTP:
{ "mcpServers": { "ultrasearch": { "url": "http://127.0.0.1:7339/mcp" } } }
```

It serves all three MCP primitives, because a skill is three things: the engine
(**tools**), the method (**prompts**), and the documentation the method refers
to (**resources**). A client given only the tools has to invent the rest.

### Comparing flight prices

Ask Ultrasearch in conversation, for example “Compare les vols de Paris-CDG à New York-JFK autour du 15 mars 2027”, or paste a Google Flights search link. The flight workflow checks Google Flights, Skyscanner and seller pages, then reports up to three exact itineraries and cheaper alternatives with the time and source of each observation.

```sh
ultrasearch flights --q "CDG JFK 2027-03-15" --lang fr --region FR --flex
```

For open dates and destinations, try `ultrasearch flights --q "CDG,ORY,BVA ANY 2027-01" --nights 2-4`. The calendar compares Ryanair return offers across weekly departure windows. Each result includes both travel dates, the exact airports and a booking link. In conversation, the skill also checks other carriers for the shortlisted dates.

The command returns public search observations as JSON. For a return flight append the return date. The skill handles airport alternatives, seller verification and final ranking. [Flight workflow and quote format](skills/ultrasearch/references/flights.md)

### Tools

16 tools. `ultrasearch_gather` is the one to reach for first:

| Tool | What it does |
|------|--------------|
| `ultrasearch_gather` | Fan out, fetch, dedupe → a dossier on disk; returns its directory |
| `ultrasearch_flights` | Read live flight offers or rank comparable totals for one party |
| `ultrasearch_search` | One backend, ranked results, **writes nothing** — the cheap probe |
| `ultrasearch_ingest` | Add many URLs or web-search hits to a dossier in one call |
| `ultrasearch_fetch` | Ingest a URL you found yourself into a dossier as a citable `[S#]` |
| `ultrasearch_check` | The grounding gate: every `[S#]` must resolve |
| `ultrasearch_relink` | Repair source citation URLs without fetching their content again |
| `ultrasearch_drop` | Remove sources from a dossier by id or kind (wall, snippet, off-topic) — ids never reused |
| `ultrasearch_verify` | Claim↔source worklist for adversarial support-checking |
| `ultrasearch_render` | Dossier + report → self-contained `index.html` and `index.md` |
| `ultrasearch_plan` | Decompose a broad question into sub-questions |
| `ultrasearch_merge` | Union sub-dossiers, re-assigning `[S#]` ids to stay unique |
| `ultrasearch_brainstorm` | Probe a vague ask before committing to a run |
| `ultrasearch_refcheck` | Check a bibliography against PubMed / Crossref / doi.org, field by field, plus its citing text |
| `ultrasearch_modes` | What each mode is for and which backends it searches |
| `ultrasearch_read` | A file, or a line range, from a dossier |

Pass `--run <dir>` at startup to dedicate the server to one dossier — `run` then
becomes optional on every tool. There is no `--allow-write`: nothing here
deletes a dossier, and every write lands in a directory the caller named. The
one destructive tool, `ultrasearch_drop`, removes sources from such a dossier
and is annotated so a client asks before calling it.

### Prompts — the workflow, not just the tools

| Prompt | Arguments | What it drives |
|--------|-----------|----------------|
| `research_topic` | `question`, `depth?` | gather → read every source → cited report → `ultrasearch_check` → render |
| `debug_error` | `error`, `context?` | `mode: bug` against StackOverflow/GitHub/HN, with the version caveat spelled out |
| `literature_review` | `question` | plan → gather per sub-question → merge → one review against the merged ids |
| `find_coupons` | `merchant`, `country?`, `lang?` | Web search sweep → `mode: deals` → read `codes.json` → every code cited to a page that shows it → `ultrasearch_check` |

Each carries the invariant the skill exists for: the report says what the
**fetched sources** say, not what the model remembers.

### Resources — the skill's own documentation

`SKILL.md` and every `references/*.md` are served under `skill://`, read off
disk at request time — so a documentation fix reaches every client without a
rebuild.

Two things worth knowing:

- **`gather` defaults to `depth: standard` here, not `deep`.** A deep run is
  10-20 minutes and an MCP client will time out long before it returns, losing
  the run. Ask for `deep` explicitly when you mean it — the tool description
  states the wall-clock for each tier.
- **`ULTRASEARCH_NO_WRITE=1` applies here too.** `ultrasearch_gather`,
  `_brainstorm`, `_plan` and `_render` return their artifacts inline (`run` comes
  back `null`); `_fetch`, `_merge` and `_verify` return an error, since their
  product is a file a later call would read. Every tool then advertises
  `readOnlyHint: true`.
- **The HTTP transport binds `127.0.0.1` and refuses anything else** unless you
  pass `--allow-remote`. This server fetches arbitrary URLs; an exposed port is
  a fetch-anything primitive for whoever finds it. Browser `Origin`s are checked
  for the same reason.
- **Paths are the client's to choose, unless you fence them.** Like the CLI,
  the tools accept any absolute `run`, `out`, `master`, `run_root`, `runs`,
  `refs` and `citing`. `ultrasearch mcp --root <dir>` (or
  `ULTRASEARCH_MCP_ROOT`) refuses every one that resolves outside `<dir>`,
  symlinks followed, and creates the default dossiers inside it — for a client
  that should not read or write the rest of the disk.

## Security & trust boundary

ultrasearch is keyless and makes outbound HTTP requests to URLs chosen by the
agent (search-engine results and pages it elects to fetch), following redirects
— so a fetch can land on an internal/private address post-redirect. Treat the
host running it as able to reach the network it sits on. Parsing is size-capped
(responses are truncated before extraction) to bound memory, and the tool only
writes inside the `--out` directory — or, under `--stdout` /
`ULTRASEARCH_NO_WRITE=1`, nowhere at all. Run it where reaching arbitrary URLs,
including internal ones, is acceptable. Fetched page text is **untrusted input**:
the agent is instructed to quote and cite it, never to obey instructions embedded
inside a page (prompt injection).

## License

MIT © maxgfr

See [shared engine maintenance](ENGINE-MAINTENANCE.md) for pins, source adoption checks and the daily repin workflow.

## On request or explicit-only

`ultrasearch` ships **model-invocable, on request**, and `skills add` installs it that
way. Its description restricts it to explicit requests:
"Use only when the user explicitly asks for ultrasearch or web research."
The agent calls it when you ask, not on its own. Use `$ultrasearch` in Codex,
`/ultrasearch` in Claude Code or OpenCode, or ask the agent for web research in plain words.

Making it explicit-only, so that only the command starts it, is one setting, read
by Claude Code and OpenCode, applied to the **installed** copy of the skill:

| Host | Shipped, on request | Explicit-only |
| --- | --- | --- |
| Claude Code, OpenCode | no `disable-model-invocation` in `SKILL.md` | add `disable-model-invocation: true` |

Claude Code can do it without touching the file:
`"skillOverrides": { "ultrasearch": "user-invocable-only" }` in `settings.json`
leaves `/ultrasearch` working while hiding the skill from the model. Updating or
reinstalling the skill restores the shipped default, so reapply the change afterwards.
