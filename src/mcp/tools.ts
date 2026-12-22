import {
  ALL_BACKENDS,
  ALL_BROWSER_MODES,
  ALL_DEPTHS,
  ALL_MODES,
  ALL_SEARCH_PROFILES,
  ALL_TEMPLATES,
  ALL_WEB_ENGINES,
  LEGACY_BACKEND_ALIASES,
} from "../types.js";
import { ANNOTATIONS_SINCE, RICH_TOOLS_SINCE, type JsonSchema, type JsonSchemaProp, type ProtocolVersion } from "../engine.js";
import { isNoWrite } from "../no-write.js";

// What the server advertises. Pure data — nothing here imports the retrieval
// pipeline, so the declarations can be asserted in a test without reaching the
// network. handlers.ts is where these names become work.

export type { ToolDecl } from "../engine.js";
import type { ToolDecl } from "../engine.js";

// Every spelling the engine accepts, so a model that writes a valid token is
// never rejected by schema validation for something the engine understood.
const MODE_ENUM = [...ALL_MODES].sort();
const DEPTH_ENUM = [...ALL_DEPTHS].sort();
// The deprecated `claude` spelling of `host` stays valid input, so a client
// written before the rename is not rejected by schema validation.
const LEGACY_ENUM = Object.keys(LEGACY_BACKEND_ALIASES);
const BACKEND_ENUM = [...ALL_BACKENDS, ...LEGACY_ENUM].sort();

// `--harnesses` (src/harness.ts): opt-in, the default asks no other harness.
const harnessesProp: JsonSchemaProp = {
  type: "string",
  description:
    "Opt-in: other agent CLIs installed on this machine also search the run's queries and read pages every reader was refused — " +
    "`none` (default), `auto` (every installed one but the harness you are running in), or a list like `codex,opencode`. " +
    "Read-only and timed out; a page text relayed by a model is marked `relayed`.",
};

const runProp: JsonSchemaProp = { type: "string", description: "The dossier directory returned by ultrasearch_gather." };
const questionProp: JsonSchemaProp = { type: "string", description: "The topic or question, in natural language." };
const modeProp: JsonSchemaProp = {
  type: "string",
  enum: MODE_ENUM,
  description:
    "Which research profile to use: topic (general), bug (an error — StackOverflow/GitHub/HN), research (scholarly APIs + BibTeX), clinical (PubMed, Europe PMC, ClinicalTrials.gov — a clinical or biomedical question; no arXiv; BibTeX), learn (a lesson), startup (market and competitors), deals (coupons and discount codes for a merchant — pair with lang + region for the country; writes codes.json). Use flights for live fare comparisons. Default: topic.",
};
const langProp: JsonSchemaProp = { type: "string", description: "Search language, e.g. 'fr'. Default: en." };
const templateProp: JsonSchemaProp = {
  type: "string",
  enum: [...ALL_TEMPLATES].sort(),
  description:
    "The report template the dossier asks for, when not the mode's own — any mode's, or 'verification' (verdict, reference-by-reference table, " +
    "discrepancies, not verifiable). Headings are free; ultrasearch_check only expects an 'Open questions' section.",
};

// The web-search lane, as an MCP client sees it: structured args, not a file
// path. A client passes values, so the payload comes inline here where the CLI
// takes `--web-results <file>`.
const webResultsProp: JsonSchemaProp = {
  type: "array",
  items: { type: "object" },
  description:
    "Your own web-search hits — [{url, title, snippet}, …], the main way to find pages. " +
    "Search first; the engine then fetches, ranks and dedupes the pages. " +
    "A bare list of URL strings works too. For ultrasearch_ingest, a hit may add citeUrl: the text is read from url and that page is cited. " +
    "A page that answered with a human check (`human_checks` in a result) comes back as {url, pageText, readAs}: its text as your own fetch or browser tool read it, " +
    "readAs 'verbatim' only for the page's own words, else 'digest' (a tool's summary: it supports a claim, never a quotation).",
};
const searchProfileProp: JsonSchemaProp = {
  type: "string",
  enum: [...ALL_SEARCH_PROFILES].sort(),
  description:
    "How wide discovery casts: 'light' = your web_results lane + the mode's API backends (no scraped cascade, no SearXNG); 'full' = also fuse the keyless " +
    "engines and SearXNG; 'auto' (default) = light when web_results is given, full when it is not.",
};
const webEngineProp: JsonSchemaProp = {
  type: "string",
  enum: [...ALL_WEB_ENGINES, ...LEGACY_ENUM].sort(),
  description:
    "Pin the keyless discovery engine instead of running the fallback cascade. 'auto' (default) cascades; 'host' means your web_results lane (your own built-in web search) IS the discovery ('claude' is a deprecated alias).",
};
const searxngProp: JsonSchemaProp = { type: "string", description: "SearXNG base URL (optional self-hosted container; auto-detected on localhost:8888)." };
const firecrawlProp: JsonSchemaProp = {
  type: "string",
  description:
    "Firecrawl base URL for browser-rendered extraction; 'off' disables it. Auto-detected on localhost:3002: a self-hosted (Docker) Firecrawl reads every page first; Firecrawl Local only rescues pages the built-in reader could not read, and starts itself on the first such page when installed. Extraction only — it does not discover.",
};

