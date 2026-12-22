# Operations

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Done. Warnings may still be printed. `gather` with usable sources also exits 0 when an engine failed or answered only in part: read its `unanswered:` and `partial:` lines (`manifest.json` and `DOSSIER.md` keep them). |
| 1 | `gather`: no source at all; the output says how to recover. `gather`, `merge`: nothing was read, so the dossier already in the directory was left as it was. `search`: the engine did not answer, or only in part; what it returned is still printed. `gather`, `merge`: the directory already holds a report (`--force` overrides). `check`, `verify --apply`: the report failed. `refcheck`: no readable reference list, a directory it did not write, or a registry that did not answer (`INCOMPLETE:`). `drop`: an unknown `--id` (the others are dropped). Any command: a bad flag, or a directory locked too long by another process. |
| 2 | A flag that belongs to another command (`relink --dry-run`, `drop --list`): refused before anything is read or changed. `check --answer` with `--semantic` or `--require-verify`. A command that must write, under `--stdout`. `orchestrate`: no run directory, or a phase whose worklist does not exist. `render --stdout --no-md`: nothing to print. |

## Containers and helpers

Every run works without them; an absent helper is skipped in silence. `doctor` shows what is available, and why the browser is off when it is.

| Helper | Command for the user | Cost | Gain |
|---|---|---|---|
| SearXNG | `ultrasearch searxng up` | one small container on `:8888` | a free search engine for `--search full` |
| Firecrawl (Docker) | `ultrasearch firecrawl up` | about 3 GB of images, 4 GB of RAM, `:3002` | reads every page in a browser; also searches with `--search max` |
| Firecrawl Local | the same command when `firecrawl-local` is on PATH | one process on `:3002`, cloud off | reads only the pages the built-in reader could not |

Starting or stopping them is the user's decision (rule 3 of SKILL.md). One start needs nothing from you: an installed `firecrawl-local` starts itself, cloud off, when a page needs it, and a copy installed with cargo is kept at the validated release. Two variables below turn this off.

## Browser

Pages that are refused, walled or empty are read in a separate Chrome or Brave with its own profile (`~/.ultrasearch/browser`), never the user's. `--browser fallback` is the default when a browser and a screen exist, `always` reads every page this way (slow), `off` never opens one. It accepts no consent wall and solves no challenge. It is off by default under `--stdout`. The window closes when the command ends.

A `gather` without `--web-results` is taken for a person at the terminal, and may show a dialog about blocked pages. Runs with `--web-results`, `ingest` and `fetch` ask nobody and print the `walled:` list instead.

## Cache and parallel runs

Page texts are cached for 24 hours and shared between processes; searches never are. `--no-cache` reads everything live. Failed reads are not cached.

One process writes to a dossier at a time and the others wait, so parallel `fetch` calls are safe, but one `ingest` is faster. A lock left by a dead process is replaced.

Keep the default delays and `--concurrency` (6): these services are free, and shorter delays get the machine blocked.

## Offline rehearsal

`gather --backends fixture` builds a small dossier about rate limiting without any network. `search --backend generic --url "https://a,https://b"` prints pages and writes nothing.

## Output

`render` writes `index.html` (one file, works offline) and `index.md`. It understands headings, lists, tables, quotes, code, links, bold and italic. With `--out`, only the HTML goes elsewhere. `--json` gives machine-readable output on most commands; use it rather than parsing the `===== path =====` separators of `--stdout`, since page text can contain anything.

## Environment variables

