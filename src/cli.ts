import { searchFlights } from "./flights.js";
import { rankFlightOffers } from "./flight-offers.js";
import { basename, join, relative, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { realpathSync, existsSync, statSync, readdirSync, readFileSync } from "node:fs";
import {
  VERSION,
  ALL_MODES,
  ALL_DEPTHS,
  ALL_BACKENDS,
  ALL_WEB_ENGINES,
  ALL_SEARCH_PROFILES,
  ALL_BROWSER_MODES,
  ALL_TEMPLATES,
  DEPTH_CAPS,
  DEEP_CAPS,
  canonicalBackend,
} from "./types.js";

// Re-exported for scripts/verify-skill-bundle.mjs, which imports the built
// bundle and cross-checks the documented flag surface against these tables.
export { ALL_WEB_ENGINES, ALL_SEARCH_PROFILES };
import type {
  BackendKind,
  BrowserMode,
  Depth,
  GatherOptions,
  Manifest,
  ModeName,
  ReadAs,
  SearchProfile,
  TemplateName,
  WebEngine,
  WebSearchHit,
} from "./types.js";
import { parseWebResults } from "./backends/websearch.js";
import { newRunDir, runGather, ignoredByExplicitBackends, type GatherResult } from "./gather.js";
import { formatLookup, runLookup } from "./lookup.js";
import { partlyAnswered, runBackends, unanswered } from "./backends/registry.js";
import { getMode, listModes } from "./modes/registry.js";
import { buildSource, readDossier, upgradeLegacyManifest } from "./dossier.js";
import { extraFiles, extraSummaries } from "./extras.js";
import { addSource, addSources, addFiles, type IngestResult } from "./enrich.js";
import { loadRenderContext, writeHtml, writeReportMarkdown } from "./render.js";
import { answerHasNoVerdicts, runCheck, formatCheckReport } from "./check.js";
import { autoRelink, listIssues, relink } from "./relink.js";
import { DROP_WHERE, type DropWhere, dropSources, formatDropReport } from "./drop.js";
import { runPlan } from "./plan.js";
import { planQueries, formatQueryPlan } from "./queries.js";
import { runBrainstorm } from "./brainstorm.js";
import { runMerge } from "./merge.js";
import { applyVerdicts, capNotice, formatVerifyReport, runVerifyCounted } from "./verify.js";
import { PHASES, emitOrchestration, listPhasesFor } from "./orchestrate.js";
import {
  type CommandArgs,
  type ParsedArgs,
  canShowBrowserWindow,
  closeBrowserReads,
  openBrowserSession,
  parseArgs,
  DEFAULT_MAX_RESPONSE_BYTES,
  runStdioServer,
  startHttpServer,
  UsageError,
  setCacheMode,
} from "./engine.js";
import { closeBrowserOnSignal, resolveBrowserRung, withBrowserClosed } from "./browser.js";
import {
  HUMAN_TIMEOUT_DEFAULT_MS,
  handOffDuringRun,
  humanCandidates,
  humanHint,
  humanTimeoutMs,
  refusedForChallenge,
  runHuman,
  selectForHuman,
  webSearchHint,
  webSearchWorklist,
  type HumanCandidate,
  type HumanResult,
} from "./human.js";
import { HOST_READ_CAP, hostReadLines, humanCheckIn, type PageToRead, pagesToReadYourself } from "./human-check.js";
import { ultrasearchAdapter } from "./mcp/adapter.js";
import { isNoWrite, setNoWrite, takeArtifacts } from "./no-write.js";
import { probeServices, formatServices, stackControl, describeWebSearchLane } from "./services.js";
import { runRefcheck } from "./refcheck/index.js";
import { setDossierTemplate } from "./templates.js";
import { withDossierLock } from "./dossier-lock.js";
import { defaultRunOutside } from "./mcp/confine.js";
import { resolveHarnesses } from "./harness.js";
import { ACCEPTED_FLAGS, helpFor, PREVIEW_FLAG } from "./command-help.js";
import { redactText, redactUrl, withRedactedOutput } from "./redact.js";

// `--harnesses` for ingest / fetch: the other agent CLIs the wall rung may ask,
// resolved once per command. Never under --stdout (those commands refuse it).
async function harnessesFor(spec: string | undefined): Promise<string[]> {
  if (!spec || spec === "none") return [];
  const r = await resolveHarnesses(spec);
  for (const n of r.notes) process.stderr.write(`ultrasearch: ${n}\n`);
  return r.use;
}

export const HELP = `ultrasearch v${VERSION}
Turn web pages into numbered sources, and check that a report cites them
correctly. Your own web search finds the pages (--web-results); free search
engines and public APIs complete it. No API key.

'ultrasearch <command> --help' prints one command only.

Usage:
  ultrasearch flights (--url <google-flights-search> | --q "HAM CFE 2027-01-30 [return-date]") [--flex] [--adults 1] [--cabin economy|premiumeconomy|business|first] [--lang fr] [--compare-lang de] [--region DE]
  ultrasearch flights --q "CDG,ORY,BVA ANY 2027-01" [--nights 2-4]
  ultrasearch flights --offers <json-file|->    Rank observed seller and comparator quotes
  ultrasearch gather --q "<topic/question>" [--mode <m>] [--depth <d>] [--out <dir>] [--force] [options]
  ultrasearch lookup --q "<question>" (--urls <u,...> | --web-results <f.json|->) [--run <dir>] [--max-sources <n>] [--json]
  ultrasearch queries --q "<question>" [--mode <m>] [--depth <d>] [--lang <c>] [--json]
  ultrasearch search --backend <kind> --q "<query>" [options]
  ultrasearch fetch  --url <u> --out <dossier-dir> [--q "<question>"] [--title <s>] [--cite-url <page>] [--harnesses <spec>]
  ultrasearch ingest --run <dossier-dir> [--web-results <f.json|->] [--urls <u,...>] [--files <p,...>] [--template <t>] [--harnesses <spec>] [--json]
  ultrasearch ingest --run <dossier-dir> --url <page> --text <file|-> [--as digest|verbatim]
  ultrasearch refcheck --refs <list.txt|.docx|.pdf|.bib> [--citing <text.md|.docx>] [--out <dir>] [--offline] [--force] [--json]
  ultrasearch render --run <dossier-dir> [--no-html] [--no-md]
  ultrasearch check  --run <dossier-dir> [--semantic] [--require-verify] [--strict-numerals] [--fail-on-wall] [--min-sources <n>]
  ultrasearch check  --run <dossier-dir> --answer <file|->
  ultrasearch relink --run <dossier-dir> [--list] [--id <S#> --url <page>] [--title <s>]
  ultrasearch drop   --run <dossier-dir> (--id <S#,...> | --where wall|snippet|offtopic) [--dry-run] [--json]
  ultrasearch modes  [--json]
  ultrasearch doctor [--run <dossier-dir>] [--json]
  ultrasearch mcp    [--transport stdio|http] [--run <dossier-dir>] [--root <dir>] [--port <n>] [--bind <addr>]
                     [--allow-origin <o,...>] [--allow-remote] [--max-response-bytes <n>]
  ultrasearch brainstorm --q "<vague question>" [--mode <m>] [--out <dir>] [--json]
  ultrasearch plan   --q "<question>" [--mode <m>] [--subquestions "a|b|c"] [--run-root <dir>] [--max-subquestions <n>]
  ultrasearch merge  --runs "<dir1,dir2,…>" --master <dir> [--q "<question>"] [--force]
  ultrasearch verify --run <dossier-dir> [--apply <files>] [--shards <n> --shard <i>] [--max-verify <n>]
  ultrasearch orchestrate --run <run-dir> [--phase gather|verify] [--eco] [--list] [--browser <m>]
  ultrasearch searxng   up | down | status
  ultrasearch firecrawl up | down | status
  ultrasearch browser open <url>
  ultrasearch human  --run <dossier-dir> [--id <S#,...>] [--timeout <s>] [--list] [--json]

Commands:
  flights  Read live prices for a route or a shared Google Flights search, or
           rank the quotes you read (--offers). Prints JSON, writes nothing.
  gather   Fan out the mode's backends, fetch + dedupe, write the evidence
           dossier (sources.json, sources/S#.md, DOSSIER.md, manifest.json).
           You then write SUMMARY/REPORT.md, run render, then check.
  lookup   For a question a few lines answer (a price, a date, one rule): read
           up to 8 pages, keep each one whole in a dossier, and print only the
           lines that bear on the question. Run it again with --run to add
           pages, or with another --q to print other lines of the same ones.
           Then 'check --answer'. No report, no render.
  queries  Print the web search worklist: how many DISTINCT queries to run for
           this depth, the mode's angles, and some starting points. Run them in
           your own web search and pass the hits to gather --web-results.
  search   Drill ONE backend and print ranked results (writes nothing). Exits 1
           when it did not answer, or only in part.
  fetch    Ingest ONE URL into an existing dossier (alias: add-source). Prints
           the new source id (S#).
  ingest   Ingest MANY URLs into an existing dossier in a single process — the
           batch form of 'fetch', and the way to top up a dossier from your own
           web search. Takes --web-results <f.json|-> or --urls <u,...>, and
           reports one outcome per URL (added / already there / refused).
           PubMed and PMC pages (and efetch URLs) are read through E-utilities
           and Europe PMC, never through their cookie / anti-bot walls.
  refcheck Check a bibliography: resolve every reference on PubMed (E-utilities)
           or Crossref, diff authors / title / NLM journal / year / volume /
           issue / pages / DOI field by field, check each cited DOI on doi.org,
           and — with a citing text (--citing, or the body of --refs itself) —
           list orphan references and calls, the Vancouver first-citation order,
           and every figure a citing sentence states that its abstract lacks.
           Writes refcheck.json + REFCHECK.md and a dossier in which source
           S<n> is reference n (verification template), so 'check' applies.
  render   Render the report tiers in a dossier to a self-contained index.html
           AND a consolidated index.md (both by default; --no-html / --no-md skip one).
  check    Validate citation grounding of SUMMARY/REPORT.md (--semantic
           also folds in the verify verdicts: fails on unsupported claims;
           --require-verify makes a missing/empty VERIFY.json a hard failure —
           the deep-tier exit gate; --min-sources <n> fails a too-thin dossier).
           A CITED source whose extract is a wall (cookie, consent, anti-bot)
           always fails, and so does one whose extract is missing; one holding
           only a snippet warns (--fail-on-wall fails).
           --answer checks the text the user will read instead of the report
           files: a link to a page of the dossier counts as its citation. The
           verdicts are about the report, so it takes no --semantic.
  relink   Repair source CITATIONS in place (no re-fetch, no network). Bare, it
           rewrites every source whose own text names where it lives (canonical
           link, DOI, arXiv id, PMID) and then prints what it could not prove.
           --list is the dry run. --id <S#> --url <page> folds in your answer.
  drop     Remove sources from a dossier: --id S43,S44 or --where wall |
           snippet | offtopic. Deletes their extracts and rewrites the index.
           Ids are stable — the gaps stay, and a dropped id is never reused, so
           a report still citing one fails 'check' as dangling. --dry-run lists
           what would go.
  mcp      Serve these commands to an MCP client, over stdio or http.
           --transport stdio|http (default: stdio) · --port, --bind: where http
           listens · --run: default dossier · --root: see Options.
  modes    List the report modes and their backend profiles.
  doctor   Report the state of the engine and its optional helpers: SearXNG,
           Firecrawl (and which one answers: firecrawl-local or self-hosted,
           whether firecrawl-local starts itself on first use, and its
           running, installed and validated versions),
           the browser rung, the PDF extractor ladder. The helpers are
           skipped in SILENCE when absent, so this is how you find out a
           container is up but unused, or a stronger PDF reader is missing.
           With --run <dossier-dir>, also says whether THAT run had a web search
           lane — a dossier built without one looks just like a good one.
  searxng | firecrawl  Manage the optional container: up | down | status.
           Starting or stopping one is the user's decision, never an agent's.
           Firecrawl is the Docker stack, or the firecrawl-local binary when it
           is on PATH, started with Firecrawl Cloud off
           (env ULTRASEARCH_FIRECRAWL_ENGINE=auto|local|docker). The Docker
           stack reads every page first; firecrawl-local only rescues a page
           the built-in reader could not read (refused, walled, a JS shell),
           and starts itself, cloud off, the first time one needs it on the
           default base (env ULTRASEARCH_FIRECRAWL_AUTOSTART=0 disables it).
           On that path a cargo-installed firecrawl-local older than the
           validated release is updated in the background, and a server
           ultrasearch started is restarted from it
           (env ULTRASEARCH_FIRECRAWL_AUTOUPDATE=0 disables it).
  browser  open <url>: open a page in the dedicated browser (~/.ultrasearch/browser)
           for YOU to deal with — the CAPTCHA or anti-bot check a read reported.
           The engine never solves one; once you have, the next read gets the page.
  human    Hand the pages of a dossier that need a person to the person: every
           ⛔ wall, and every snippet-only source whose read met a CAPTCHA, an
           anti-bot check or a sign-in wall. One at a time, each page comes up
           in the dedicated browser's window; once you are past the wall, the
           page is read from that window and repairs its source in place (same
           S#, like 'fetch' of a ⛔ source). Prints repaired / still walled /
           timed out / skipped per source. --list is the dry run; --id picks
           sources; --timeout is how long you have per page (default 300 s).
           Nothing is ever solved for you, and with no window to show (no
           display, a CI run) every page is skipped.
  brainstorm  Probe a vague/ambiguous question with a shallow keyless search and
           propose candidate angles + clarifying questions before a full run
           (writes BRAINSTORM.md / BRAINSTORM.json). Use when the ask is unclear.

Deep research (see references/deep-research-playbook.md):
  plan     Decompose a question into sub-questions (JSON) for the fan-out:
           run one 'gather' per sub-question, then 'merge'. With --run-root <dir>
           each sub-question carries a deterministic 'out' dir (<dir>/q1…) so you
           can dispatch one gather per sub-question without parsing stdout.
  merge    Union sub-dossiers into one master dossier with stable [S#] ids.
  verify   Emit a claim↔source worklist for adversarial verification, then
           (--apply <files>) gate on refuted/unsupported claims. --shards <n>
           --shard <i> writes shard i only (one skeptic subagent per shard);
           --apply accepts several verdict files (comma list or a directory).
  orchestrate  Emit the run's multi-agent orchestration from its CURRENT
           worklists: the agents/<role>.md dispatch contracts any host's
           subagents can run (gather fans out one gatherer per PLAN.json
           sub-question; verify fans skeptics over VERIFY.todo.json) + a
           sequential RUNBOOK.md, plus — optionally, for Claude Code's Workflow
           tool — one launchable <phase>.workflow.mjs per ready phase, under
           <RUN>/orchestration/. Subagents return fragments; the merge /
           verify --apply folds stay with you.

Options:
  --q, --question <s>  The topic or question. For 'flights': "HAM CFE 2027-01-30
                       [return-date]", or "CDG,ORY ANY 2027-01" for a month
  --mode <m>           ${ALL_MODES.join(" | ")}   (default: topic)
                       (checking a bibliography is the 'refcheck' command, not a mode)
  --template <t>       For gather / ingest: write the report to another template
                       than the mode's: ${ALL_TEMPLATES.join(" | ")}
                       (verification = verdict, reference-by-reference table,
                       discrepancies, not verifiable). Headings are free; 'check'
                       only expects an "Open questions" section.
  --depth <d>          ${ALL_DEPTHS.join(" | ")}            (default: standard)
  --backends <list>    Override the mode profile (comma-separated backend kinds)
  --flex               For 'flights': also search up to 3 days either side
  --nights <n|n-m>     For 'flights' with ANY: length of stay   (default: 2-4)
  --adults <n>         For 'flights': 1 to 9                     (default: 1)
  --cabin <c>          For 'flights': economy | premiumeconomy | business | first
  --compare-lang <c>   For 'flights': read the same search in this language too
  --offers <f|->       For 'flights': rank the quotes in this JSON file or stdin
  --backend <kind>     For 'search': the single backend to drill
  --queries <a|b|c>    Pipe-separated query variants to search with (overrides the
                       built-in planner; kept in dedup order, capped 2/4/6 by depth)
  --max-sources <n>    Opt-in FETCH budget: cap how many discovered candidates
                       get hydrated (for 'lookup': pages to read,
                       default 8). UNSET BY DEFAULT — every page discovery
                       finds is fetched, and every page fetched and found
                       on-topic is kept. Set it only to bound a run's cost;
                       whatever it leaves behind is reported, never silent.
  --per-source <n>     Cap results per backend           (default: per depth)
  --lang <code>        Search language (translate --queries to it)  (default: en)
  --region <cc>        Region/country for locale-aware search   (default: from lang)
  --searxng <url>      SearXNG base URL                  (env ULTRASEARCH_SEARXNG)
  --firecrawl <url>    Firecrawl base URL for browser-rendered page extraction;
                       "off" disables it   (env ULTRASEARCH_FIRECRAWL, default
                       http://localhost:3002, skipped when unreachable). A Docker
                       Firecrawl reads every page first; firecrawl-local only
                       rescues pages the built-in reader could not read, and an
                       installed one starts there on the first such page
  --browser <m>        ${ALL_BROWSER_MODES.join(" | ")}   the browser rung, for gather / search / brainstorm /
                       fetch / ingest / orchestrate / lookup: a real, separate Chrome or
                       Brave (own profile) renders the pages the built-in reader
                       cannot — JS shells, consent and anti-bot walls. A window
                       may appear during the run; it is closed when the command
                       ends. It never accepts a consent wall for you and never
                       solves a challenge.
                       fallback = only a page that was refused, walled or empty
                       always   = every web page (slow)
                       off      = never
                       (env ULTRASEARCH_BROWSER_FETCH; default: fallback when a
                       Chrome/Brave/Chromium/Edge is installed and a window can
                       be shown — macOS, Windows, Linux with a display — else
                       off; always off by default under --stdout, which writes
                       nothing, not even the browser's profile)
  --web-results <f>    YOUR OWN web search hits, as JSON: [{url,title,snippet}, …]
                       (a bare array of URLs, or '-' for stdin, also work). For
                       'ingest', a hit may add citeUrl: read the text from url,
                       cite that page (fetch --cite-url, per hit). This
                       is the main way to find pages.
  --search <p>         ${ALL_SEARCH_PROFILES.join(" | ")}   how wide discovery casts:
                       light = the web-search lane + the mode's API backends
                       full  = also fuse the keyless cascade + SearXNG
                       max   = the ceiling — full + Firecrawl's /search in
                               discovery, every recall knob at its limit, and
                               --depth deep unless you pin one. Wants the whole
                               container stack up and says so when it is not.
                       auto  = light when --web-results is given, else full
  --web-engine <e>     ${ALL_WEB_ENGINES.join(" | ")}
                       auto = resilient fallback cascade        (default: auto)
                       host = no keyless discovery: your own built-in web
                              search (--web-results) is the discovery
                              ('claude' is accepted as a deprecated alias)
  --pages <n>          Result pages to fetch per web engine (≤5; default: per depth)
  --web-breadth <n>    Web engines the auto cascade fuses   (≤5; default: per depth)
  --url <u,...>        URLs for the 'generic' backend / 'fetch' / 'relink', or
                       the shared Google Flights search for 'flights'
  --urls <u,...>       For 'ingest' / 'lookup': the URLs to add (alternative to --web-results)
  --text <file|->      For 'ingest', with --url: the text of ONE page that answered
                       with a human check, read with your own tools. Stored under
                       the page's [S#]; not a way past a sign-in or a paywall
  --as <how>           digest (default) | verbatim   how that text was obtained:
                       verbatim is the page's own words (browser page text, raw
                       content), digest a model's summary, which 'check' never
                       lets a quotation rest on
  --files <p,...>      For 'ingest': local documents to add — PDFs, office files
                       (.docx/.pptx/.xlsx/.odt/…) and plain text. Their contents
                       enter the dossier and any report rendered from it.
  --refs <file>        For 'refcheck': the reference list — a numbered Vancouver
                       list (.txt/.md, or the text of a .docx/.pdf, found under
                       its References heading) or a .bib file
  --citing <file>      For 'refcheck': the text that cites them (.md/.txt/.docx/.pdf)
  --offline            For 'refcheck': parse and read the citing text only — no
                       PubMed, Crossref or doi.org lookup
  --force              For 'gather' / 'merge' / 'refcheck': write into an --out
                       (--master) that already holds a REPORT.md/SUMMARY.md from
                       an earlier run. Refused without it: these commands number
                       the sources from S1, so the report there would cite the
                       wrong pages. The report is kept — rewrite and re-check it
  --cite-url <page>    For 'fetch': read the text from --url but CITE this page —
                       when you know the document an endpoint returns
  --id <S#>            For 'relink': the source to repoint. For 'drop': the
                       source(s) to remove (comma-separated). For 'human': the
                       source(s) to hand over (comma-separated)
  --timeout <s>        For 'human': how long you have to get past each page's
                       wall, in seconds                         (default: 300)
  --where <kind>       For 'drop': remove every source of a kind — wall (the
                       page was a cookie/consent/anti-bot wall), snippet (only
                       the search snippet is on file), offtopic (flagged by
                       gather as unrelated to the question)
  --dry-run            For 'drop': list what would be removed, change nothing
  --title <s>          For 'fetch'/'relink': override the source's title
  --since <date>       Recency hint where a backend supports it
  --exclude-domains <list>  Drop these hosts from results
  --seed-domains <list>     Also run a targeted site: search for these primary
                       hosts and rank them as primary (up to 3, comma-separated)
  --harnesses <spec>   Opt-in: other agent CLIs installed here also search the
                       run's queries and read pages every reader was refused —
                       none (default) | auto (every installed one but the
                       current harness) | a list: claude,codex,opencode. For
                       gather, ingest and fetch. Read-only, no shell, timed out
                       (ULTRASEARCH_HARNESS_TIMEOUT, seconds). Only a WALLED
                       page (401/403/429/503, a challenge) is handed over, up
                       to ULTRASEARCH_HARNESS_MAX_READS per run (default 8).
                       Text relayed by a model is marked relayed.
                       ULTRASEARCH_HARNESS names the current harness when its
                       markers are missing.
  --concurrency <n>    In-flight page-fetch concurrency      (default: 6)
  --rounds <n>         Retrieval rounds; 2 adds a gap-driven follow-up web
                       search for under-covered terms          (default: 1)
  --cache              (default; kept as an accepted no-op) Reuse the on-disk
                       fetch cache across runs — 24h TTL, keyed by canonical URL
                       + Accept-Language, successful extractions only
  --no-cache           Disable the on-disk fetch cache: every read is live — the
                       page and the landing-page fallback alike (the E-utilities
                       and Europe PMC text endpoints always are). A cached copy
                       that turns out to be a wall is re-read live even without it
  --out <dir>          Dossier output dir   (default: /tmp/ultrasearch/<slug>/<id>)
  --run <dir>          For lookup/render/check/verify/orchestrate: the run dir to operate on
  --root <dir>         For 'mcp': confine every path a client names (run, out,
                       master, run_root, runs, refs, citing) to this directory,
                       symlinks followed; default dossiers are created inside it
                       (also ULTRASEARCH_MCP_ROOT). Off by default
  --phase <name>       For 'orchestrate': emit one phase only — gather | verify
                       (exit 2 when its worklist does not exist yet)
  --eco                For 'orchestrate': emit only RUNBOOK.md + agents/*.md —
                       the explicit sequential low-token path
  --list               For 'orchestrate': print the phases + readiness as JSON.
                       For 'human': list the pages that need you, open nothing
  --no-html / --no-md  For 'render': skip index.html / the consolidated index.md
  --semantic           For 'check': also gate on the verify verdicts
  --require-verify     For 'check': fail if no adjudicated VERIFY.json (deep gate)
  --answer <file|->    For 'check': the answer to check, from a file or stdin.
                       [text](url) to a page the dossier holds is a citation;
                       "(unverified)" or "(my calculation)" marks what has none
  --strict-numerals    For 'check': fail (not warn) when a cited claim's numeral
                       is absent from every cited source extract
  --fail-on-wall       For 'check': also fail (not warn) when a cited source holds
                       only a snippet or a near-empty extract — a cited WALL
                       fails with or without this flag
  --min-sources <n>    For 'check': fail a dossier with fewer kept sources
  --stdout             Write NOTHING to disk; stream what would have been written
                       (env ULTRASEARCH_NO_WRITE=1 does the same globally). For a
                       read-only phase. gather → DOSSIER.md + every source
                       extract · brainstorm → BRAINSTORM.md · plan → PLAN.json ·
                       render → index.md (no HTML). merge / fetch / verify /
                       orchestrate / drop / human exit 2: they exist to leave
                       files behind.
                       No 'check' gate is possible without files — cite carefully.
  --json               Machine-readable output
  -h, --help           Show this help
  -v, --version        Show version

Deep-tier options (plan / merge / verify):
  --subquestions <a|b|c>    plan: override the sub-questions (pipe-separated)
  --max-subquestions <n>    plan: cap the decomposition       (default: ${DEEP_CAPS.maxSubQuestions})
  --run-root <dir>          plan: give each sub-question an out dir under <dir>
  --runs <d1,d2,…>          merge: the sub-dossiers to union
  --master <dir>            merge: the master dossier dir     (default: derived)
  --apply <spec>            verify: verdict file, comma list, or directory
  --shards <n> --shard <i>  verify: write only shard i of the worklist (0-based)
  --max-verify <n>          verify: cap claim↔source pairs    (default: ${DEEP_CAPS.maxVerify})

Grounding:
  'gather' writes the dossier; you write SUMMARY/REPORT.md citing sources
  like [S1], flagging your own knowledge as [M] or '> [model-hint]'. Then:
    ultrasearch render --run <dir>   # → index.html + index.md
    ultrasearch check  --run <dir>   # exit≠0 if a claim is ungrounded

A flag that belongs to another command exits 2 before anything is read or
changed. Tokens, signatures and passwords in a URL serve the read only: they are
removed from every output and file.
`;

export const COMMANDS = new Set([
  "lookup",
  "flights",
  "gather",
  "queries",
  "search",
  "fetch",
  "add-source",
  "ingest",
  "render",
  "check",
  "relink",
  "drop",
  "modes",
  "brainstorm",
  "plan",
  "merge",
  "verify",
  "orchestrate",
  "refcheck",
  "mcp",
  "doctor",
  "searxng",
  "firecrawl",
  "browser",
  "human",
]);
export const VALUE_FLAGS = new Set([
  "answer",
  "q",
  "question",
  "mode",
  "depth",
  "backends",
  "backend",
  "queries",
  "max-sources",
  "per-source",
  "concurrency",
  "rounds",
  "pages",
  "web-breadth",
  "out",
  "run",
  "lang",
  "region",
  "searxng",
  "firecrawl",
  "browser",
  "web-engine",
  "adults",
  "cabin",
  "nights",
  "compare-lang",
  "offers",
  "web-results",
  "search",
  "urls",
  "files",
  "text",
  "as",
  "url",
  "cite-url",
  "id",
  "since",
  "where",
  "exclude-domains",
  "seed-domains",
  "harnesses",
  "title",
  "subquestions",
  "runs",
  "master",
  "apply",
  "max-subquestions",
  "max-verify",
  "run-root",
  "root",
  "shards",
  "shard",
  "min-sources",
  "phase",
  "template",
  "refs",
  "citing",
  "timeout",
  // `mcp` only. The flag sets are global, so these are accepted (and ignored)
  // on every command — the same as --phase and --list already are.
  "transport",
  "port",
  "bind",
  "allow-origin",
  "max-response-bytes",
]);
export const BOOL_FLAGS = new Set([
  "json",
  "stdout",
  "no-html",
  "no-md",
  "semantic",
  "require-verify",
  "strict-numerals",
  "fail-on-wall",
  "cache",
  "no-cache",
  "eco",
  "list",
  "flex",
  "dry-run",
  "allow-remote",
  "offline",
  "force",
]);

function fail(message: string, code = 1): never {
  process.stderr.write(`ultrasearch: ${redactText(message)}\n`);
  process.exit(code);
}

function oneOf<T extends string>(name: string, value: string, allowed: readonly T[]): T {
  if (!(allowed as readonly string[]).includes(value)) {
    fail(`invalid --${name} "${value}" (expected: ${allowed.join(", ")})`);
  }
  return value as T;
}

/**
 * One parsed invocation.
 *
 * Kept as this repo's own name for `CommandArgs` so no call site changed when
 * the parser itself moved into the engine with webindex v1.15.0.
 */
export type Parsed = CommandArgs;

/**
 * Parse this CLI's argv against its own flag tables.
 *
 * The PARSER is the engine's as of v1.15.0 — it was the same validating loop in
 * every skill here, and the one place they had all independently got right was
 * refusing an unknown flag. What stays local is the part that is this tool's:
 * the tables above, and what help and version PRINT.
 *
 * The engine throws UsageError rather than exiting, so the exit code lives here
 * where the rest of this CLI's exit policy already does.
 */
export function parseCli(argv: string[]): Parsed {
  let parsed: ParsedArgs;
  try {
    parsed = parseArgs(argv, { commands: COMMANDS, valueFlags: VALUE_FLAGS, boolFlags: BOOL_FLAGS, commandFlags: ACCEPTED_FLAGS });
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    // A flag of another command is a wrong idea of what this one would do, a
    // preview above all: exit 2, with nothing read, written or deleted.
    const foreign = /^--([a-z-]+) does not apply to /.exec(e.message)?.[1];
    if (!foreign) fail(e.message);
    const preview = PREVIEW_FLAG[argv[0]!];
    fail(`${e.message}. Nothing was done.${preview && ["dry-run", "list"].includes(foreign) ? ` To see what ${argv[0]} would do: --${preview}.` : ""}`, 2);
  }
  if (parsed.kind === "help") {
    process.stdout.write(helpFor(HELP, parsed.command));
    process.exit(0);
  }
  if (parsed.kind === "version") {
    process.stdout.write(VERSION + "\n");
    process.exit(0);
  }
  return parsed;
}

function parseList(s: string): string[] {
  return s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

/**
 * The addresses of `--urls`. An address may hold a comma ("/doc,42.html"), so
 * only one that a new address or a space follows separates two of them.
 */
export function parseUrls(s: string): string[] {
  return s
    .split(/,\s*(?=https?:\/\/)|,\s+|\s+/i)
    .flatMap((x) => (/^https?:\/\//i.test(x) ? [x.replace(/,+$/, "")] : parseList(x)))
    .filter(Boolean);
}

// Resolve the `--apply` spec into a list of verdict files: a comma-separated
// list, or a directory (its `*verdict*.json` files, sorted — which naturally
// excludes VERIFY.todo.*.json / VERIFY.json), or a single file. Exported for tests.
export function resolveApplyPaths(spec: string): string[] {
  if (spec.includes(",")) return parseList(spec).map((x) => resolve(x));
  const abs = resolve(spec);
  if (existsSync(abs) && statSync(abs).isDirectory()) {
    const files = readdirSync(abs)
      .filter((f) => /verdict/i.test(f) && /\.json$/i.test(f))
      .sort()
      .map((f) => resolve(abs, f));
    if (!files.length) fail(`no verdict files (*verdict*.json) in directory ${abs}`);
    return files;
  }
  return [abs];
}

// Pure validation of the verify sharding flags (--shards N --shard I, 0-based).
// Returns the parsed pair or an error message; the CLI turns the message into
// `fail`. Exported so the boundary logic is unit-tested without driving main().
export function parseShardArgs(
  shardsRaw: string | undefined,
  shardRaw: string | undefined,
): { ok: true; shards?: number; shard?: number } | { ok: false; error: string } {
  let shards: number | undefined;
  if (shardsRaw !== undefined) {
    const n = Number(shardsRaw);
    if (!Number.isInteger(n) || n < 1) return { ok: false, error: `invalid --shards "${shardsRaw}" (expected an integer ≥ 1)` };
    shards = n;
  }
  let shard: number | undefined;
  if (shardRaw !== undefined) {
    const n = Number(shardRaw);
    if (!Number.isInteger(n) || n < 0) return { ok: false, error: `invalid --shard "${shardRaw}" (expected an integer ≥ 0)` };
    shard = n;
  }
  if (shards !== undefined && shard === undefined) return { ok: false, error: "--shards requires --shard <i> (0-based)" };
  if (shards === undefined && shard !== undefined) return { ok: false, error: "--shard requires --shards <n>" };
  if (shards !== undefined && shard !== undefined && shard >= shards) {
    return { ok: false, error: `--shard ${shard} is out of range for --shards ${shards} (use 0..${shards - 1})` };
  }
  return { ok: true, shards, shard };
}

// Read the `--web-results` payload: a file path, or "-" for stdin so a
// read-only phase can pipe its hits in without ever touching the disk.
export function readWebResultsPayload(spec: string): string {
  if (spec === "-") {
    try {
      return readFileSync(0, "utf8");
    } catch {
      fail("--web-results -: could not read stdin");
    }
  }
  const abs = resolve(spec);
  if (!existsSync(abs)) fail(`--web-results file not found: ${abs}`);
  try {
    return readFileSync(abs, "utf8");
  } catch (e) {
    fail(`--web-results: could not read ${abs} (${(e as Error).message})`);
  }
}

/** The text `check --answer` reads: a file, or "-" for stdin. */
function readAnswer(spec: string): string {
  if (spec !== "-" && !existsSync(spec)) fail(`--answer file not found: ${spec}`);
  const text = readFileSync(spec === "-" ? 0 : spec, "utf8");
  if (!text.trim()) fail(`--answer ${spec} is empty`);
  return text;
}

// `claude` is the pre-rename spelling of the `host` lane: still accepted, with
// a one-line nudge toward the current name.
function canonicalLabel(flag: string, value: string): string {
  const name = canonicalBackend(value);
  if (name !== value) process.stderr.write(`ultrasearch: ${flag} ${value} is deprecated — use ${name} (same behaviour).\n`);
  return name;
}

function parseBackends(s: string, flag = "--backends"): BackendKind[] {
  const out: BackendKind[] = [];
  for (const raw of parseList(s)) {
    const t = canonicalLabel(flag, raw);
    if (!(ALL_BACKENDS as readonly string[]).includes(t)) {
      fail(`unknown backend "${t}" (use: ${ALL_BACKENDS.join(", ")})`);
    }
    if (!out.includes(t as BackendKind)) out.push(t as BackendKind);
  }
  if (out.length === 0) fail(`${flag} resolved to nothing`);
  return out;
}

// --- no-write (--stdout) ---------------------------------------------------

// Commands whose whole purpose is to leave something on disk for a LATER process
// to read: a master dossier, a new [S#] in an existing one, a worklist skeptic
// subagents open, a workflow script the harness launches BY PATH. Streaming
// those to stdout would produce output nobody can act on, so they refuse instead
// of pretending to work. This is policy, not safety — the gate in no-write.ts
// already guarantees nothing is written either way.
export const NO_WRITE_REFUSED: Record<string, string> = {
  merge: "it unions the sub-dossiers into a master dossier on disk",
  fetch: "it adds a new [S#] to a dossier on disk",
  "add-source": "it adds a new [S#] to a dossier on disk",
  ingest: "it adds new [S#] entries to a dossier on disk",
  lookup: "it keeps the pages it read in a dossier on disk, for 'check --answer'",
  relink: "it rewrites a source's url in a dossier on disk",
  drop: "it removes sources from a dossier on disk",
  verify: "it emits a worklist for skeptics to read from disk (and --apply folds their verdicts back into it)",
  orchestrate: "it emits workflow scripts and agent contracts the harness opens by path",
  refcheck: "it writes refcheck.json, REFCHECK.md and a dossier of the resolved references",
  human: "it repairs sources in a dossier on disk, and opens a browser that writes its profile",
};

// The brief each command leads with, in the order a reader wants them. Only one
// is ever present per run; the source extracts slot in after it.
const STDOUT_BRIEF = ["DOSSIER.md", "BRAINSTORM.md", "PLAN.json", "index.md"];

function sourceNum(rel: string): number {
  return Number(/^sources\/S(\d+)\.md$/.exec(rel)?.[1] ?? 0);
}

// Stream the artifacts the run would have written. Text form prints a CURATED
// set — sources.json and manifest.json only restate DOSSIER.md for a reading
// agent, at real token cost — while --json carries every artifact losslessly.
//
// The `===== path =====` delimiter is for READING, not parsing: fetched page
// text is untrusted (rule 1 of SKILL.md) and could itself contain such a line. --json
// is the form to parse.
function emitArtifacts(dir: string, asJson: boolean, extra: Record<string, unknown> = {}): void {
  const artifacts = takeArtifacts().map((a) => ({ rel: relative(dir, a.path) || basename(a.path), content: a.content }));

  if (asJson) {
    const files: Record<string, string> = {};
    for (const a of artifacts) files[a.rel] = a.content;
    // `dir` is null on purpose: naming a path that was never created is a trap.
    process.stdout.write(JSON.stringify({ dir: null, ...extra, artifacts: files }, null, 2) + "\n");
    return;
  }

  const at = (rel: string) => artifacts.find((a) => a.rel === rel);
  const shown = [
    ...STDOUT_BRIEF.map(at),
    ...artifacts.filter((a) => sourceNum(a.rel) > 0).sort((a, b) => sourceNum(a.rel) - sourceNum(b.rel)),
    ...extraFiles().map(at),
  ].filter((a): a is { rel: string; content: string } => a !== undefined);

  const out = shown.map((a) => `===== ${a.rel} =====\n${a.content.endsWith("\n") ? a.content : a.content + "\n"}`);
  if (out.length) process.stdout.write(out.join(""));
}

function num(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  // Floored BEFORE the test: 0.5 is positive, and 0 is what it would become.
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) fail(`invalid --${name} "${raw}"`);
  return n;
}

// Pure report for the gather command: 0 retrieved sources is a FAILED
// acquisition, not a happy path — an agent must never be told to "write the
// tiers" over an unusable dossier. Exit 1 + the bridge protocol instead.
export function gatherReport(r: GatherResult, options: GatherOptions): { lines: string[]; exitCode: 0 | 1 } {
  const used = r.manifest.backendsUsed.join(", ") || "none";
  const head = [
    `ultrasearch: ${r.sources.length} source(s) for "${options.question}"`,
    `  mode:     ${options.mode} · depth: ${options.depth}`,
    `  backends: ${used}`,
    // Never advertise a directory that --stdout deliberately did not create.
    options.stdout ? `  dossier:  --stdout — nothing written; the dossier is on stdout` : `  dossier:  ${r.dir}`,
  ];
  const silent = [...(r.manifest.unanswered ?? []).map((u) => `  no answer: ${u.why}`), ...(r.manifest.partial ?? []).map((u) => `  partial:  ${u.why}`)];
  if (r.sources.length === 0) {
    // The recovery order follows the engine hierarchy: the agent's own web search
    // first (strongest index, no infra), the keyless engines second. Telling an
    // agent to re-roll the dice on a scraper before it has tried the tool in its
    // own hand is what made web search a last resort in the first place.
    const noLane = !options.webResults?.length;
    // The pages of an earlier run are worth more than the failure of this one.
    const nothing = r.kept
      ? `  NOTHING READ — the dossier already in ${r.dir} was left as it was: ${r.kept.sources} source(s)${r.kept.question ? ` on "${r.kept.question}"` : ""}. This run added nothing to it. To go further`
      : `  EMPTY DOSSIER — retrieval returned nothing usable. Do NOT write tiers over this${silent.length ? ", nor conclude that nothing exists: the engines above never answered" : ""}. Recover it`;
    return {
      exitCode: 1,
      lines: [
        ...head,
        ...silent,
        `${nothing}:`,
        noLane
          ? `    1. run YOUR OWN web search and feed it back: ultrasearch gather --q "…" --web-results <hits.json>`
          : `    1. widen the lane: more/other web search queries → a bigger --web-results, or --search full to fuse the keyless engines`,
        options.stdout
          ? `    2. or read the pages your web search found directly — \`fetch\`/\`ingest\` need a dossier on disk.`
          : `    2. or pin what you found: ultrasearch ingest --run ${r.dir} --web-results <hits.json>`,
        `    3. after two empty attempts, stop and report the gap; never invent a source.`,
      ],
    };
  }
  // Which discovery engines actually produced results — the honest, post-hoc
  // answer to "which keyless backends are up?", at zero extra network cost.
  const fused = r.manifest.enginesFused ?? [];
  // --backends silently voids several flags; say so rather than lose recall quietly.
  const ignored = ignoredByExplicitBackends(options);
  const under = r.manifest.coverage?.under ?? [];
  const offTopicIds = r.sources.filter((s) => s.offTopic).map((s) => s.id);
  // Pages behind a wall or a human check (a CAPTCHA, a sign-in): first the web
  // search worklist — another copy is usually one search away — then, once, the
  // command that hands what is still walled to the person.
  // The few of them a human check stopped and the answer needs go to the agent's
  // own reader first (human-check.ts), and are not listed twice.
  const toRead = pagesToReadYourself(r.dir, r.sources, r.manifest);
  const hostRead = hostReadLines(r.dir, toRead, { stdout: !!options.stdout });
  const worklist = webSearchWorklist(r.dir, r.sources, r.manifest, { stdout: !!options.stdout, except: new Set(toRead.map((p) => p.url)) });
  const needHuman = options.stdout ? 0 : humanCandidates(r.sources, r.manifest).length;
  // Say which lane drove discovery, and say it when there was none: an agent
  // that owns a web search tool and did not use it should learn that from the
  // run, not from re-reading the docs.
  const ws = r.manifest.webSearch;
  const laneLine = ws?.supplied
    ? `  websearch: ${ws.supplied} hit(s) supplied → ${ws.kept} kept${ws.rejected ? ` (${ws.rejected} rejected)` : ""}`
    : `  websearch: none supplied — pass your own hits with --web-results <f.json> for the strongest lane`;
  return {
    exitCode: 0,
    lines: [
      ...head,
      ...(r.manifest.searchProfile ? [`  search:   ${r.manifest.searchProfile}`] : []),
      laneLine,
      ...(fused.length ? [`  engines:  ${fused.join(", ")} (fused)`] : []),
      ...silent,
      ...(ignored.length ? [`  IGNORED:  ${ignored.join(", ")} — --backends bypasses the cascade, seed-domain and gap rounds`] : []),
      ...(under.length ? [`  weak:     ${under.slice(0, 6).join(", ")} — enrich these before ${options.stdout ? "answering" : "writing"}`] : []),
      // Named here as well as in DOSSIER.md: a 42-source dossier whose six arXiv
      // papers are unrelated should not need reading end to end to find them.
      ...(offTopicIds.length
        ? [
            `  offtopic: ${offTopicIds.slice(0, 8).join(", ")}${offTopicIds.length > 8 ? ", …" : ""} — probably unrelated` +
              (options.stdout ? "" : `; clear them: ultrasearch drop --run ${r.dir} --where offtopic`),
          ]
        : []),
      ...(hostRead.length ? [`  check:    ${hostRead[0]}`, ...hostRead.slice(1).map((l) => `            ${l}`)] : []),
      ...(worklist.length ? [`  walled:   ${worklist[0]}`, ...worklist.slice(1).map((l) => `            ${l}`)] : []),
      ...(needHuman ? [`  human:    ${needHuman} page(s) need a human: ultrasearch human --run ${r.dir}`] : []),
      // What the mode's extras found (the codes to try, for deals), up front.
      ...extraSummaries(r.sources, r.manifest).flatMap((s) => s.lines),
      ...(options.stdout
        ? [
            `  next:     the dossier and every source extract are on stdout — answer inline, citing [S#].`,
            `            NO 'check' gate exists without files: never state anything the extracts do not say.`,
          ]
        : [
            `  next:     read ${r.dir}/DOSSIER.md, write SUMMARY/REPORT.md (cite [S#]), then:`,
            `            ultrasearch render --run ${r.dir} && ultrasearch check --run ${r.dir}`,
          ]),
    ],
  };
}

// The browser rung for this command: the validated --browser flag, else
// ULTRASEARCH_BROWSER_FETCH, else the detected default. Resolved ONCE and passed
// to every read explicitly.
export function browserMode(p: Parsed): BrowserMode {
  const flag = p.values.browser === undefined ? undefined : oneOf<BrowserMode>("browser", p.values.browser, ALL_BROWSER_MODES);
  return resolveBrowserRung({ flag }).mode;
}

// Commands that may read pages, and so may launch the browser rung. Each closes
// the browser its reads launched on the way out — error and Ctrl-C included —
// so no window is left behind.
const PAGE_COMMANDS = new Set(["flights", "lookup", "gather", "search", "fetch", "add-source", "ingest", "brainstorm", "human"]);

// Close what this process's reads launched, then exit: process.exit would
// otherwise skip the close in main()'s finally.
async function exitClosed(code: number): Promise<never> {
  await closeBrowserReads();
  process.exit(code);
}

// Checking a bibliography is a command, not a retrieval profile: point there
// instead of answering "invalid --mode".
const REFCHECK_POINTER =
  "checking a bibliography is the `refcheck` command, not a mode: ultrasearch refcheck --refs <list.txt|.docx|.pdf|.bib> [--citing <text>] --out <dir>";

function modeOf(p: Parsed): ModeName {
  if (p.values.mode === "refcheck") fail(REFCHECK_POINTER);
  return oneOf<ModeName>("mode", p.values.mode ?? "topic", ALL_MODES);
}

function templateOf(p: Parsed): TemplateName | undefined {
  return p.values.template === undefined ? undefined : oneOf<TemplateName>("template", p.values.template, ALL_TEMPLATES);
}

export function buildGatherOptions(p: Parsed, opts: { requireQuestion?: boolean } = {}): GatherOptions {
  const question = p.values.q ?? p.values.question ?? "";
  if (opts.requireQuestion !== false && !question) fail('missing --q "<question>"');
  const mode = modeOf(p);
  // `--search max` means the ceiling, and the biggest single lever on how much
  // detail comes back is --depth. Raising it here (only when the caller pinned
  // no depth) is the difference between "max retrieval at standard caps" and
  // what someone asking for max actually wants. gatherReport prints the result,
  // so the implication is visible rather than magic.
  const askedMax = p.values.search === "max";
  const depth = oneOf<Depth>("depth", p.values.depth ?? (askedMax ? "deep" : "standard"), ALL_DEPTHS);
  const caps = DEPTH_CAPS[depth];
  const webEngine = oneOf<WebEngine>("web-engine", canonicalLabel("--web-engine", p.values["web-engine"] ?? "auto"), ALL_WEB_ENGINES);
  const search = oneOf<SearchProfile>("search", p.values.search ?? "auto", ALL_SEARCH_PROFILES);

  // The web-search lane. Parsing is forgiving (see parseWebResults) but an EMPTY
  // result is a hard failure, not a silent downgrade: the agent believed it had
  // handed over its hits, and letting the run quietly fall back to the keyless
  // engines would hide the one thing it most needs to know.
  const webSpec = p.values["web-results"];
  const parsedWeb = webSpec ? parseWebResults(readWebResultsPayload(webSpec)) : undefined;
  if (parsedWeb) {
    for (const n of parsedWeb.notes) process.stderr.write(`ultrasearch: ${n}\n`);
    if (!parsedWeb.hits.length) {
      fail(`--web-results ${webSpec} yielded no usable hit — expected [{"url":"https://…"}, …] (or a list of URLs).`);
    }
  }

  return {
    question,
    mode,
    depth,
    backends: p.values.backends ? parseBackends(p.values.backends) : undefined,
    queries: p.values.queries
      ? p.values.queries
          .split("|")
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined,
    // Unset unless asked for: no default FETCH budget (see GatherOptions).
    maxSources: p.values["max-sources"] ? num("max-sources", p.values["max-sources"], 0) : undefined,
    perSource: num("per-source", p.values["per-source"], caps.perSource),
    ...(p.values["per-source"] ? { perSourceAsked: num("per-source", p.values["per-source"], caps.perSource) } : {}),
    lang: p.values.lang ?? "en",
    region: p.values.region,
    searxng: p.values.searxng,
    firecrawl: p.values.firecrawl,
    webEngine,
    search,
    ...(parsedWeb ? { webResults: parsedWeb.hits, webResultsRejected: parsedWeb.rejected } : {}),
    pages: p.values.pages ? Math.min(5, num("pages", p.values.pages, 1)) : undefined,
    webBreadth: p.values["web-breadth"] ? Math.min(5, num("web-breadth", p.values["web-breadth"], 1)) : undefined,
    urls: p.values.url ? parseList(p.values.url) : undefined,
    since: p.values.since,
    excludeDomains: p.values["exclude-domains"] ? parseList(p.values["exclude-domains"]) : [],
    seedDomains: p.values["seed-domains"] ? parseList(p.values["seed-domains"]) : undefined,
    harnesses: p.values.harnesses,
    concurrency: p.values.concurrency ? num("concurrency", p.values.concurrency, 6) : undefined,
    rounds: p.values.rounds ? num("rounds", p.values.rounds, 1) : undefined,
    // Default ON: the on-disk cache is a pure win for the deep tier's fan-out,
    // for a re-gather after a failed check, and for the `fetch --url` bridge.
    // `--cache` stays an accepted no-op so every prompt and emitted contract
    // already in the wild keeps working; `--no-cache` is the escape hatch.
    cache: !p.bools.has("no-cache"),
    browser: browserMode(p),
    out: p.values.out ? resolve(p.values.out) : undefined,
    ...(p.bools.has("force") ? { force: true } : {}),
    json: p.bools.has("json"),
    // Read from the gate, not the flag, so ULTRASEARCH_NO_WRITE=1 alone still
    // reshapes the guidance. main() calls setNoWrite before this runs.
    stdout: isNoWrite(),
    ...(templateOf(p) ? { template: templateOf(p) } : {}),
  };
}

// Exported (with an argv default) so tests can drive the whole dispatch surface
// in-process — vitest's V8 coverage only instruments src/** in-process, so a
// spawned bundle would exercise this code without ever counting toward it. The
// invokedAsThisModule() gate below still controls auto-run from the CLI.
export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const p = parseCli(argv);
  // Before anything else: every write in src/ consults this. `search`, `modes`
  // and `check` accept --stdout as a no-op (they already write nothing), so a
  // host can append the flag blanket-style — exactly like --cache today.
  // Assigned unconditionally, not just when the flag is present: main() is
  // re-entrant in tests and in-process hosts, and a --stdout run must not leave
  // the gate latched for the next invocation. The env var is ORed in by
  // isNoWrite(), so clearing the flag never overrides it.
  setNoWrite(p.bools.has("stdout"));
  // `mcp` speaks its protocol on stdout: its handlers redact their own results.
  await (p.command === "mcp" ? start(p) : withRedactedOutput(() => start(p)));
}

async function start(p: Parsed): Promise<void> {
  const refused = NO_WRITE_REFUSED[p.command];
  if (refused && isNoWrite()) {
    process.stderr.write(
      `ultrasearch: \`${p.command}\` cannot run without writing — ${refused}.\n` +
        `             Drop --stdout / ULTRASEARCH_NO_WRITE=1, or run it outside the read-only phase.\n`,
    );
    process.exitCode = 2;
    return;
  }

  if (p.command === "check" && p.values.answer !== undefined && (p.bools.has("semantic") || p.bools.has("require-verify")))
    fail(answerHasNoVerdicts(p.values.run ?? p.values.out ?? "<run>"), 2);

  // One writer per dossier across processes (src/dossier-lock.ts): held for the
  // whole command, because an id is allocated by a read at its start and a
  // write at its end.
  const target = dossierWritten(p);
  const run = (): Promise<void> => (target ? withDossierLock(target, p.command, () => dispatch(p), { onWait: (m) => say(`ultrasearch: ${m}`) }) : dispatch(p));
  if (!PAGE_COMMANDS.has(p.command)) return run();
  // A browser the engine launched is a detached process: a Ctrl-C that killed
  // only this one would leave its window behind.
  const uninstall = closeBrowserOnSignal();
  try {
    await withBrowserClosed(run);
  } finally {
    uninstall();
  }
}

// Which flag names the dossier each writing command rewrites, in the order the
// command itself reads them, and the flag — if it has one — that makes the
// command change nothing. A command absent from here writes no dossier index
// (see src/dossier-lock.ts for why `plan`, `brainstorm` and `orchestrate` are).
const DOSSIER_FLAGS: Record<string, { dir: readonly string[]; readOnly?: string }> = {
  gather: { dir: ["out"] },
  lookup: { dir: ["run", "out"] },
  merge: { dir: ["master"] },
  fetch: { dir: ["out", "run"] },
  "add-source": { dir: ["out", "run"] },
  ingest: { dir: ["run", "out"] },
  refcheck: { dir: ["out", "run"] },
  render: { dir: ["run", "out"] },
  verify: { dir: ["run", "out"] },
  drop: { dir: ["run", "out"], readOnly: "dry-run" },
  relink: { dir: ["run", "out"], readOnly: "list" },
  human: { dir: ["run", "out"], readOnly: "list" },
};

/** The dossier directory this invocation writes into, when it names one. */
function dossierWritten(p: Parsed): string | undefined {
  const spec = DOSSIER_FLAGS[p.command];
  // A listing or a dry run changes nothing, and must not queue behind a writer.
  if (!spec || (spec.readOnly && p.bools.has(spec.readOnly))) return undefined;
  const dir = spec.dir.map((flag) => p.values[flag]).find(Boolean);
  return dir ? resolve(dir) : undefined;
}

// `mcp --root`: an existing directory, or a refusal before the server starts.
function rootOf(raw: string | undefined, defaultRun: string | undefined): { root: string } | undefined {
  if (!raw?.trim()) return undefined;
  const root = resolve(raw);
  if (!existsSync(root) || !statSync(root).isDirectory()) fail(`--root ${root} is not a directory`);
  if (defaultRunOutside(root, defaultRun && resolve(defaultRun))) fail(`--run ${resolve(defaultRun!)} is outside --root ${root}`);
  return { root };
}

/** One line for the person at the terminal. */
const say = (line: string): void => void process.stderr.write(`${line}\n`);

/**
 * How fetch and ingest end when pages need a person: the web-search worklist
 * first (another copy is usually one search away), then the `human` hint.
 * `refused` are the pages this command refused for a challenge and nobody got
 * past: not in the dossier, still worth a search.
 */
function sayWalled(dir: string, refused: HumanCandidate[]): void {
  // What THIS command met goes to the agent's own reader, once: a later command
  // does not list it again.
  const toRead = refused.slice(0, HOST_READ_CAP).map((c) => pageRefused(dir, c));
  const [first, ...lines] = hostReadLines(dir, toRead);
  if (first) {
    say(`ultrasearch: ${first}`);
    for (const l of lines) say(`  ${l}`);
  }
  const [head, ...rest] = webSearchHint(dir, refused, new Set(toRead.map((p) => p.url)));
  if (head) {
    say(`ultrasearch: ${head}`);
    for (const l of rest) say(`  ${l}`);
  }
  const hint = humanHint(dir);
  if (hint) say(`ultrasearch: ${hint}`);
}

/** A page this command was refused for a check, under its [S#] when the dossier holds it. */
function pageRefused(dir: string, c: HumanCandidate): PageToRead {
  const s = readDossier(dir).sources.find((x) => x.url === redactUrl(c.url));
  return { ...(s ? { id: s.id, title: s.title } : {}), url: c.url, check: humanCheckIn({ note: c.check }) ?? c.why };
}

/**
 * `ingest --url <page> --text <file|-> [--as verbatim|digest]`: the text of a
 * page that answered with a human check, read by the agent's own tools. Ends
 * without any worklist: a page that failed here is not offered again.
 */
async function ingestHostRead(p: Parsed, dir: string): Promise<void> {
  const url = p.values.url;
  const spec = p.values.text;
  if (!url || !spec) fail("--text <file|-> goes with --url <page>: the text of ONE page a human check stopped");
  const readAs = p.values.as === undefined ? "digest" : oneOf<ReadAs>("as", p.values.as, ["digest", "verbatim"]);
  if (spec !== "-" && !existsSync(spec)) fail(`--text file not found: ${spec}`);
  // Bounded like a fetched page: what is past the cap is not read.
  const text = readFileSync(spec === "-" ? 0 : spec)
    .subarray(0, DEFAULT_MAX_RESPONSE_BYTES)
    .toString("utf8");
  if (!text.trim()) fail(`--text ${spec} is empty`);
  const r = await addSources(dir, [{ url, text, readAs, ...(p.values.title ? { title: p.values.title } : {}) }], {
    question: p.values.q ?? p.values.question,
    cache: !p.bools.has("no-cache"),
    firecrawl: p.values.firecrawl,
    browser: browserMode(p),
    hostRead: true,
  });
  const o = r.results[0]!;
  if (p.bools.has("json")) process.stdout.write(JSON.stringify(r, null, 2) + "\n");
  else process.stdout.write(o.added || o.repaired ? `${o.id}\t${o.url}${o.repaired ? "\trepaired" : ""}\n` : `-\t${o.url}\t${o.note ?? "not added"}\n`);
  if (o.added || o.repaired)
    say(`ultrasearch: ${o.id} holds ${readAs === "verbatim" ? "the page's own words" : "a digest: cite it for a claim, never for a quotation"}`);
  else {
    say(`ultrasearch: ${o.note ?? "not added"}`);
    await exitClosed(1);
  }
}

async function dispatch(p: Parsed): Promise<void> {
  switch (p.command) {
    case "flights": {
      const v = p.values;
      const result = v.offers
        ? rankFlightOffers(JSON.parse(readFileSync(v.offers === "-" ? 0 : v.offers, "utf8")))
        : await searchFlights({
            query: v.url ?? v.q ?? v.question ?? "",
            lang: v.lang,
            compareLang: v["compare-lang"],
            nights: v.nights,
            region: v.region,
            adults: v.adults === undefined ? undefined : Number(v.adults),
            cabin: v.cabin,
            flex: p.bools.has("flex"),
            browser: browserMode(p),
          });
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
      return;
    }
    case "gather": {
      const options = buildGatherOptions(p);
      // Preflight for `--search max` ONLY. It promises the whole stack, and a
      // deep max run costs 10-20 minutes — learning at the end that the
      // containers were down is learning too late. Only the two container
      // probes run, and they run in parallel — ~2s worst case — and it never
      // aborts: a stack-less max is still a good run, it is just not the one
      // that was asked for.
      if (options.search === "max" && !options.json) {
        const down = (await probeServices({ firecrawl: options.firecrawl, searxng: options.searxng }, ["searxng", "firecrawl"])).filter((s) => !s.ok);
        if (down.length) {
          process.stderr.write(
            `ultrasearch: --search max wants the container stack, and ${down.map((s) => s.name).join(" + ")} ${down.length > 1 ? "are" : "is"} not answering.\n` +
              `             The user can start it: ${down.map((s) => `ultrasearch ${s.name} up`).join(", ")} (an agent asks first)\n` +
              `             Continuing without it — the run will say what it lost.\n`,
          );
        }
      }
      let r = await runGather(options);
      // A page a challenge stopped is handed to the person now, while they are
      // here, instead of in a window that closed seconds after it came up —
      // unless an agent's web search drove the run: it looks for another copy
      // first (the worklist gatherReport prints), and asks the person after.
      if (!options.stdout && !r.kept) {
        const handed = await handOffDuringRun(r.dir, {
          browser: options.browser ?? "off",
          firecrawl: options.firecrawl,
          tell: say,
          searchFirst: !!options.webResults?.length,
        });
        if (handed.some((h) => h.outcome === "repaired")) r = { ...r, ...readDossier(r.dir) };
      }
      const report = gatherReport(r, options);
      const summaries = Object.fromEntries(extraSummaries(r.sources, r.manifest).map((s) => [s.key, s.data]));
      if (options.stdout) {
        emitArtifacts(r.dir, options.json, { manifest: r.manifest, ...summaries });
        process.stderr.write(report.lines.join("\n") + "\n");
        process.exitCode = report.exitCode;
        return;
      }
      if (options.json) {
        process.stdout.write(JSON.stringify({ dir: r.dir, manifest: r.manifest, ...(r.kept ? { kept: r.kept } : {}), ...summaries }, null, 2) + "\n");
        process.exitCode = report.exitCode;
        return;
      }
      process.stderr.write(report.lines.join("\n") + "\n");
      process.exitCode = report.exitCode;
      return;
    }

    case "lookup": {
      const question = p.values.q ?? p.values.question;
      if (!question) fail('missing --q "<question>"');
      const hits: (string | WebSearchHit)[] = p.values.urls ? parseUrls(p.values.urls) : [];
      if (p.values.url) hits.push(p.values.url);
      if (p.values["web-results"]) {
        const parsed = parseWebResults(readWebResultsPayload(p.values["web-results"]));
        for (const n of parsed.notes) say(`ultrasearch: ${n}`);
        hits.push(...parsed.hits);
      }
      if (!hits.length) fail("missing --urls <u,...> or --web-results <f.json|->: the pages your web search found");
      const given = p.values.run ?? p.values.out;
      const r = await runLookup(given ? resolve(given) : newRunDir("lookup", question), hits, {
        question,
        lang: p.values.lang,
        ...(p.values["max-sources"] ? { max: num("max-sources", p.values["max-sources"], 0) } : {}),
        cache: !p.bools.has("no-cache"),
        firecrawl: p.values.firecrawl,
        browser: browserMode(p),
      });
      process.stdout.write((p.bools.has("json") ? JSON.stringify({ ...r, outcomes: undefined }, null, 2) : formatLookup(r)) + "\n");
      if (!r.pages.length) await exitClosed(1);
      return;
    }

    case "search": {
      const backendStr = p.values.backend;
      if (!backendStr) fail("missing --backend <kind>");
      const [backend] = parseBackends(backendStr, "--backend");
      const options = buildGatherOptions(p);
      const ctx = { question: options.question, mode: getMode(options.mode), options, variants: [options.question] };
      const [res] = await runBackends([backend!], ctx);
      if (!res) return;
      // Asked for one engine, a refusal is the result: said, and in the exit code.
      const [refused] = [...unanswered([res]), ...partlyAnswered([res])];
      if (refused) process.exitCode = 1;
      if (p.bools.has("json")) {
        process.stdout.write(JSON.stringify({ ...res, ...(refused ? { [res.items.length ? "partial" : "unanswered"]: refused.why } : {}) }, null, 2) + "\n");
        return;
      }
      const out: string[] = [`# ${backend} — ${res.items.length} result(s) for "${options.question}"`, ""];
      res.items.forEach((it, i) => {
        const s = buildSource(it, `S${i + 1}`, new Date().toISOString(), options.question);
        out.push(`## [${s.id}] ${s.title}`);
        out.push(`${s.url} · trust: ${s.trust} · score: ${s.score}`);
        if (s.snippet) out.push(s.snippet);
        out.push("");
      });
      for (const n of res.notes) out.push(`> ${n}`);
      if (refused) say(`ultrasearch: ${res.items.length ? "partial results" : "no answer"} — ${refused.why}`);
      process.stdout.write(out.join("\n") + "\n");
      return;
    }

    case "queries": {
      // A bibliography check has no search worklist: say which command does it.
      if (p.values.mode === "refcheck") {
        process.stdout.write(`ultrasearch: ${REFCHECK_POINTER}\n`);
        return;
      }
      const question = p.values.q ?? p.values.question;
      if (!question) fail('missing --q "<question>"');
      const plan = planQueries({
        question,
        mode: modeOf(p),
        depth: oneOf<Depth>("depth", p.values.depth ?? "standard", ALL_DEPTHS),
        lang: p.values.lang,
      });
      // Prints only — safe in a read-only phase, which is exactly where an agent
      // wants to know what to search before it commits to a run.
      process.stdout.write(p.bools.has("json") ? JSON.stringify(plan, null, 2) + "\n" : formatQueryPlan(plan));
      return;
    }

    case "modes": {
      const modes = listModes();
      if (p.bools.has("json")) {
        process.stdout.write(JSON.stringify(modes, null, 2) + "\n");
        return;
      }
      const out: string[] = ["ultrasearch modes:", ""];
      for (const m of modes) {
        out.push(`  ${m.name.padEnd(9)} ${m.description}`);
        out.push(`            backends: ${m.backends.join(", ")}${m.deepOnly.length ? ` (+deep: ${m.deepOnly.join(", ")})` : ""}`);
        if (m.extras.length) out.push(`            extras:   ${m.extras.join(", ")}`);
      }
      process.stdout.write(out.join("\n") + "\n");
      return;
    }

    // Which optional helpers are actually live. Exists because every one of them
    // is skipped in silence when absent: without this, a SearXNG container can
    // sit up for weeks, never be queried, and nothing anywhere says so.
    case "doctor": {
      // With --run, report the lane THAT RUN actually had. A dossier built
      // without one looks identical to a dossier built with a bad one, so this
      // is the only place the omission becomes visible after the fact.
      const runDir = p.values.run;
      let manifest: Manifest | undefined;
      if (runDir) {
        const mf = join(resolve(runDir), "manifest.json");
        if (!existsSync(mf)) fail(`no dossier at ${resolve(runDir)} (no manifest.json)`);
        try {
          manifest = upgradeLegacyManifest(JSON.parse(readFileSync(mf, "utf8")) as Manifest);
        } catch (e) {
          fail(`could not read ${mf}: ${(e as Error).message}`);
        }
      }
      const rows = [
        describeWebSearchLane(manifest),
        ...(await probeServices({
          firecrawl: p.values.firecrawl,
          searxng: p.values.searxng,
          browser: p.values.browser === undefined ? undefined : oneOf<BrowserMode>("browser", p.values.browser, ALL_BROWSER_MODES),
        })),
      ];
      if (p.bools.has("json")) {
        process.stdout.write(JSON.stringify(rows, null, 2) + "\n");
        return;
      }
      const head = runDir ? `ultrasearch ${VERSION} — ${resolve(runDir)}` : `ultrasearch ${VERSION} — the engine, and the optional helpers`;
      process.stdout.write(`${head}\n\n${formatServices(rows)}\n`);
      return;
    }

    // The human's half of the browser rung. A read that meets a CAPTCHA or an
    // anti-bot check reports it and moves on — it is never solved for anyone.
    // This opens the page in the same dedicated browser (its own profile), and
    // leaves it open: once the human has passed the check there, the next read
    // of that host gets the page.
    case "browser": {
      const action = p.positional[0];
      const url = p.positional[1] ?? p.values.url;
      if (action !== "open") fail(`browser: unknown action '${action ?? ""}' (expected: open <url>)`);
      if (!url || !/^https?:\/\//i.test(url)) fail("browser open: expected an absolute http(s) URL");
      let session: Awaited<ReturnType<typeof openBrowserSession>>;
      try {
        session = await openBrowserSession({ newTab: true });
      } catch (e) {
        fail(`browser open: ${(e as Error).message}`);
      }
      for (const n of session.takeNotes()) process.stderr.write(`ultrasearch: ${n}\n`);
      try {
        // The human takes it from here: no need to wait for every subresource.
        await session.navigate(url, { waitUntil: "domcontentloaded" });
      } catch (e) {
        // A browser this command started for nothing is closed again; one it
        // only reused (the human's, maybe mid-challenge) is left as it was.
        if (session.spawned) await session.shutdown();
        else await session.detach();
        fail(`browser open: ${(e as Error).message}`);
      }
      // Detach only: the window is the human's now.
      await session.detach();
      process.stderr.write(`ultrasearch: opened ${url} in the dedicated browser — deal with the check there, then re-run the read.\n`);
      return;
    }

    // The same handoff, for a whole dossier: each page that needs a person comes
    // up in the dedicated browser's window, one at a time, and the text read
    // once they are past it repairs its source in place.
    case "human": {
      const dir = p.values.run ?? p.values.out;
      if (!dir) fail("missing --run <dossier-dir>");
      const rdir = resolve(dir);
      if (!existsSync(join(rdir, "manifest.json"))) fail(`no dossier at ${rdir} (no manifest.json)`);
      const secs = p.values.timeout === undefined ? undefined : num("timeout", p.values.timeout, 300);
      if (secs !== undefined && secs < 1) fail(`invalid --timeout "${p.values.timeout}" (expected seconds ≥ 1)`);
      const { chosen, skipped, missing } = selectForHuman(rdir, p.values.id ? parseList(p.values.id) : undefined);
      const json = p.bools.has("json");
      if (p.bools.has("list")) {
        if (json) process.stdout.write(JSON.stringify({ chosen, skipped, missing }, null, 2) + "\n");
        else if (!chosen.length) process.stdout.write("ultrasearch human: no page in this dossier needs a human.\n");
        else for (const c of chosen) process.stdout.write(`${c.id}\t${c.url}\t${c.why}\n`);
        for (const id of missing) process.stderr.write(`ultrasearch: ${id} is not in this dossier\n`);
        if (missing.length) process.exitCode = 1;
        return;
      }
      // Asked once for the whole run: no browser, or nobody to show a window to, and nobody is waited for.
      const rung = resolveBrowserRung({ flag: "always" });
      const noWindow = !rung.binary
        ? (rung.reason ?? "no browser to show the page in")
        : canShowBrowserWindow()
          ? undefined
          : "no window can be shown here (no display, or a CI run)";
      const line = (r: HumanResult) => `${r.id}\t${r.url}\t${r.outcome}${r.note ? `\t${r.note}` : ""}`;
      if (!json) for (const r of skipped) process.stdout.write(line(r) + "\n");
      const results = await runHuman(rdir, chosen, {
        // --timeout, else ULTRASEARCH_HUMAN_TIMEOUT_MS; asked for by name, `human` waits even when that is 0.
        timeoutMs: secs !== undefined ? secs * 1000 : (humanTimeoutMs() ?? HUMAN_TIMEOUT_DEFAULT_MS),
        ...(p.values.firecrawl ? { firecrawl: p.values.firecrawl } : {}),
        ...(noWindow ? { noWindow } : {}),
        onStart: (c) => process.stderr.write(`ultrasearch: ${c.id} (${c.why}) — handing ${c.url} to you in the browser window\n`),
        onResult: (r) => {
          if (!json) process.stdout.write(line(r) + "\n");
        },
      });
      const all = [...skipped, ...results];
      if (json) process.stdout.write(JSON.stringify({ results: all, missing }, null, 2) + "\n");
      for (const id of missing) process.stderr.write(`ultrasearch: ${id} is not in this dossier\n`);
      const repaired = results.filter((r) => r.outcome === "repaired").length;
      if (!chosen.length) process.stderr.write("ultrasearch human: no page in this dossier needs a human.\n");
      else process.stderr.write(`ultrasearch human: repaired ${repaired} of ${chosen.length} page(s) → ${rdir}\n`);
      if (missing.length || (chosen.length > 0 && repaired === 0)) await exitClosed(1);
      return;
    }

    case "searxng":
    case "firecrawl": {
      const action = p.positional[0] ?? "status";
      if (action === "status") {
        const rows = await probeServices({ firecrawl: p.values.firecrawl, searxng: p.values.searxng }, [p.command]);
        process.stdout.write(formatServices(rows) + "\n");
        return;
      }
      if (action !== "up" && action !== "down") {
        fail(`${p.command}: unknown action '${action}' (expected up | down | status)`);
      }
      const r = stackControl(p.command, action);
      process.stdout.write(r.message + "\n");
      if (r.code !== 0) process.exit(r.code);
      // `up --wait` returns as soon as the healthchecks pass; report what the
      // engine will actually see, which is the only thing that matters here.
      if (action === "up") {
        const rows = await probeServices({ firecrawl: p.values.firecrawl, searxng: p.values.searxng }, [p.command]);
        process.stdout.write("\n" + formatServices(rows) + "\n");
      }
      return;
    }

    case "brainstorm": {
      const options = buildGatherOptions(p);
      const result = await runBrainstorm(options);
      if (options.stdout) {
        emitArtifacts(result.dir, options.json);
        process.stderr.write(`ultrasearch brainstorm: "${result.question}" — nothing written (--stdout).\n`);
        return;
      }
      if (p.bools.has("json")) {
        process.stdout.write(JSON.stringify(result, null, 2) + "\n");
        return;
      }
      const out: string[] = [];
      out.push(`ultrasearch brainstorm: "${result.question}"`);
      out.push(result.signals.ambiguous ? `  ⚠ under-specified — ${result.signals.reasons.join(" ")}` : `  ✓ specific enough to research directly`);
      if (result.angles.length) {
        out.push("  candidate angles:");
        for (const a of result.angles) out.push(`    · ${a.label}`);
      }
      if (result.candidateQuestions.length) {
        out.push("  candidate refined questions:");
        for (const c of result.candidateQuestions) out.push(`    · ${c.question}`);
      }
      for (const u of result.probe.unanswered ?? []) out.push(`  no answer: ${u.why}`);
      for (const u of result.probe.partial ?? []) out.push(`  partial:  ${u.why}`);
      out.push("  ask the user:");
      for (const q of result.userQuestions) out.push(`    ? ${q}`);
      out.push(`  written: ${resolve(result.dir)}/BRAINSTORM.md`);
      process.stdout.write(out.join("\n") + "\n");
      return;
    }

    case "plan": {
      const options = buildGatherOptions(p);
      const override = p.values.subquestions
        ? p.values.subquestions
            .split("|")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
      const cap = p.values["max-subquestions"] ? num("max-subquestions", p.values["max-subquestions"], 6) : undefined;
      const runRoot = p.values["run-root"] ? resolve(p.values["run-root"]) : undefined;
      // Persist depth into the plan ONLY when --depth was explicitly given: a
      // bare `plan` stays byte-compatible with pre-field plans, so the gatherer
      // contract's "deep when the plan predates the field" fallback stays alive
      // (an unconditional "standard" stamp would silently downgrade deep-habit runs).
      const depth = p.values.depth !== undefined ? options.depth : undefined;
      const result = runPlan(options.question, options.mode, override, cap, runRoot, depth);
      // `plan` already streams its payload to stdout, so --stdout only has to
      // drop the PLAN.json copy the gate collected — printing it twice helps
      // nobody. The `out` dirs stay in the JSON: they are hints for a later run
      // that CAN write, not claims that anything exists now.
      if (options.stdout) takeArtifacts();
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
      const rootHint = runRoot ? ` — each carries an \`out\` dir under ${runRoot} to gather into` : "";
      process.stderr.write(
        `ultrasearch: ${result.subQuestions.length} sub-question(s) for "${options.question}" ` +
          `(mode ${options.mode}) — fan out a gather per sub-question, then \`merge\`${rootHint}.\n`,
      );
      return;
    }

    case "merge": {
      const runs = p.values.runs ? parseList(p.values.runs).map((d) => resolve(d)) : [];
      if (!runs.length) fail('missing --runs "<dir1,dir2,…>"');
      for (const d of runs) if (!existsSync(d)) fail(`run dir not found: ${d}`);
      const mode = p.values.mode ? oneOf<ModeName>("mode", p.values.mode, ALL_MODES) : undefined;
      const result = runMerge({
        runs,
        master: p.values.master ? resolve(p.values.master) : undefined,
        question: p.values.q ?? p.values.question,
        mode,
        force: p.bools.has("force"),
      });
      if (result.kept) process.exitCode = 1;
      if (p.bools.has("json")) {
        process.stdout.write(JSON.stringify({ dir: result.dir, manifest: result.manifest, ...(result.kept ? { kept: result.kept } : {}) }, null, 2) + "\n");
        return;
      }
      if (result.kept) {
        say(
          `ultrasearch: the sub-dossiers hold no page that was read — the master in ${result.dir} was left as it was (${result.kept.sources} source(s)). Gather again, then merge.`,
        );
        return;
      }
      // The gate follows the master's recorded depth: only a deep (route D)
      // master has the adjudicated VERIFY.json `--semantic` needs. On a standard
      // one it can only fail closed, which is why SKILL.md forbids it there.
      const d = result.dir;
      const lines = [
        `ultrasearch: merged ${runs.length} sub-dossier(s) → ${result.sources.length} source(s)`,
        `  master:   ${d}`,
        `  next:     read ${d}/DOSSIER.md, write SUMMARY/REPORT.md citing the MASTER [S#] ids, then:`,
        result.manifest.depth === "deep"
          ? `            ultrasearch verify --run ${d}, adjudicate, ultrasearch verify --apply ${d} --run ${d} && ultrasearch check --semantic --require-verify --run ${d}`
          : `            ultrasearch render --run ${d} && ultrasearch check --run ${d}`,
      ];
      process.stderr.write(lines.join("\n") + "\n");
      return;
    }

    case "fetch":
    case "add-source": {
      const dir = p.values.out ?? p.values.run;
      if (!dir) fail("missing --out <dossier-dir>");
      const url = p.values.url;
      if (!url) fail("missing --url <u>");
      const browser = browserMode(p);
      const harnessUse = await harnessesFor(p.values.harnesses);
      let r = await addSource(resolve(dir), url, {
        question: p.values.q ?? p.values.question,
        title: p.values.title,
        citeUrl: p.values["cite-url"],
        firecrawl: p.values.firecrawl,
        cache: !p.bools.has("no-cache"), // same default-on policy as gather
        browser,
        ...(harnessUse.length ? { harnessUse } : {}),
      });
      // A page a challenge stopped goes to the person now only when they asked
      // for that (ULTRASEARCH_HUMAN_ASK=always): fetch is an agent's command,
      // and its web search looks for another copy first (see src/human.ts).
      const refused = r.added ? undefined : refusedForChallenge(url, r.note);
      const handed = await handOffDuringRun(resolve(dir), {
        browser,
        firecrawl: p.values.firecrawl,
        tell: say,
        searchFirst: true,
        ...(refused ? { refused: [refused] } : {}),
      });
      const mine = handed.find((h) => (h.url === url || h.url === redactUrl(url)) && (h.outcome === "added" || h.outcome === "repaired"));
      if (mine)
        r = { id: mine.id, added: true, ...(mine.outcome === "repaired" ? { repaired: true as const } : {}), ...(mine.note ? { note: mine.note } : {}) };
      if (p.bools.has("json")) {
        process.stdout.write(JSON.stringify(r, null, 2) + "\n");
      } else if (r.added) {
        process.stdout.write(`${r.id}\n`);
        process.stderr.write(`ultrasearch: added ${r.id} ← ${url}\n`);
        if (r.note) process.stderr.write(`ultrasearch: ${r.note}\n`);
      } else {
        process.stderr.write(`ultrasearch: ${r.note ?? "not added"}\n`);
        if (r.id) process.stdout.write(`${r.id}\n`);
      }
      sayWalled(resolve(dir), refused && !mine ? [refused] : []);
      if (!r.id) await exitClosed(1);
      return;
    }

    case "ingest": {
      const dir = p.values.run ?? p.values.out;
      if (!dir) fail("missing --run <dossier-dir>");
      const spec = p.values["web-results"];
      const listed = p.values.urls ? parseUrls(p.values.urls) : [];
      const files = p.values.files ? parseList(p.values.files) : [];
      if (p.values.text !== undefined || p.values.as !== undefined) {
        await ingestHostRead(p, resolve(dir));
        return;
      }
      if (p.values.url) listed.push(p.values.url);
      // --template switches the report template the dossier asks for; alone, it
      // is all this ingest does.
      const template = templateOf(p);
      if (template) {
        if (!existsSync(join(resolve(dir), "manifest.json"))) fail(`no dossier at ${resolve(dir)} (no manifest.json)`);
        setDossierTemplate(resolve(dir), template);
        process.stderr.write(`ultrasearch: ${resolve(dir)} now asks for the ${template} template (DOSSIER.md rewritten)\n`);
        if (!spec && !listed.length && !files.length) return;
      }
      if (!spec && !listed.length && !files.length)
        fail("missing --web-results <f.json|->, --urls <u,...>, --files <p,...>, --url <page> --text <file> or --template <t>");

      const hits: (string | WebSearchHit)[] = [...listed];
      if (spec) {
        const parsed = parseWebResults(readWebResultsPayload(spec));
        for (const n of parsed.notes) process.stderr.write(`ultrasearch: ${n}\n`);
        if (!parsed.hits.length && !listed.length && !files.length) {
          fail(`--web-results ${spec} yielded no usable hit — expected [{"url":"https://…"}, …] (or a list of URLs).`);
        }
        hits.push(...parsed.hits);
      }

      const harnessUse = await harnessesFor(p.values.harnesses);
      const enrichOpts = {
        question: p.values.q ?? p.values.question,
        cache: !p.bools.has("no-cache"),
        firecrawl: p.values.firecrawl,
        browser: browserMode(p),
        ...(harnessUse.length ? { harnessUse } : {}),
      };
      // URLs and files share one ingest so an agent can pin a page and the deck
      // it links to in a single call. Sequential for the reason addSources is:
      // both allocate [S#] ids by read-then-write.
      const web = hits.length ? await addSources(resolve(dir), hits, enrichOpts) : undefined;
      const local = files.length ? await addFiles(resolve(dir), files, enrichOpts) : undefined;
      // The pages a challenge stopped go to the person now only under
      // ULTRASEARCH_HUMAN_ASK=always: ingest is an agent's command, and its web
      // search looks for another copy first (see src/human.ts). What the person
      // gets past counts as this ingest's own.
      const refused = (web?.results ?? []).flatMap((o) => (o.added || o.repaired ? [] : (refusedForChallenge(o.url, o.note) ?? [])));
      const handed = await handOffDuringRun(resolve(dir), {
        browser: enrichOpts.browser,
        firecrawl: enrichOpts.firecrawl,
        tell: say,
        refused,
        searchFirst: true,
      });
      const results = [...(web?.results ?? []), ...(local?.results ?? [])].map((o) => {
        const h = handed.find((x) => (x.url === o.url || x.url === redactUrl(o.url)) && (x.outcome === "added" || x.outcome === "repaired"));
        if (!h || o.added || o.repaired) return o;
        return {
          url: o.url,
          id: h.id,
          added: h.outcome === "added",
          ...(h.outcome === "repaired" ? { repaired: true as const } : {}),
          ...(h.note ? { note: h.note } : {}),
        };
      });
      const repaired = results.filter((o) => o.repaired).length;
      const added = results.filter((o) => o.added).length;
      const r: IngestResult = {
        results,
        added,
        skipped: results.length - added - repaired,
        ...(repaired ? { repaired } : {}),
      };
      if (p.bools.has("json")) {
        process.stdout.write(JSON.stringify(r, null, 2) + "\n");
      } else {
        // One line per URL, refusals included: an ingest that silently dropped
        // half its input would be worse than one that failed outright.
        for (const o of r.results) {
          process.stdout.write(o.added || o.repaired ? `${o.id}\t${o.url}${o.repaired ? "\trepaired" : ""}\n` : `-\t${o.url}\t${o.note ?? "not added"}\n`);
          // How an ADDED page was had, when that is news (a browser rescue) —
          // and what a repair replaced.
          if ((o.added || o.repaired) && o.note) process.stderr.write(`ultrasearch: ${o.note}\n`);
        }
        const what = files.length ? (hits.length ? "input(s)" : "file(s)") : "URL(s)";
        const fixed = repaired ? `, repaired ${repaired} in place` : "";
        process.stderr.write(`ultrasearch: ingested ${r.added} source(s)${fixed}, skipped ${r.skipped} of ${r.results.length} ${what} → ${resolve(dir)}\n`);
      }
      sayWalled(
        resolve(dir),
        refused.filter((c) => !handed.some((h) => (h.url === c.url || h.url === redactUrl(c.url)) && (h.outcome === "added" || h.outcome === "repaired"))),
      );
      // Nothing added (or repaired) at all is a failed acquisition, not a quiet success.
      if (!r.added && !repaired) await exitClosed(1);
      return;
    }

    case "refcheck": {
      const refs = p.values.refs;
      if (!refs) fail("missing --refs <list.txt|.docx|.pdf|.bib>");
      // Reading a .docx or a .pdf may start a helper that npx would download.
      const offline = p.bools.has("offline");
      if (offline) setCacheMode({ offline: true });
      const r = await runRefcheck({
        refs,
        citing: p.values.citing,
        out: p.values.out ?? p.values.run,
        offline,
        force: p.bools.has("force"),
      }).finally(() => offline && setCacheMode({ offline: false }));
      if (r.unanswered) process.exitCode = 1;
      if (p.bools.has("json")) {
        process.stdout.write(JSON.stringify(r, null, 2) + "\n");
        return;
      }
      const s = r.summary;
      const lines = [
        `ultrasearch refcheck: ${s.references} reference(s) in ${basename(r.refsFile)}`,
        r.offline
          ? `  offline:  parsed only — nothing looked up`
          : `  resolved: ${s.resolved} (${s.viaPubmed} PubMed, ${s.viaCrossref} Crossref) · unresolved: ${s.unresolved}`,
        ...(r.unanswered ? [`  INCOMPLETE: ${r.unanswered.join(" ")} An unresolved reference may exist: run this again before calling it wrong.`] : []),
        ...(r.offline
          ? []
          : [
              `  fields:   ${s.withDiscrepancies} reference(s) with a discrepancy — ${s.fieldMismatches} mismatch(es), ${s.fieldsMissing} missing`,
              `  DOIs:     ${s.doisCited} cited, ${s.doisBroken} not resolving`,
            ]),
        ...(r.citing
          ? [
              `  citing:   ${r.citing.calls} call(s) · ${s.uncited} never cited · ${s.unknownCalls} unknown number(s) · ${s.outOfOrder} out of order`,
              ...(r.offline ? [] : [`  figures:  ${s.numeralsChecked} checked against abstracts, ${s.numeralsAbsent} not found`]),
            ]
          : [`  citing:   none — pass --citing <file> to check orphans, order and figures`]),
        `  report:   ${join(r.dir, "REFCHECK.md")}`,
        ...(r.references.some((e) => e.sourceId)
          ? [`  dossier:  ${r.dir} — source S<n> is reference n; write REPORT.md (verification template), then check --run ${r.dir}`]
          : []),
      ];
      process.stderr.write(lines.join("\n") + "\n");
      return;
    }

    case "render": {
      const dir = p.values.run ?? p.values.out;
      if (!dir) fail("missing --run <dossier-dir>");
      const rdir = resolve(dir);
      // index.html is a ~100 KB self-contained blob whose entire value is being
      // a file you open in a browser; streaming it into a model's context is
      // waste. So --stdout emits index.md only, and never pays to build the HTML.
      if (isNoWrite()) {
        if (p.bools.has("no-md")) {
          process.stderr.write("ultrasearch render: --stdout --no-md leaves nothing to emit (--stdout never produces HTML).\n");
          process.exitCode = 2;
          return;
        }
        writeReportMarkdown(rdir);
        emitArtifacts(rdir, p.bools.has("json"));
        process.stderr.write("ultrasearch: --stdout — index.md above; index.html skipped (it is only useful as a file).\n");
        return;
      }
      // By default render writes BOTH a self-contained index.html and a portable
      // consolidated index.md. --no-html / --no-md opt out of either.
      const wantHtml = !p.bools.has("no-html");
      const wantMd = !p.bools.has("no-md");
      // One read of the dossier (+ its tiers) feeds both writers — and no read
      // at all when both are opted out, so `--no-html --no-md` stays the no-op
      // it has always been (it must not fail on a directory that is not a
      // dossier: it was never going to read one).
      const written: { html?: string; md?: string } = {};
      if (wantHtml || wantMd) {
        const ctx = loadRenderContext(rdir);
        if (wantHtml) {
          written.html = writeHtml(ctx, p.values.out && p.values.run ? resolve(p.values.out) : undefined);
          process.stderr.write(`ultrasearch: wrote ${written.html}\n`);
        }
        if (wantMd) {
          written.md = writeReportMarkdown(ctx);
          process.stderr.write(`ultrasearch: wrote ${written.md}\n`);
        }
      }
      if (p.bools.has("json")) process.stdout.write(JSON.stringify(written, null, 2) + "\n");
      return;
    }

    case "verify": {
      const dir = p.values.run ?? p.values.out;
      if (!dir) fail("missing --run <dossier-dir>");
      const rdir = resolve(dir);
      if (p.values.apply) {
        const result = applyVerdicts(rdir, resolveApplyPaths(p.values.apply));
        if (p.bools.has("json")) process.stdout.write(JSON.stringify(result, null, 2) + "\n");
        else process.stdout.write(formatVerifyReport(result) + "\n");
        if (!result.ok) process.exit(1);
        return;
      }
      const maxVerify = p.values["max-verify"] ? num("max-verify", p.values["max-verify"], DEEP_CAPS.maxVerify) : undefined;
      // Optional sharding for parallel skeptics: --shards N --shard I (0-based).
      const sh = parseShardArgs(p.values.shards, p.values.shard);
      if (!sh.ok) fail(sh.error);
      const built = runVerifyCounted(rdir, { maxVerify, shards: sh.shards, shard: sh.shard });
      const wl = built.worklist;
      // Said even under --json: a cut list read as the whole report is how 82 of
      // 122 pairs once went unverified behind a passing gate.
      const cut = capNotice(built);
      if (cut) process.stderr.write(`ultrasearch: warning: verify ${cut}\n`);
      if (p.bools.has("json")) {
        process.stdout.write(JSON.stringify(wl, null, 2) + "\n");
        return;
      }
      if (sh.shards !== undefined) {
        process.stderr.write(
          `ultrasearch: ${wl.pairs.length} pair(s) (shard ${sh.shard} of ${sh.shards}) → ${rdir}/VERIFY.todo.${sh.shard}.json\n` +
            `  adjudicate each verdict, save as verdicts.${sh.shard}.json, then (once all shards are done):\n` +
            `  ultrasearch verify --apply ${rdir} --run ${rdir}   # a dir picks up every verdicts*.json\n`,
        );
      } else {
        process.stderr.write(
          `ultrasearch: ${wl.pairs.length} claim↔source pair(s) → ${rdir}/VERIFY.todo.json\n` +
            `  adjudicate each verdict, save as verdicts.json, then: ` +
            `ultrasearch verify --apply verdicts.json --run ${rdir}\n`,
        );
      }
      return;
    }

    case "orchestrate": {
      const dir = p.values.run;
      if (!dir) {
        process.stderr.write("ultrasearch orchestrate: --run <dir> is required (the run dir holding the worklists PLAN.json / VERIFY.todo.json).\n");
        process.exit(2);
      }
      // The engine's own absolute path — baked into every emitted artifact so
      // subagents (own cwd, no repo notion) can invoke it. Realpath: the bundle
      // may be reached through a symlinked skill dir.
      const engineAbs = realpathSync(fileURLToPath(import.meta.url));
      if (p.bools.has("list")) {
        if (!existsSync(resolve(dir))) {
          process.stderr.write(`ultrasearch orchestrate: run dir not found: ${resolve(dir)}\n`);
          process.exit(2);
        }
        process.stdout.write(JSON.stringify({ phases: listPhasesFor(dir, engineAbs) }, null, 2) + "\n");
        return;
      }
      const res = emitOrchestration(dir, engineAbs, {
        phase: p.values.phase,
        eco: p.bools.has("eco"),
        // Only an EXPLICIT flag is carried into the gatherers' commands; each
        // gather otherwise resolves its own default, in its own environment.
        ...(p.values.browser === undefined ? {} : { browser: oneOf<BrowserMode>("browser", p.values.browser, ALL_BROWSER_MODES) }),
      });
      if (res.exitCode !== 0) {
        for (const e of res.errors) process.stderr.write(`ultrasearch orchestrate: ${e}\n`);
        process.exit(res.exitCode);
      }
      const lines: string[] = ["ultrasearch orchestrate: generated"];
      for (const w of res.written) lines.push(`  ${w}`);
      const workflows = res.written.filter((w) => w.endsWith(".workflow.mjs"));
      if (workflows.length) {
        const orch = join(resolve(dir), "orchestration");
        lines.push("");
        lines.push(`Fan out: dispatch one subagent per batch with ${join(orch, "agents", "<role>.md")} (batches in ${join(orch, "RUNBOOK.md")}),`);
        lines.push("  or play the contracts yourself, sequentially, from RUNBOOK.md (or re-run with --eco).");
        lines.push("Optional — Claude Code: launch with the Workflow tool for one-call parallel fan-out:");
        for (const w of workflows) lines.push(`  Workflow({ scriptPath: ${JSON.stringify(w)} })`);
        lines.push("Then run the fold yourself (merge / verify --apply; RUNBOOK.md shows it) — you stay the sole writer.");
      } else {
        lines.push(`Follow ${join(resolve(dir), "orchestration", "RUNBOOK.md")} sequentially (the eco path).`);
      }
      process.stdout.write(lines.join("\n") + "\n");
      for (const n of res.notices) process.stderr.write(`ultrasearch orchestrate: note — ${n}\n`);
      // Surface the valid phase names once, so a scripted caller can discover them without --help.
      if (p.values.phase === undefined && workflows.length === 0 && !p.bools.has("eco")) {
        process.stderr.write(`ultrasearch orchestrate: no ready phase — phases are ${PHASES.join(", ")} (see --list).\n`);
      }
      return;
    }

    case "mcp": {
      const transport = oneOf("transport", p.values.transport ?? "stdio", ["stdio", "http"]);
      const maxResponseBytes = p.values["max-response-bytes"] ? Number(p.values["max-response-bytes"]) : undefined;
      if (maxResponseBytes !== undefined && (!Number.isFinite(maxResponseBytes) || maxResponseBytes <= 0)) fail("invalid --max-response-bytes");
      const options = {
        // A default dossier makes `run` optional on every tool, for a server
        // dedicated to one piece of research.
        defaultRun: p.values.run,
        // Off unless asked for: the server is normally the user's own agent,
        // and the CLI it mirrors takes any path.
        ...(rootOf(p.values.root ?? process.env.ULTRASEARCH_MCP_ROOT, p.values.run) ?? {}),
        maxResponseBytes,
      };

      if (transport === "stdio") {
        // Nothing is written to stdout here: from this point stdout carries
        // JSON-RPC frames only, and runStdioServer guards that.
        // A server killed mid-call would leave the browser that call launched:
        // close it on the signal, and once the client hangs up.
        const uninstall = closeBrowserOnSignal();
        try {
          await runStdioServer(ultrasearchAdapter(options), options);
        } finally {
          uninstall();
          await closeBrowserReads({ waitMs: 0 });
        }
        return;
      }

      const port = p.values.port ? Number(p.values.port) : 7339;
      if (!Number.isInteger(port) || port < 0 || port > 65535) fail("invalid --port");
      const allowOrigin = p.values["allow-origin"]
        ? p.values["allow-origin"]
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
      let running: Awaited<ReturnType<typeof startHttpServer>>;
      try {
        running = await startHttpServer(ultrasearchAdapter(options), {
          ...options,
          port,
          bind: p.values.bind,
          allowOrigin,
          allowRemote: p.bools.has("allow-remote"),
        });
      } catch (e) {
        fail((e as Error).message);
      }
      // stderr, not stdout: an HTTP server's stdout is not a protocol stream,
      // but keeping the two transports identical here means no one has to
      // remember which is which.
      process.stderr.write(`ultrasearch: MCP server listening on ${running.url}\n`);
      // Any MCP client takes the URL; one line per common agent CLI.
      process.stderr.write(
        [
          `  connect any MCP client to that URL, e.g.:`,
          `    Claude Code  claude mcp add --transport http ultrasearch ${running.url}`,
          `    Codex        codex mcp add ultrasearch --url ${running.url}`,
          `    OpenCode     opencode mcp add ultrasearch --url ${running.url}`,
        ].join("\n") + "\n",
      );
      for (const sig of ["SIGINT", "SIGTERM"] as const) {
        // The browser first, without waiting for reads in flight: a call still
        // running would hold running.close() open, and process.exit skips the
        // call's own close. Then the server, then out.
        process.once(sig, () => {
          void closeBrowserReads({ waitMs: 0 })
            .then(() => running.close())
            .finally(() => process.exit(0));
        });
      }
      // Resolve only when the server stops, so `run()` doesn't return while it
      // is still listening.
      await new Promise<void>((resolve) => running.server.once("close", resolve));
      return;
    }

    case "check": {
      const dir = p.values.run ?? p.values.out;
      if (!dir) fail("missing --run <dossier-dir>");
      const minSources = p.values["min-sources"] ? num("min-sources", p.values["min-sources"], 1) : undefined;
      const res = runCheck(resolve(dir), {
        semantic: p.bools.has("semantic"),
        requireVerify: p.bools.has("require-verify"),
        strictNumerals: p.bools.has("strict-numerals"),
        failOnWall: p.bools.has("fail-on-wall"),
        minSources,
        ...(p.values.answer !== undefined ? { answer: readAnswer(p.values.answer) } : {}),
      });
      if (p.bools.has("json")) {
        process.stdout.write(JSON.stringify(res, null, 2) + "\n");
      } else {
        process.stdout.write(formatCheckReport(res, resolve(dir)) + "\n");
      }
      if (!res.ok) process.exit(1);
      return;
    }

    case "drop": {
      const dir = p.values.run ?? p.values.out;
      if (!dir) fail("missing --run <dossier-dir>");
      const where = p.values.where === undefined ? undefined : oneOf<DropWhere>("where", p.values.where, DROP_WHERE);
      const ids = p.values.id ? parseList(p.values.id) : [];
      if (!ids.length && !where) fail("drop: pass --id <S#,...> or --where wall|snippet|offtopic");
      const r = dropSources(resolve(dir), { ids, where, dryRun: p.bools.has("dry-run") });
      if (p.bools.has("json")) process.stdout.write(JSON.stringify(r, null, 2) + "\n");
      else process.stdout.write(formatDropReport(r) + "\n");
      // Asking for ids that are not there is a mistake worth an exit code.
      if (r.missing.length) process.exitCode = 1;
      return;
    }

    case "relink": {
      const dir = p.values.run ?? p.values.out;
      if (!dir) fail("missing --run <dossier-dir>");
      const rdir = resolve(dir);
      // `--list` is the dry run: report, change nothing. Bare `relink --run`
      // repairs what the sources' own text proves, then reports what is left.
      if (p.bools.has("list")) {
        const issues = listIssues(rdir);
        if (p.bools.has("json")) process.stdout.write(JSON.stringify(issues, null, 2) + "\n");
        else if (!issues.length) process.stdout.write("ultrasearch relink: nothing to repair — every source cites a page and reads as a document.\n");
        else for (const i of issues) process.stdout.write(`${i.id}  ${i.reason}  ${i.url}\n    ${i.detail}\n    → ${i.fix}\n`);
        return;
      }
      if (!p.values.id && !p.values.url) {
        const { repaired, remaining } = autoRelink(rdir);
        if (p.bools.has("json")) {
          process.stdout.write(JSON.stringify({ repaired, remaining }, null, 2) + "\n");
          return;
        }
        for (const r of repaired) process.stderr.write(`ultrasearch: ${r.id} now cites ${r.to} (was ${r.from})\n`);
        if (!remaining.length) {
          process.stdout.write(`ultrasearch relink: repaired ${repaired.length} source(s); nothing left to fix.\n`);
          return;
        }
        process.stdout.write(`ultrasearch relink: repaired ${repaired.length}, ${remaining.length} need you:\n`);
        for (const i of remaining) process.stdout.write(`${i.id}  ${i.reason}  ${i.url}\n    ${i.detail}\n    → ${i.fix}\n`);
        return;
      }
      const id = p.values.id;
      const url = p.values.url;
      if (!id) fail("missing --id <S#> (or pass --list)");
      if (!url) fail("missing --url <page>");
      const r = relink(rdir, id, url, { title: p.values.title });
      if (p.bools.has("json")) {
        process.stdout.write(JSON.stringify(r, null, 2) + "\n");
      } else if (r.relinked) {
        process.stderr.write(`ultrasearch: ${r.id} now cites ${r.to} (was ${r.from})\n`);
      } else {
        process.stderr.write(`ultrasearch: ${r.note ?? "not relinked"}\n`);
      }
      if (!r.relinked) process.exit(1);
      return;
    }
  }
}

// Only run when invoked directly (node scripts/ultrasearch.mjs), not when
// imported by tests. Realpath both sides so a symlinked path (macOS /tmp →
// /private/tmp, a globally-linked skill folder) still matches.
//
// Deliberately NOT the engine's `isInvokedDirectly`, and renamed so the two
// cannot be confused. A genuine homonym: the engine matches argv[1]'s basename
// against the configured brand, which is right for a binary on PATH; this
// compares resolved realpaths against THIS module's own URL, which is what
// keeps a symlinked checkout from auto-running under vitest. Renaming is this
// repo's documented answer to a homonym (see scripts/engine-forks.json).
function invokedAsThisModule(): boolean {
  const argv1 = process.argv[1];
  if (argv1 === undefined) return false;
  const modulePath = fileURLToPath(import.meta.url);
  try {
    if (realpathSync(argv1) === realpathSync(modulePath)) return true;
  } catch {
    /* a path may be virtual — fall through */
  }
  return import.meta.url === pathToFileURL(argv1).href;
}

if (invokedAsThisModule()) {
  main().catch((e) => fail((e as Error).message));
}