const browserProp: JsonSchemaProp = {
  type: "string",
  enum: [...ALL_BROWSER_MODES].sort(),
  description:
    "The browser rung: a real, separate Chrome or Brave (its own profile) renders the pages the built-in reader cannot — JS shells, consent and anti-bot walls. " +
    "'fallback' = only a page that was refused, walled or empty; 'always' = every web page (slow); 'off' = never. Default: fallback when a browser is " +
    "installed and a window can be shown, else off (ULTRASEARCH_BROWSER_FETCH overrides it). A window may appear while the call runs; it is closed when the " +
    "call ends. It never accepts a consent wall for the user and never solves a challenge.",
};

// The line every retrieval tool carries. The whole point of this skill is that
// the answer comes from fetched pages, and a model that treats a dossier as
// optional has already lost the property it was reaching for.
const GROUNDING_NOTE = "Returns SOURCES, not an answer — you write the report from them, citing [S#], and prove it with ultrasearch_check.";

export const TOOLS: ToolDecl[] = [
  {
    name: "ultrasearch_flights",
    title: "Compare flight prices",
    description:
      "Read live public flight search pages and return timestamped itinerary cards. Pass offers from the same search to rank comparable seller totals and alternatives.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "Google Flights search URL, FROM TO YYYY-MM-DD [YYYY-MM-DD], or ORIGIN[,ORIGIN] ANY YYYY-MM for the Ryanair destination and date calendar.",
        },
        nights: { type: "string", description: "Stay duration for ANY calendar searches, e.g. 3 or 2-4. Default 2-4 nights." },
        compare_lang: {
          type: "string",
          description: "Also read the exact Google search in this language and repeat in reverse if matching flight prices differ.",
        },
        adults: { type: "number", description: "Adult count for route input (1 to 9)." },
        cabin: { type: "string", enum: ["economy", "premiumeconomy", "business", "first"], description: "Travel cabin for route input." },
        flex: { type: "boolean", description: "Also search dates up to three days away, preserving stay length." },
        offers: {
          type: "array",
          items: { type: "object" },
          description:
            "Rank observations instead of looking up a route. Each has itinerary, seller, conditions, variant, passengers, optional extraTransferEUR and displayed and/or verified quotes. Each quote needs url, observedAt, amountEUR, priceBasis (party or per-person) and whole-party requiredExtrasEUR (null if unknown).",
        },
        lang: langProp,
        region: { type: "string", description: "Market country code, e.g. DE." },
        browser: browserProp,
      },
      required: [],
    },
  },
  {
    name: "ultrasearch_search",
    title: "Search one backend, write nothing",
    description:
      "Run one query against ONE search backend and get ranked results back. Writes nothing and keeps no dossier — this is the cheap lookup for a single " +
      "fact, or a probe to see what a backend knows before committing to a full gather. For anything you intend to cite, use ultrasearch_gather.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "The search query." },
        backend: {
          type: "string",
          enum: BACKEND_ENUM,
          description:
            "Which backend to query. There is no default: a general web sweep is what ultrasearch_gather does, and picking one here is the point of this tool. " +
            "Use stackexchange/github/hackernews for a bug, arxiv/openalex/pubmed/crossref/zenodo for research, wikipedia for a definition, duckduckgo/mojeek/marginalia for the open web.",
        },
        lang: langProp,
        max_sources: { type: "number", description: "Cap on results returned (default 10)." },
        browser: browserProp,
      },
      required: ["query", "backend"],
    },
  },
  {
    name: "ultrasearch_gather",
    title: "Build a cited dossier from the web",
    description:
      "Fetch and dedupe pages into a dossier on disk: sources.json, one file per source, DOSSIER.md and manifest.json. Returns the dossier directory. " +
      "Pass your own web-search hits as `web_results`: they find much more than the free search engines used without them. " +
      "SLOW and network-bound: depth 'summary' is about 30s, 'standard' 2-4 minutes, 'deep' 10-20 minutes — 'standard' is the default here because a client " +
      "that times out mid-gather loses the run. " +
      GROUNDING_NOTE,
    inputSchema: {
      type: "object",
      properties: {
        question: questionProp,
        web_results: webResultsProp,
        search: searchProfileProp,
        mode: modeProp,
        depth: {
          type: "string",
          enum: DEPTH_ENUM,
          description: "How much to fetch and keep per source: summary (one fact, ~30s), standard (2-4 min), deep (whole texts, 10-20 min). Default: standard.",
        },
        backends: { type: "array", items: { type: "string" }, enum: BACKEND_ENUM, description: "Override the mode's backend profile." },
        queries: { type: "array", items: { type: "string" }, description: "Your own query variants, instead of the planner's." },
        max_sources: { type: "number", description: "Cap on sources kept (default: per depth)." },
        per_source: { type: "number", description: "Max excerpts kept per source (default: per depth)." },
        lang: langProp,
        region: { type: "string", description: "Region/country for locale-aware search (else derived from lang)." },
        since: { type: "string", description: "Recency filter, where the backend supports it (e.g. 2024)." },
        seed_domains: { type: "array", items: { type: "string" }, description: "Primary hosts to also search with site: and rank as primary." },
        harnesses: harnessesProp,
        exclude_domains: { type: "array", items: { type: "string" }, description: "Hosts to drop from results." },
        web_engine: webEngineProp,
        searxng: searxngProp,
        firecrawl: firecrawlProp,
        browser: browserProp,
        template: templateProp,
        out: { type: "string", description: "Absolute directory to write the dossier to (default: a timestamped dir under the temp root)." },
        force: {
          type: "boolean",
          description:
            "Gather into an `out` that already holds a REPORT.md/SUMMARY.md. Refused without it: the sources are renumbered from S1, so that report would cite the wrong pages (it is kept, and must be rewritten).",
        },
      },
      required: ["question"],
    },
  },
  {
    name: "ultrasearch_ingest",
    title: "Ingest many URLs into a dossier at once",
    description:
      "The batch form of ultrasearch_fetch: fold a whole set of your own web-search hits into an existing dossier in one call, each becoming a citable [S#]. " +
      "Use this instead of calling ultrasearch_fetch once per URL. Every URL comes back with an outcome — added, already present, or refused with the reason.",
    inputSchema: {
      type: "object",
      properties: {
        run: runProp,
        web_results: webResultsProp,
        urls: { type: "array", items: { type: "string" }, description: "Plain list of absolute http(s) URLs (alternative to web_results)." },
        question: { type: "string", description: "What you're looking for on these pages — ranks the excerpts kept. Defaults to the dossier's question." },
        firecrawl: firecrawlProp,
        browser: browserProp,
        harnesses: harnessesProp,
        template: { ...templateProp, description: `${templateProp.description} Alone (no urls/web_results), it only switches the template.` },
      },
      required: ["run"],
    },
  },
  {
    name: "ultrasearch_fetch",
    title: "Ingest one URL into a dossier",
    description:
      "Fetch a specific URL, extract and rank its text, and add it to an existing dossier as a new [S#] you can cite. This is how you fold in a page you " +
      "found yourself — including via your own web search — so that it becomes citable evidence rather than an uncited assertion.",
    inputSchema: {
      type: "object",
      properties: {
        run: runProp,
        url: { type: "string", description: "Absolute http(s) URL to fetch." },
        question: { type: "string", description: "What you're looking for on the page — ranks the excerpts kept. Defaults to the dossier's question." },
        title: { type: "string", description: "Override the extracted title." },
        cite_url: {
          type: "string",
          description: "Read the text from `url` but record THIS page as the citation. For when `url` is an API endpoint whose document you already know.",
        },
        browser: browserProp,
        harnesses: harnessesProp,
      },
      required: ["run", "url"],
    },
  },
  {
    name: "ultrasearch_check",
    title: "Validate a report's citations",
    description:
      "The grounding gate. Prove every [S#] in your report resolves to a real source in the dossier, and that enough of the prose is cited at all. A result " +
      "with ok:false is a real verdict, not a tool failure — read the errors, fix the report, and check again.",
    inputSchema: {
      type: "object",
      properties: {
        run: runProp,
        semantic: { type: "boolean", description: "Also fold in recorded verify verdicts, failing on a refuted or unsupported claim." },
        require_verify: { type: "boolean", description: "Fail when no verdicts have been recorded yet." },
        strict_numerals: { type: "boolean", description: "Every number in the prose must appear in a cited source." },
        fail_on_wall: {
          type: "boolean",
          description:
            "Also fail when a cited source holds only a snippet or a near-empty extract. A cited wall (cookie/consent/anti-bot page) fails regardless.",
        },
        min_sources: { type: "number", description: "Fail when the dossier holds fewer on-topic sources than this." },
      },
      required: ["run"],
    },
  },
  {
    name: "ultrasearch_relink",
    title: "Repair source citations in a dossier",
    description:
      "Fix sources that cite something a reader cannot open — a machine endpoint rather than the document's page — and list the ones only you can settle. " +
      "Called bare it repairs every source whose stored text names its own document (no network); pass id + url to point one at a page you found.",
    inputSchema: {
      type: "object",
      properties: {
        run: runProp,
        list: { type: "boolean", description: "Dry run: report what needs repair and change nothing." },
        id: { type: "string", description: 'The source to repoint, e.g. "S12". Requires url.' },
        url: { type: "string", description: "The page that source should cite. Requires id." },
        title: { type: "string", description: "Override the repaired source's title." },
      },
      required: ["run"],
    },
  },
  {
    name: "ultrasearch_drop",
    title: "Remove sources from a dossier",
    description:
      "Take sources out of a dossier — by id, or every source of a kind: `wall` (the page was a cookie/consent/anti-bot wall), `snippet` (only the search " +
      "snippet is on file), `offtopic` (flagged by gather as unrelated). Ids stay stable: the gaps remain and a dropped id is never reused. Use dry_run first.",
    inputSchema: {
      type: "object",
      properties: {
        run: runProp,
        ids: { type: "array", items: { type: "string" }, description: 'The sources to remove, e.g. ["S43", "S44"].' },
        where: { type: "string", enum: ["offtopic", "snippet", "wall"], description: "Remove every source of this kind." },
        dry_run: { type: "boolean", description: "List what would be removed and change nothing." },
      },
      required: ["run"],
    },
  },
  {
    name: "ultrasearch_verify",
    title: "Build a claim-support worklist",
    description:
      "Go past 'the citation resolves' to 'the source actually supports the claim'. Emits a deterministic claim-by-source worklist from the dossier and its " +
      "report, for you to adjudicate each pair as supported / partial / refuted / unsupported.",
    inputSchema: {
      type: "object",
      properties: {
        run: runProp,
        max_verify: { type: "number", description: "Cap on the number of claim/source pairs emitted." },
        shards: { type: "number", description: "Split the worklist into this many shards, to adjudicate in parallel." },
        shard: { type: "number", description: "Which shard to emit, 0-based." },
      },
      required: ["run"],
    },
  },
  {
    name: "ultrasearch_render",
    title: "Render the dossier to HTML and Markdown",
    description:
      "Turn a dossier plus the report you wrote into a self-contained index.html and index.md, with citations linked to their sources. Run it after " +
      "ultrasearch_check passes — rendering an unvalidated report just makes an ungrounded document look finished.",
    inputSchema: {
      type: "object",
      properties: { run: runProp, no_html: { type: "boolean", description: "Skip index.html." }, no_md: { type: "boolean", description: "Skip index.md." } },
      required: ["run"],
    },
  },
  {
    name: "ultrasearch_plan",
    title: "Decompose a question into sub-questions",
    description:
      "Split a broad question into independent sub-questions, each with its own deterministic dossier directory. This is the front half of deep research: " +
      "gather each sub-question separately, then ultrasearch_merge them into one dossier with stable [S#] ids.",
    inputSchema: {
      type: "object",
      properties: {
        question: questionProp,
        mode: modeProp,
        subquestions: { type: "array", items: { type: "string" }, description: "Your own sub-questions, instead of the planner's." },
        max_subquestions: { type: "number", description: "Cap on how many are emitted." },
        run_root: { type: "string", description: "Absolute directory to root the per-sub-question dossier paths at." },
      },
      required: ["question"],
    },
  },
  {
    name: "ultrasearch_merge",
    title: "Merge sub-dossiers into one",
    description:
      "Union several dossiers into a master one, re-assigning [S#] ids so they stay stable and unique across the merge. The back half of deep research: " +
      "you write ONE report against the merged dossier, not one per sub-question.",
    inputSchema: {
      type: "object",
      properties: {
        runs: { type: "array", items: { type: "string" }, description: "The sub-dossier directories to union." },
        master: { type: "string", description: "Absolute output directory (default: derived from mode and question)." },
        question: { type: "string", description: "The original umbrella question." },
        mode: modeProp,
        force: {
          type: "boolean",
          description: "Merge into a `master` that already holds a REPORT.md/SUMMARY.md (kept; it must be rewritten against the merged ids).",
        },
      },
      required: ["runs"],
    },
  },
  {
    name: "ultrasearch_brainstorm",
    title: "Probe a vague question before researching it",
    description:
      "Turn a question too vague to research into angles worth taking and the clarifying questions worth asking first. Use it when the ask is broad enough " +
      "that a gather would return a shallow dossier about the wrong thing.",
    inputSchema: {
      type: "object",
      properties: {
        question: questionProp,
        mode: modeProp,
        out: { type: "string", description: "Absolute directory to write BRAINSTORM.md to." },
        browser: browserProp,
      },
      required: ["question"],
    },
  },
  {
    name: "ultrasearch_refcheck",
    title: "Check a bibliography against PubMed and Crossref",
    description:
      "Check a reference list the way a reviewer would: resolve each reference on PubMed (E-utilities) or Crossref, diff authors, title, NLM journal, year, " +
      "volume, issue, pages and DOI field by field, and check every cited DOI on doi.org. With a citing text (or a document whose body precedes its reference " +
      "list), it also lists references never cited, calls with no reference, the Vancouver first-citation order, and every figure a citing passage states " +
      "that the cited abstract lacks. Writes refcheck.json, REFCHECK.md and a dossier in which source S<n> is reference n — write a report from it and " +
      "prove it with ultrasearch_check.",
    inputSchema: {
      type: "object",
      properties: {
        refs: {
          type: "string",
          description: "Absolute path to the reference list: numbered Vancouver (.txt/.md, or a .docx/.pdf with a References heading) or .bib.",
        },
        citing: { type: "string", description: "Absolute path to the text that cites them (.md/.txt/.docx/.pdf). Defaults to the body of `refs`." },
        out: { type: "string", description: "Absolute output directory (default: a timestamped dir under the temp root)." },
        offline: { type: "boolean", description: "Parse and read the citing text only — no PubMed, Crossref or doi.org." },
        force: {
          type: "boolean",
          description: "Write into an `out` that already holds a REPORT.md/SUMMARY.md from an earlier run (they are kept, and must be re-checked).",
        },
      },
      required: ["refs"],
    },
  },
  {
    name: "ultrasearch_modes",
    title: "List the research modes",
    description: "What each mode is for and which backends it searches. Read this when unsure which mode a question belongs to. Writes nothing.",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "ultrasearch_read",
    title: "Read a file from a dossier",
    description:
      "Read a file, or a line range of one, from a dossier — DOSSIER.md, a source file, manifest.json, VERIFY.todo.json. Reads are confined to the dossier " +
      "directory; anything else is your own file tool's job.",
    inputSchema: {
      type: "object",
      properties: {
        run: runProp,
        path: { type: "string", description: "Path relative to the dossier (e.g. 'DOSSIER.md', 'sources/S1.md'), or an absolute path inside it." },
        start_line: { type: "number", description: "First line to return, 1-based (default 1)." },
        end_line: { type: "number", description: "Last line to return, inclusive (default: end of file, capped)." },
      },
      required: ["run", "path"],
    },
    outputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        start_line: { type: "number" },
        end_line: { type: "number" },
        total_lines: { type: "number" },
        truncated: { type: "boolean" },
        content: { type: "string" },
      },
      required: ["path", "start_line", "end_line", "total_lines", "truncated", "content"],
    },
  },
];