| Variable | Default | Effect |
|---|---|---|
| `ULTRASEARCH_NO_WRITE` | unset | `1` is `--stdout` for every command |
| `ULTRASEARCH_SEARXNG` | `http://localhost:8888` | same as `--searxng` |
| `ULTRASEARCH_FIRECRAWL` | `http://localhost:3002` | same as `--firecrawl`; `off` disables it |
| `ULTRASEARCH_FIRECRAWL_ENGINE` | `auto` | `local` or `docker`: what `firecrawl up` starts. `docker` also stops the automatic start |
| `ULTRASEARCH_FIRECRAWL_AUTOSTART` | on | `0`: Firecrawl Local never starts itself |
| `ULTRASEARCH_FIRECRAWL_AUTOUPDATE` | on | `0`: a cargo-installed Firecrawl Local is never updated |
| `ULTRASEARCH_FIRECRAWL_KEY` | unset | key for a Firecrawl server that asks for one |
| `ULTRASEARCH_BROWSER_FETCH` | see above | same as `--browser` |
| `ULTRASEARCH_BROWSER_BIN`, `ULTRASEARCH_BROWSER_KIND` | unset | the browser file to run, or `chrome`, `brave`, `chromium`, `edge` |
| `ULTRASEARCH_BROWSER_TIMEOUT_MS` | 30000 | limit for one page in the browser |
| `ULTRASEARCH_BROWSER_CONCURRENCY` | 1 | pages at once in the browser (1-4) |
| `ULTRASEARCH_HUMAN_ASK` | `ask` | `always` or `never`: hand blocked pages to the person during a run |
| `ULTRASEARCH_HUMAN_ASK_TIMEOUT_MS` | 120000 | how long the dialog waits |
| `ULTRASEARCH_HUMAN_TIMEOUT_MS` | 300000 | time the person has per page; `0` waits for nobody during a run |
| `ULTRASEARCH_HARNESS_TIMEOUT` | 180 | seconds per call to another agent CLI |
| `ULTRASEARCH_HARNESS_MAX_READS` | 8 | pages handed to them per run |
| `ULTRASEARCH_HARNESS` | detected | name of the current one |
| `ULTRASEARCH_PDF_ENGINE` | all, in order | one of `pdf-inspector`, `anydoc`, `firecrawl`, `pdftotext`, `native`, `ocr` |
| `ULTRASEARCH_DOC_ENGINE` | all, in order | `anydoc`, `firecrawl`, or `none` |
| `ULTRASEARCH_NO_NPX` | unset | set: never download a converter with npx |
| `ULTRASEARCH_OCR_MAX` | 3 | scanned documents read per process; `0` disables OCR |
| `ULTRASEARCH_OCR_LANG` | `eng` | tesseract languages, such as `fra+eng` |
| `ULTRASEARCH_OCR_TIMEOUT_MS` | 300000 | limit for one scanned document |
| `ULTRASEARCH_NO_WAYBACK` | unset | set: no Wayback Machine for dead links |
| `ULTRASEARCH_CACHE_DIR`, `ULTRASEARCH_CACHE_TTL_MS` | temp folder, 24 h | page cache |
| `ULTRASEARCH_LOCK_WAIT_MS` | 600000 | wait for another process; `0` does not wait |
| `ULTRASEARCH_MCP_ROOT` | unset | same as `mcp --root`: keeps MCP clients inside one directory |
| `ULTRASEARCH_UA` | a desktop browser | User-Agent sent |
| `ULTRASEARCH_MAX_ATTEMPTS`, `ULTRASEARCH_RETRY_MS`, `ULTRASEARCH_PAGE_DELAY_MS`, `ULTRASEARCH_POLITE_DELAY_MS`, `ULTRASEARCH_BACKOFF_MS`, `ULTRASEARCH_BACKOFF_CAP_MS`, `ULTRASEARCH_NCBI_INTERVAL_MS` | 2, 600, 350, 400, 1000, 30000, 350 | retries and pauses between requests; for tests only, never lower them on a real run |

## Troubleshooting

Error messages say what to do. These cases are less obvious.

| Symptom | Cause and remedy |
|---|---|
| Thin dossier every time | Too few pages handed over, or the question's own words missing from them. Search with the vocabulary of the subject. |
| `--seed-domains` or `--rounds 2` did nothing | `--backends` cancels both. `--rounds 2` also needs `--search full`. |
| `check --semantic` always fails | `verify` was never applied, or the report changed since. |
| A stored link lacks its token | Access tokens, signatures, passwords and e-mail addresses in a URL are used for the read and never stored or printed. The other parameters stay. To read such a page again, give its full link again. |
| Verdicts land on the wrong claims | Old `verdicts*.json` files are still in the directory. |
| Firecrawl is up but not mentioned | Firecrawl Local shows `standing by` when no page needed it. |
| Many unrelated papers | `drop --run <RUN> --where offtopic`. Numbers are never reused, so a report citing a dropped source fails. |
| A browser window appeared | See Browser above; `--browser off`. |
| `human` skips every page | No screen or no browser. Run it on a machine that has both. |