// Every write lands in a dossier the caller named. The one tool that removes
// anything, `ultrasearch_drop`, removes sources from such a dossier and is
// annotated destructive so a client asks first. WRITE_TOOLS stays empty rather
// than absent, so the shape matches the sibling servers and --allow-write
// remains meaningful if a cache-clean tool is ever added.
export const WRITE_TOOLS: ToolDecl[] = [];

// Behavioural hints clients use to decide what needs a confirmation prompt.
//
// The read-only line is drawn at the USER'S environment. `gather`, `fetch`,
// `merge`, `brainstorm` and `render` all write a dossier — but to a directory
// the caller chose or to the temp root, never over anything a person authored.
// They are still writes: the caller is told to go open the result.
export const TOOL_META: Record<string, { write?: boolean; destructive?: boolean; idempotent?: boolean; openWorld?: boolean }> = {
  ultrasearch_flights: { openWorld: true },
  ultrasearch_search: { openWorld: true },
  ultrasearch_gather: { write: true, destructive: false, idempotent: false, openWorld: true },
  ultrasearch_fetch: { write: true, destructive: false, idempotent: true, openWorld: true },
  // Idempotent for the same reason `fetch` is: a URL already in the dossier
  // comes back as its existing [S#] rather than a second copy.
  ultrasearch_ingest: { write: true, destructive: false, idempotent: true, openWorld: true },
  ultrasearch_check: { openWorld: false },
  ultrasearch_relink: { write: true, destructive: false, idempotent: true, openWorld: false },
  ultrasearch_drop: { write: true, destructive: true, idempotent: true, openWorld: false },
  ultrasearch_verify: { write: true, destructive: false, idempotent: true, openWorld: false },
  ultrasearch_render: { write: true, destructive: false, idempotent: true, openWorld: false },
  ultrasearch_plan: { openWorld: false },
  ultrasearch_merge: { write: true, destructive: false, idempotent: true, openWorld: false },
  ultrasearch_brainstorm: { write: true, destructive: false, idempotent: true, openWorld: false },
  ultrasearch_refcheck: { write: true, destructive: false, idempotent: true, openWorld: true },
  ultrasearch_modes: { openWorld: false },
  ultrasearch_read: { openWorld: false },
};

export function annotationsFor(name: string): Record<string, boolean> | undefined {
  const meta = TOOL_META[name];
  if (!meta) return undefined;
  // Under ULTRASEARCH_NO_WRITE nothing reaches the filesystem, so every tool is
  // genuinely read-only w.r.t. the user's environment and a client should stop
  // prompting for confirmation. The annotation would otherwise describe a
  // capability the server has been stripped of.
  if (isNoWrite()) return { readOnlyHint: true, openWorldHint: meta.openWorld === true };
  return {
    readOnlyHint: !meta.write,
    ...(meta.write ? { destructiveHint: meta.destructive === true, idempotentHint: meta.idempotent === true } : {}),
    openWorldHint: meta.openWorld === true,
  };
}

export interface ToolsForOptions {
  defaultRun?: string;
  allowWrite?: boolean;
}

// The tool list as one client should see it: gated on what the server was
// started with, and on how new the negotiated protocol is.
export function toolsFor(protocolVersion: ProtocolVersion, opts: ToolsForOptions = {}): ToolDecl[] {
  const base = opts.allowWrite ? [...TOOLS, ...WRITE_TOOLS] : TOOLS;
  const withAnnotations = protocolVersion >= ANNOTATIONS_SINCE;
  const withRich = protocolVersion >= RICH_TOOLS_SINCE;

  return base.map((t) => {
    const decl: ToolDecl = {
      name: t.name,
      description: t.description,
      inputSchema: applyDefaultRun(t.inputSchema, opts.defaultRun),
    };
    if (withRich && t.title) decl.title = t.title;
    if (withRich && t.outputSchema) decl.outputSchema = t.outputSchema;
    if (withAnnotations) {
      const a = annotationsFor(t.name);
      if (a) decl.annotations = a;
    }
    return decl;
  });
}

// With a server-level default dossier, `run` stops being required and its
// description names the default — so a client working one dossier can call
// every tool with no run argument at all.
function applyDefaultRun(schema: JsonSchema, defaultRun?: string): JsonSchema {
  const existing = schema.properties.run;
  if (!defaultRun || !existing) return schema;
  return {
    type: "object",
    properties: {
      ...schema.properties,
      run: { ...existing, description: `${existing.description} Optional — defaults to ${defaultRun}.` },
    },
    required: schema.required.filter((r) => r !== "run"),
  };
}
