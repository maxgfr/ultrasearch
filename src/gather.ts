import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { merchantOf, namesMerchant } from "./codes.js";
import { siteBannerText } from "./banner.js";
import { detectHarness, type HarnessName, harnessMaxReads, readVia, resolveHarnesses, worthAHarness } from "./harness.js";
import { VERSION, RECALL_FLOORS, PAGES_PER_DEPTH, WEB_BREADTH_PER_DEPTH } from "./types.js";
import { hostMeta } from "./human-check.js";
import type {
  SourceMeta,
  BackendKind,
  BackendResult,
  GatherOptions,
  Manifest,
  ManifestServices,
  ModeProfile,
  RawSource,
  RunContext,
  SearchProfile,
  Source,
} from "./types.js";
import { getMode } from "./modes/registry.js";
import { partlyAnswered, runBackends, unanswered } from "./backends/registry.js";
import { bestExcerpt, rescueViaWayback, DEAD_LINK_STATUS, type ExtractResult } from "./backends/fetch.js";
import { scrapeViaFirecrawl } from "./backends/firecrawl.js";
import { templateFor } from "./templates.js";
import { docFormatForUrl } from "./backends/doc.js";
import { cachedFetchAndExtract } from "./cache.js";
import { redactDeep, redactUrl } from "./redact.js";
import { buildMatcher, challengeUrl, claimRunDir, firecrawlText, fuse, termCoverage, UNDER_COVERED_MIN, underCovered } from "./engine.js";
import { firecrawlLocalTried, isWordedWall, looksLikeWall, MIN_USEFUL_CHARS, readPastCachedWall, usefulChars } from "./walls.js";
import { redirectedHome, searchPageOf } from "./listing.js";
import { identityKeys, readFromEutils, sameTitledPaper, type TitledRecord } from "./identity.js";

// The placeholder the scholarly backends write where an abstract would be.
const NO_ABSTRACT_RE = /\(no abstract provided by [^)]*\)/gi;
// One PubMed record or PMC article has several addresses (the legacy
// www.ncbi.nlm.nih.gov/pmc/articles/… host, an efetch, a Europe PMC XML URL);
// fused under its page's one address, two hits on it are one source.
function atNcbiPage(it: RawSource): RawSource {
  const doc = ncbiDocument(it.url);
  return doc && doc.citeUrl !== it.url ? { ...it, url: doc.citeUrl } : it;
}

// Fold items that share a DOI, PMID, PMCID or arXiv id — or, after hydration
// followed their redirects, one address (urlIdentity) — into one: the copy
// holding real text wins over a snippet, then the longer text, then the earlier
// (better-fused) item; the losers' other URLs are kept on the winner as
// `alsoAt`. Fusion already merged equal addresses, but only the ones the hits
// were given under: four hits redirected onto one Web of Science record were
// four sources.
export function mergeSameRecord(items: RawSource[]): { kept: RawSource[]; merged: number } {
  const owner = new Map<string, RawSource>();
  const keysOf = new Map<RawSource, string[]>();
  const out: RawSource[] = [];
  const better = (a: RawSource, b: RawSource): boolean =>
    (a.fullText !== false) !== (b.fullText !== false) ? a.fullText !== false : (a.text?.length ?? 0) > (b.text?.length ?? 0);
  const titled = (it: RawSource, keys: readonly string[]): TitledRecord => ({
    title: it.title,
    keys: keys.filter((k) => !k.startsWith("url:")),
    year: it.meta?.year,
  });
  let merged = 0;
  for (const it of items) {
    const keys = [...identityKeys(it.url, it.meta, readFromEutils(it.meta?.textVia) ? it.text : undefined), `url:${urlIdentity(it.url)}`];
    const prior = keys.map((k) => owner.get(k)).find(Boolean) ?? out.find((o) => sameTitledPaper(titled(o, keysOf.get(o) ?? []), titled(it, keys)));
    if (!prior) {
      out.push(it);
      keysOf.set(it, keys);
      for (const k of keys) owner.set(k, it);
      continue;
    }
    merged++;
    const [win, lose] = better(it, prior) ? [it, prior] : [prior, it];
    const also = [...new Set([...((win.meta?.alsoAt as string[] | undefined) ?? []), lose.url, ...((lose.meta?.alsoAt as string[] | undefined) ?? [])])].filter(
      (u) => urlIdentity(u) !== urlIdentity(win.url),
    );
    // The loser hands over what it KNOWS about the record (DOI, authors, year)
    // — never how ITS text was read. Inheriting those made a page read directly
    // look as if it came through E-utilities or the Wayback Machine, and
    // `readFromEutils(textVia)` then mined the wrong text for identifiers.
    const { textVia: _via, waybackSnapshot: _snapshot, extractor: _extractor, ...known } = lose.meta ?? {};
    win.meta = { ...known, ...win.meta, ...(also.length ? { alsoAt: also } : {}) };
    if (!also.length) delete win.meta.alsoAt;
    if (win !== prior) out[out.indexOf(prior)] = win;
    const all = [...new Set([...(keysOf.get(prior) ?? []), ...keys])];
    keysOf.set(win, all);
    for (const k of all) owner.set(k, win);
  }
  return { kept: out, merged };
}

const TITLE_SHARE = 1 / 3;
const TEXT_SHARE = 1 / 2;
/** Above this, the text settles it whatever the title says. */
const FULL_TEXT_SHARE = 0.8;

/**
 * The records an API returned that share too few of the question's words: under
 * a third in the title and most of the others missing from the text. The worst
 * go first, and never so many that fewer than `floor` sources stay. A word that
 * no two records hold counts for none: a question in French has few in English
 * records, and would leave out the very paper it is about.
 */
export function barelyMatching(items: RawSource[], question: string, floor: number): RawSource[] {
  const matcher = buildMatcher(question, Number.POSITIVE_INFINITY);
  const records = items
    .filter((it) => it.backend !== "host")
    .map((it) => ({ it, inTitle: matcher.matchLine(it.title), inText: matcher.matchLine(`${it.title}\n${it.text || it.snippet}`) }));
  const common = [...matcher.matchLine(question)].filter((t) => records.filter((r) => r.inText.has(t)).length > 1);
  // "vitamin d" is a term of its own beside "vitamin": counting both would give one idea two votes.
  const shared = common.filter((t) => !common.some((longer) => longer !== t && ` ${longer} `.includes(` ${t} `)));
  if (shared.length < 4) return [];
  const share = (held: ReadonlySet<string>): number => shared.filter((t) => held.has(t)).length / shared.length;
  return records
    .map(({ it, inTitle, inText }) => ({ it, title: share(inTitle), text: share(inText) }))
    .filter((r) => r.text < TEXT_SHARE || (r.title < TITLE_SHARE && r.text <= FULL_TEXT_SHARE))
    .sort((a, b) => a.title + a.text - (b.title + b.text))
    .slice(0, Math.max(0, items.length - floor))
    .map((r) => r.it);
}

// The backends whose `text` is a record's title + abstract, not a page read:
// their text is only as good as the abstract they had.
const ABSTRACT_BACKENDS = new Set<string>(["crossref", "europepmc", "semanticscholar", "openalex", "dblp", "zenodo"]);
import { ncbiDocument, readNcbiDocument, type NcbiDocument, type NcbiRead } from "./providers/ncbi.js";
import { resolveProvider } from "./providers.js";
import { acceptLanguageHeader } from "./locale.js";
import { type KeptDossier, RENUMBERS, reportsOverwritten, staleReportNote, writeDossier } from "./dossier.js";
import { isNoWrite } from "./no-write.js";
import { describeServices, firecrawlLocalStandingBy } from "./services.js";
import { BROWSER_RESCUE_CAP, rescuesEmptyRead, resolveBrowserRung } from "./browser.js";
import {
  domainOf,
  runId,
  slugify,
  planVariants,
  rankedKeywords,
  identityKey,
  canonicalizeUrl,
  buildBm25Index,
  bm25Score,
  bm25MatchedTerms,
  bm25Tokenize,
  applyRelevanceFloor,
  recencyScore,
  dedupeNearDuplicates,
  diversify,
  trustScore,
  mapLimit,
  RUN_SLUG,
  arxivIdFromUrl,
  urlIdentity,
} from "./util.js";
import type { Bm25Doc } from "./util.js";
import { arxivMeta, arxivText, readArxivRecords, type ArxivRecord } from "./backends/arxiv.js";

// How many candidates beyond maxSources to hydrate so content-aware re-ranking
// can promote a deeply-relevant page a backend ranked low.
const OVERSHOOT: Record<string, number> = { summary: 5, standard: 10, deep: 20 };
const HYDRATE_CONCURRENCY = 6;
// A kept source is flagged off-topic when it matches under this share of the
// question's word terms AND scores under this on content (BM25, pool-relative).
// Both, so a short page that names every term, or a long one that scores on a
// single repeated term, is left alone. The share is weighted by each term's IDF
// over the pool: on a long question, words every source shares ("results",
// "data", "architecture") must not carry a page that has none of the rare ones.
// Words no source shares are left out of it: they tell no two sources apart.
const OFF_TOPIC_TERM_SHARE = 1 / 3;
const OFF_TOPIC_CONTENT = 0.2;
// A source that names none of the question's proper nouns or acronyms keeps
// this share of its score: it moves down, it is not dropped or flagged.
const NAMED_MISS_FACTOR = 0.75;
// Words that are capitalised in a title-cased question without naming anything.
const QUESTION_OPENERS = new Set(
  "what how why when where which who whom whose is are was were does do did can could should would will the a an in on for of to and or quels quelles quel quelle comment pourquoi quand où est sont les la le des une un en dans pour".split(
    " ",
  ),
);

/** Share of the question's `terms` that `matched` covers, each term weighted by its IDF over the pool (equal weights if the pool gives none). */
export function idfShare(matched: readonly string[], terms: readonly string[], idf: ReadonlyMap<string, number>): number {
  const weight = (t: string) => Math.max(idf.get(t) ?? 0, 0);
  const total = terms.reduce((sum, t) => sum + weight(t), 0);
  if (total <= 0) return terms.length ? matched.filter((t) => terms.includes(t)).length / terms.length : 0;
  const hit = new Set(matched);
  return terms.reduce((sum, t) => sum + (hit.has(t) ? weight(t) : 0), 0) / total;
}

// The scholarly search backends that rank on any ONE query word: arXiv's API
// joins words with OR once its AND queries come back empty, Crossref ranks by
// any-word relevance, and so does Zenodo (its search ORs the words: probed
// live, "muon optimizer" counted the "muon" hits plus the "optimizer" ones). A
// real research run on efficient LLM training banked ~25 of their records that
// shared a single ambiguous word with the question — muon physics for "Muon
// optimizer", the 1990 BITNET network for "BitNet", stellar parallax for
// "Parallax attention". Each maps to the name its note gives it.
const HOMONYM_BACKENDS = new Map<string, string>([
  ["arxiv", "arXiv"],
  ["crossref", "Crossref"],
  ["zenodo", "Zenodo"],
]);

/**
 * Drop, from the arXiv, Crossref and Zenodo lists, the records that match
 * fewer than two DISTINCTIVE query terms — so a lone homonym cannot carry a
 * record in.
 * Distinctive is weighted as the off-topic flag weights it: by IDF, over the
 * whole pool every backend returned (title, snippet, abstract). A term at or
 * above the query's median IDF is distinctive; one every record shares
 * ("efficient", "training") is not, so it cannot be the second word either.
 * A question with fewer than two content words, or two of unequal weight,
 * falls back to "two of its words"; a pool under three records is left
 * alone. Returns the note, or undefined when nothing was dropped.
 */
export function dropHomonyms(results: BackendResult[], question: string): string | undefined {
  const docOf = (it: RawSource): Bm25Doc => ({ id: it.url, title: it.title || "", headings: "", body: [it.snippet, it.text].filter(Boolean).join("\n") });
  const docs = results.flatMap((r) => r.items.map(docOf));
  const bm25 = buildBm25Index(question, docs);
  // Only the words some record contains: one in none has the top IDF and would
  // push the median past the words that do tell records apart.
  const pooled = new Set(docs.flatMap((d) => bm25MatchedTerms(bm25, d)));
  const terms = bm25.queryTerms.filter((t) => /\p{L}/u.test(t) && pooled.has(t));
  // Under three records there is no IDF to weigh by (the engine gives every term 1).
  if (terms.length < 2 || bm25.N < 3) return undefined;
  const idfOf = (t: string) => bm25.idf.get(t) ?? 0;
  const sorted = terms.map(idfOf).sort((a, b) => a - b);
  const median = sorted[Math.floor((sorted.length - 1) / 2)]!;
  const distinctive = new Set(terms.filter((t) => idfOf(t) >= median));
  let dropped = 0;
  const from = new Set<string>();
  for (const r of results) {
    const label = HOMONYM_BACKENDS.get(r.backend);
    if (!label) continue;
    const before = r.items.length;
    r.items = r.items.filter((it) => {
      const matched = bm25MatchedTerms(bm25, docOf(it)).filter((t) => /\p{L}/u.test(t));
      return distinctive.size >= 2 ? matched.filter((t) => distinctive.has(t)).length >= 2 : matched.length >= 2;
    });
    dropped += before - r.items.length;
    if (r.items.length < before) from.add(label);
  }
  // Named by the backends that actually lost records, in the table's order.
  const names = [...HOMONYM_BACKENDS.values()].filter((l) => from.has(l)).join("/");
  return dropped ? `Dropped ${dropped} ${names} record(s) that matched only one distinctive word of the question — a homonym is not the subject.` : undefined;
}

/** The question's named terms, tokenised as BM25 tokenises them: capitalised words past the first (and not mere function words), acronyms anywhere. */
export function namedTerms(question: string): string[] {
  const words = question.split(/[\s,;:?!()"«»]+/).filter(Boolean);
  // A Title-Cased Question capitalises every word: then only acronyms name.
  const titleCased = words.filter((w) => /^\p{Lu}/u.test(w)).length > words.length / 2;
  const out = new Set<string>();
  words.forEach((w, i) => {
    const bare = w.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "");
    if (bare.length < 2) return;
    const acronym = /^\p{Lu}[\p{Lu}\d]+$/u.test(bare);
    // Past the first word only: a capital there is the sentence's, not a name's.
    const proper = !titleCased && /^\p{Lu}\p{Ll}{2,}/u.test(bare) && i > 0 && !QUESTION_OPENERS.has(bare.toLowerCase());
    if (!acronym && !proper) return;
    for (const t of bm25Tokenize(bare)) out.add(t);
  });
  return [...out];
}

// Round a 0..1 score component for on-disk storage: enough precision to replay
// a re-weighting exactly, short enough not to bloat sources.json.
function round4(n: number): number {
  return Number(n.toFixed(4));
}

// Heading lines (markdown "# …" emitted by htmlToText) of a fetched page —
// fed to BM25 as a boosted field so on-topic headings lift a source's score.
function headingLines(text: string): string {
  return text
    .split("\n")
    .filter((l) => /^#{1,6}\s/.test(l))
    .join("\n");
}

export interface GatherResult {
  dir: string;
  sources: Source[];
  manifest: Manifest;
  /** This run read nothing, and `dir` holds a dossier that did: it was left as it was. */
  kept?: KeptDossier;
}

const ENRICH_NUDGE =
  "agent: run another web search round at the thin areas and fold the WHOLE round in with " +
  "`ultrasearch ingest --run <dir> --web-results <f.json>` (one process, not one per URL) before writing the report.";
// `ingest` needs a dossier on disk, so under --stdout the top-up is the agent's
// own reading rather than a command it cannot run.
const ENRICH_NUDGE_NO_WRITE = "agent: run another web search round at the thin areas and read those pages directly before answering.";

// Default dossier directory under the OS temp dir, keyed by mode + question.
export function defaultRunDir(mode: string, question: string, d?: Date): string {
  return join(tmpdir(), "ultrasearch", `${mode}-${slugify(question, RUN_SLUG)}`, runId(d));
}

// The same, created: two runs of one question in one second get a folder each.
export function newRunDir(mode: string, question: string): string {
  const dir = defaultRunDir(mode, question);
  return claimRunDir(dirname(dir), basename(dir));
}

// General-web discovery engines, in cascade preference order: the more precise/
// robust engines first, broad fallbacks last. `auto` runs them as a fallback
// cascade (see runWebCascade); a pinned engine runs just that one.
const DISCOVERY: BackendKind[] = ["searxng", "duckduckgo", "ddglite", "mojeek", "marginalia"];

const ENGINE_BACKEND: Record<Exclude<GatherOptions["webEngine"], "auto" | "host">, BackendKind> = {
  searxng: "searxng",
  // Pinnable, but absent from DISCOVERY above — so `auto` never reaches for it.
  firecrawl: "firecrawl",
  ddg: "duckduckgo",
  ddglite: "ddglite",
  mojeek: "mojeek",
  marginalia: "marginalia",
};

// Apply --web-engine to the general-web discovery backends: `auto` keeps the
// profile's discovery engines (runGather then runs the full fallback cascade);
// a named engine pins to exactly that one (injecting it if the profile didn't
// list it); `host` drops web discovery (you drive it via your own web search +
// `fetch --url`). Mode-specific backends (wikipedia, scholarly APIs) are
// untouched.
function applyWebEngine(kinds: BackendKind[], engine: GatherOptions["webEngine"]): BackendKind[] {
  if (engine === "auto") return kinds;
  if (engine === "host") return kinds.filter((k) => !DISCOVERY.includes(k));
  const keep = ENGINE_BACKEND[engine];
  if (kinds.includes(keep)) return kinds.filter((k) => !DISCOVERY.includes(k) || k === keep);
  return [...kinds.filter((k) => !DISCOVERY.includes(k)), keep];
}

// Run the general-web discovery engines as a fallback cascade in preference
// order, short-circuiting as soon as `breadth` of them yield enough results — so
// web recall does not collapse when the primary engine (DDG) blocks or changes
// its markup. Walk the engines in WAVES: each wave launches only as many engines
// as are still needed to reach `breadth` satisfied ones, run CONCURRENTLY, then
// re-check. At breadth 1 every wave is a single engine, i.e. the exact sequential
// short-circuit (one at a time, stop as soon as one satisfies `perSource`). At
// deep breadth (== all discovery engines) the first wave launches them all in
// parallel — the big win over the old serial loop, and the slowest part of a
// deep run. The SET of engines queried is identical to the sequential cascade
// for deterministic responses (a wave ends exactly at the engine that reaches
// `breadth`), so the fused result is byte-for-byte unchanged.
export async function runWebCascade(engines: BackendKind[], ctx: RunContext, breadth = 1): Promise<BackendResult[]> {
  const out: BackendResult[] = [];
  let enough = 0; // engines that returned >= perSource results so far
  let i = 0;
  while (i < engines.length && enough < breadth) {
    const waveSize = Math.min(breadth - enough, engines.length - i);
    const wave = engines.slice(i, i + waveSize);
    i += waveSize;
    // runBackends preserves `wave` order (Promise.all), so `out` stays in
    // preference order across waves — provenance notes remain deterministic.
    for (const r of await runBackends(wave, ctx)) {
      out.push(r);
      if (r.items.length >= ctx.options.perSource) enough++;
    }
  }
  const tried = out.map((r) => r.backend);
  // Record provenance. At breadth 1 the cascade short-circuits on the first
  // engine that returns enough (a fallback when earlier ones blocked); at higher
  // breadth it keeps going and FUSES several independent engines for wider recall.
  const producers = out.filter((r) => r.items.length > 0).map((r) => r.backend);
  if (producers.length) {
    const lead = out.find((r) => r.items.length > 0)!;
    if (producers.length > 1) {
      lead.notes = [...lead.notes, `Web cascade fused ${producers.length} engines: ${producers.join(", ")}.`];
    } else if (tried.length > 1) {
      lead.notes = [...lead.notes, `Web cascade tried ${tried.join(" → ")}; results from ${producers.join(", ")}.`];
    }
  }
  return out;
}

/**
 * Flags that `--backends` silently turns into no-ops. Pinning the retrieval set
 * is a legitimate power-user move, but `explicit` short-circuits SIX things —
 * the resilient web cascade, `--seed-domains`, the `--rounds 2` gap round,
 * `--web-engine`, the `--search` preset, and the `--web-results` web-search lane
 * (resolveBackends returns before any of them apply). Naming them is the
 * difference between a deliberate choice and silent recall loss.
 */
export function ignoredByExplicitBackends(options: GatherOptions): string[] {
  if (!options.backends?.length) return [];
  const out: string[] = [];
  if (options.seedDomains?.length) out.push("--seed-domains");
  if ((options.rounds ?? 1) >= 2) out.push("--rounds");
  if (options.webEngine !== "auto") out.push("--web-engine");
  if (options.search && options.search !== "auto") out.push("--search");
  // The loudest one: the agent went and ran its own web search, and pinning the
  // backends threw every hit away unless "host" is in the pinned set.
  if (options.webResults?.length && !options.backends.includes("host")) out.push("--web-results");
  if (options.harnessUse?.length && !options.backends.includes("harness")) out.push("--harnesses");
  return out;
}

/**
 * Resolve the `--search` preset to a concrete discovery width.
 *
 * `auto` is the whole backward-compatibility story. It picks `light` only when
 * the agent actually supplied a web-search lane AND did not pin a specific
 * engine — a pinned `--web-engine` is a deliberate request for that engine, and
 * silently dropping it would be the kind of surprise this codebase spends the
 * `IGNORED:` line avoiding. Everything else resolves to `full`, so a harness
 * with no web search tool behaves exactly as it did before this knob existed.
 */
export function resolveSearchProfile(options: GatherOptions): Exclude<SearchProfile, "auto"> {
  const asked = options.search ?? "auto";
  if (asked !== "auto") return asked;
  if (options.webResults?.length && options.webEngine === "auto") return "light";
  return "full";
}

// Per-term coverage (`termCoverage`, `coverageWindow`, `underCovered`) lives
// in the engine now (webindex ≥ 1.36); re-exported for the modules and tests
// that import it from here.
export { coverageWindow, termCoverage, underCovered } from "./engine.js";

// Which backends a run uses: an explicit --backends override, else the mode's
// profile (plus its deep-only backends at --depth deep), then the --web-engine
// discovery filter, then the --search width, then the web-search lane.
export function resolveBackends(options: GatherOptions, mode: ModeProfile): BackendKind[] {
  if (options.backends?.length) return [...new Set(options.backends)];
  const base = options.depth === "deep" ? [...mode.backends, ...mode.deepOnly] : [...mode.backends];
  const withEngine = applyWebEngine(base, options.webEngine);
  // `light` drops the scraped / self-hosted DISCOVERY engines: the web search
  // lane IS the discovery. Firecrawl is untouched by design — it extracts pages,
  // it does not find them, so it keeps rescuing consent walls in either profile.
  const profile = resolveSearchProfile(options);
  const discovery = profile === "light" ? withEngine.filter((k) => !DISCOVERY.includes(k)) : withEngine;
  // `max` means every lane, so it supersedes a pinned --web-engine (reported by
  // ignoredByMaxProfile) and adds Firecrawl's own /search. Firecrawl is normally
  // excluded from discovery because its upstream is the same SearXNG the
  // `searxng` backend queries directly — but its hits can arrive WITH
  // browser-rendered markdown, and `fuse` prefers the copy that carries text.
  // So on a duplicate URL the page comes back already read by a real browser
  // instead of being re-fetched by the regex stripper. That is a quality gain,
  // not redundancy, and it is why `max` pays for it where `full` does not.
  const ceiling: BackendKind[] = profile === "max" ? [...DISCOVERY, "firecrawl"] : [];
  // The lane runs whenever the agent supplied hits, whatever the mode profile
  // listed. It searched already; its hits are never silently discarded.
  const lane: BackendKind[] = options.webResults?.length ? ["host"] : [];
  // `--harnesses`: naming the other agent CLIs IS asking them to search, under
  // every profile (issue #79).
  const harnessLane: BackendKind[] = options.harnessUse?.length ? ["harness"] : [];
  return [...new Set([...lane, ...harnessLane, ...discovery, ...ceiling])];
}

// The recall knobs `--search max` raises, for any the caller did not pin.
// `pages` and `webBreadth` are capped at 5 by the CLI, so those ARE the limits.
//
// `perSource` belongs here and was missing, which made `max` quietly under-
// deliver on its own promise: it kept the depth's per-backend cut (10 at deep)
// while claiming every recall knob was at its ceiling. Measured on a real
// `standard` pool, lifting the three discovery knobs together took 43 sources
// to 78. 50 is chosen to stop being the binding constraint at 5 pages of ~10
// results each — the pages fetched decide the yield, not an arbitrary trim.
export const MAX_PROFILE_KNOBS = { pages: 5, webBreadth: 5, rounds: 2, perSource: 50 } as const;

/** What `--search max` overrides, so the override is never silent. */
export function ignoredByMaxProfile(options: GatherOptions): string[] {
  if (resolveSearchProfile(options) !== "max") return [];
  const out: string[] = [];
  if (options.webEngine !== "auto") out.push("--web-engine");
  // A lower cap somebody typed is raised like the default is: say so.
  if (options.perSourceAsked !== undefined && options.perSourceAsked < MAX_PROFILE_KNOBS.perSource) out.push("--per-source");
  return out;
}

// Merge each backend's ranked list into one ranking: the engine's `fuse`
// (Reciprocal Rank Fusion, text-carrying copy preferred, meta merged,
// `meta.foundBy` recorded) over this skill's IDENTITY key — DOI / arXiv id,
// else canonical URL — so the same work surfaced by several backends collapses
// to one entry instead of eating several source slots.
export function fuseSources(lists: RawSource[][]): RawSource[] {
  return fuse(lists, identityKey);
}

// The query variants a run searches with: agent-supplied `--queries` take over
// (the agent knows the domain better than the regex planner), deduped and capped
// by depth so a long list can't explode fan-out on rate-limited backends; else
// fall back to the deterministic planner. Single-query backends always use the
// original question (see registry), so this only widens the multi-query fan-out.
export function resolveVariants(options: GatherOptions): string[] {
  if (options.queries?.length) {
    // Agent-supplied variants earn a HIGHER cap (2/4/6 by depth) than the
    // deterministic planner's (1/2/3, see planVariants in util.ts): the agent
    // knows the domain, so its phrasings are worth more fan-out budget. The
    // divergence is intentional — keep the two in sync only in spirit, and see
    // tests/gather.test.ts which pins both so a change here is a conscious one.
    const cap = options.depth === "summary" ? 2 : options.depth === "standard" ? 4 : 6;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const q of options.queries) {
      const t = q.trim();
      const key = t.toLowerCase();
      if (t && !seen.has(key)) {
        seen.add(key);
        out.push(t);
      }
    }
    if (out.length) return out.slice(0, cap);
  }
  return planVariants(options.question, options.depth);
}

/**
 * `--exclude-domains` / `--seed-domains` as the hosts sources are compared by:
 * lowercase, no "www.", and a pasted url reduced to its host. A value compared
 * as typed matched nothing (`www.Reddit.com` against "reddit.com").
 */
export function hostList(typed: string[]): string[] {
  const hosts = typed.map((d) => {
    const t = d.trim();
    return domainOf(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`) || t.toLowerCase();
  });
  return [...new Set(hosts.filter(Boolean))];
}

// Full `gather`: fan out backends, fuse + dedupe + filter + cap, fetch full
// text for any source that lacks it, then write the dossier. The model writes
// the tiered reports afterward.
export async function runGather(options: GatherOptions): Promise<GatherResult> {
  if (options.mode === "flights") options = { ...options, cache: false };
  const t0 = Date.now();
  // Before a single request: a gather into a directory that holds a report
  // would renumber the sources under it, and learning that after a 15-minute
  // deep run is learning it too late. A default directory is new by construction.
  const staleReports = options.out && !isNoWrite() ? reportsOverwritten(options.out, options.force, RENUMBERS("gather")) : [];
  const mode = getMode(options.mode);
  // `--harnesses`: resolved once, before the backends — the lane and the wall
  // rung read the same list. Never under --stdout: a harness call writes its
  // own session and temp files, and that mode promises nothing reaches disk.
  const harnessNotes: string[] = [];
  let currentHarness: string | undefined;
  if (options.harnesses && options.harnesses !== "none") {
    if (isNoWrite()) harnessNotes.push("--harnesses is off under --stdout: another harness's session writes to disk.");
    else {
      const resolved = await resolveHarnesses(options.harnesses);
      options.harnessUse = resolved.use;
      currentHarness = resolved.current;
      harnessNotes.push(...resolved.notes);
      if (!resolved.use.length) harnessNotes.push("--harnesses resolved to no other installed harness: the lane did not run.");
    }
  } else currentHarness = detectHarness();
  const harnessUse = (options.harnessUse ?? []) as HarnessName[];
  const backends = resolveBackends(options, mode);
  const profile = resolveSearchProfile(options);
  // `max` raises every recall knob the caller left alone. Done here, before the
  // knobs are read below, so the ceiling applies to the cascade, the pagination
  // and the gap round alike — and `??=` keeps an explicit value the caller pinned.
  if (profile === "max") {
    options.pages ??= MAX_PROFILE_KNOBS.pages;
    // perSource always has a value (the depth default), so `??=` cannot work:
    // raise it unless the caller asked for something bigger themselves.
    options.perSource = Math.max(options.perSource, MAX_PROFILE_KNOBS.perSource);
    options.webBreadth ??= MAX_PROFILE_KNOBS.webBreadth;
    options.rounds ??= MAX_PROFILE_KNOBS.rounds;
  }
  const variants = resolveVariants(options);
  // How many result pages each web engine fetches and how many engines the auto
  // cascade fuses — default by depth, overridable via --pages / --web-breadth.
  // Set options.pages so the backends (which read ctx.options.pages) see it.
  const effPages = Math.max(1, options.pages ?? PAGES_PER_DEPTH[options.depth] ?? 1);
  options.pages = effPages;
  const breadth = Math.max(1, options.webBreadth ?? WEB_BREADTH_PER_DEPTH[options.depth] ?? 1);
  const acceptLanguage = acceptLanguageHeader(options.lang, options.region);
  // The browser rung, decided once for the whole run and written back onto the
  // options so the backends that read pages themselves (generic) see the same.
  const browser = (options.browser ??= resolveBrowserRung().mode);
  const ctx: RunContext = { question: options.question, mode, options, variants };

  // Run the mode's non-web backends in parallel, and the general-web discovery
  // engines as a resilient fallback cascade. An explicit --backends override or
  // a profile with no web engine just runs everything as-is (the user asked for
  // exactly those backends).
  const explicit = !!options.backends?.length;
  const webBackends = backends.filter((b) => DISCOVERY.includes(b));
  let results: BackendResult[];
  if (explicit || webBackends.length === 0) {
    results = await runBackends(backends, ctx);
  } else {
    const rest = backends.filter((b) => !DISCOVERY.includes(b));
    // `auto` augments the cascade with the broader fallback engines; a pinned
    // engine cascades over just the discovery engine(s) the profile resolved to.
    const cascade = options.webEngine === "auto" ? [...DISCOVERY] : DISCOVERY.filter((d) => webBackends.includes(d));
    const [restResults, webResults] = await Promise.all([runBackends(rest, ctx), runWebCascade(cascade, ctx, breadth)]);
    results = [...restResults, ...webResults];
  }

  // --seed-domains: when the agent knows the authoritative hosts for a topic
  // (vendor eng blogs / official docs), run one extra targeted `site:<domain>`
  // web search per domain (cap 3) so the primary source is actually retrieved —
  // keyless discovery otherwise surfaced 0/5 must-hit vendor docs in the eval.
  // Deterministic: results still come from real searches, no synthetic URLs.
  //
  // Under the `light` profile `auto` picks whenever --web-results is passed,
  // there is no discovery engine left to run them on, and the flag used to be
  // a silent no-op on the very route the skill documents it for (issue #77).
  // Naming the hosts IS asking for those searches, so they run on the keyless
  // engines anyway. A `--search light` the caller typed is kept as typed.
  const seedDomains = hostList(options.seedDomains ?? []).slice(0, 3);
  const excludeDomains = hostList(options.excludeDomains);
  const autoLight = profile === "light" && (options.search ?? "auto") === "auto";
  const seedRan = seedDomains.length > 0 && !explicit && (webBackends.length > 0 || autoLight);
  if (seedRan) {
    const cascade = options.webEngine === "auto" || webBackends.length === 0 ? [...DISCOVERY] : DISCOVERY.filter((d) => webBackends.includes(d));
    const kw = rankedKeywords(options.question).slice(0, 4).join(" ");
    const seedResults = await Promise.all(
      seedDomains.map((d) => {
        const q = `site:${d} ${kw}`.trim();
        return runWebCascade(cascade, { ...ctx, question: q, variants: [q], options: { ...options, pages: 1 } }, 1);
      }),
    );
    results = [...results, ...seedResults.flat()];
  }

  const excluded = (it: RawSource): boolean => {
    const d = domainOf(it.url);
    return !excludeDomains.some((ex) => d === ex || d.endsWith("." + ex));
  };
  // Fetches are cached across rounds by canonical URL so the gap round never
  // re-fetches a page round 1 already hydrated. The cache holds the PROMISE, not
  // the result, so two hydration workers that reach for the same URL at the same
  // moment (one page, one other page's fallback) share a single fetch instead of
  // both missing a not-yet-filled cache — and the per-page bookkeeping (cache
  // hits, extractor tallies) lives inside that shared promise, so it fires
  // exactly once per key whichever worker created it.
  //
  // Rescues are folded back in (`waybackSnapshot` here, `firecrawl` further
  // down), so a second assemble pass reuses the RECOVERED page rather than
  // re-paying archive.org for the same dead link. A fold carries the snapshot id
  // so a later cache hit can re-apply the `meta` + note the rescue itself wrote.
  const hydrateCache = new Map<string, Promise<ExtractResult & { cached?: boolean; waybackSnapshot?: string; harnessVia?: SourceMeta }>>();
  // Pages served from the on-disk cache instead of the network, across every
  // round of this run. Recorded on the manifest so a dossier is self-describing
  // about how fresh its page bodies are.
  let cacheHits = 0;
  // Wayback dead-link rescues are capped per run so a page full of dead links
  // can't fan out into dozens of archive.org round-trips.
  let waybackUsed = 0;
  const WAYBACK_CAP = 5;
  // The browser rescue's budget (see the hydrate step): pages already tried this
  // run, and how many renders it has spent.
  const browserTried = new Set<string>();
  let browserRescues = 0;
  // The --harnesses wall rung's budget, kept the same way: each read is a
  // whole agent session, minutes and the user's quota.
  const harnessTried = new Set<string>();
  let harnessRescues = 0;
  // Pages whose text came from Firecrawl (the self-hosted stack reading first,
  // or Firecrawl Local rescuing) rather than the built-in reader. Reported as ONE note (like the cache-hit count) instead of one per
  // page, so a dossier says how it was extracted without drowning in notes.
  // Which extractor actually read each page, tallied so the run can REPORT what the
  // optional helpers did. Everything here is skipped in silence when absent, and
  // that silence is why a container can sit up for weeks without being noticed as
  // unused — see the `services` block on the manifest.
  const extractorUse = new Map<string, number>();
  const prehydratedTallied = new Set<string>();
  // Office documents are tallied apart from pages. `anydoc` reads both PDFs and
  // .docx/.pptx/…, so the rung name alone cannot say which ladder ran — the URL
  // can, and it is the only thing that can.
  const docExtractorUse = new Map<string, number>();
  const tallyExtractor = (res: { extractor?: string }, url?: string) => {
    const k = res.extractor ?? "native";
    extractorUse.set(k, (extractorUse.get(k) ?? 0) + 1);
    if (url && res.extractor && docFormatForUrl(url)) {
      docExtractorUse.set(k, (docExtractorUse.get(k) ?? 0) + 1);
    }
  };
  // A deals run reads the shop's own announcement bar too (src/banner.ts): the
  // main-content reader drops it as chrome, and it is where the shop prints the
  // code of the week. That needs the raw HTML, so a deals run keeps it.
  const dealsMerchant = options.mode === "deals" ? merchantOf(options.question) : undefined;
  const extractOpts = { acceptLanguage, firecrawl: options.firecrawl, browser, ...(dealsMerchant ? { keepHtml: true } : {}) };
  const isSeed = (url: string): boolean => {
    const d = domainOf(url);
    return seedDomains.some((s) => d === s || d.endsWith("." + s));
  };
  // Only on the merchant's OWN pages: an aggregator's bar advertises its app.
  const shopBanner = (url: string, html: string | undefined): string =>
    dealsMerchant && html && (namesMerchant(domainOf(url), dealsMerchant) || isSeed(url)) ? siteBannerText(html) : "";
  // Declared AFTER everything it closes over (`cacheHits`, `tallyExtractor`,
  // `extractOpts`): as a `const` arrow it would hit the temporal dead zone if it
  // were ever called from above this line.
  //
  // A REJECTED promise stays in the cache for the whole run, so round 2 replays
  // the rejection instead of retrying — acceptable because the only way to get
  // one is a cache-write I/O failure: `fetchAndExtract` reports a failed fetch as
  // `status: 0` and resolves, it does not reject.
  const hydrate = (url: string, key: string) => {
    let p = hydrateCache.get(key);
    if (!p) {
      p = readPastCachedWall(url, extractOpts, !!options.cache).then((res) => {
        if (res.cached) cacheHits++;
        tallyExtractor(res, url);
        return res;
      });
      hydrateCache.set(key, p);
    }
    return p;
  };

  // PubMed / PMC documents read through their endpoints (src/providers/ncbi.ts),
  // memoised per endpoint for the whole run like `hydrate` — the gap round and a
  // second item pointing at the same record share one read. `ncbiServed` names
  // the records whose text came that way, for the run's single note about it.
  const ncbiCache = new Map<string, Promise<NcbiRead>>();
  const ncbiServed = new Set<string>();
  const readNcbi = (doc: NcbiDocument): Promise<NcbiRead> => {
    let p = ncbiCache.get(doc.textUrl);
    if (!p) {
      p = readNcbiDocument(doc);
      ncbiCache.set(doc.textUrl, p);
    }
    return p;
  };

  // arXiv pages that reached the pool through a web search hit (or any route
  // that carries no record): their bibliographic record — the paper's own
  // title, authors, year, DOI — comes from arXiv's API, in ONE batched request
  // per assemble pass and memoised for the run. Without it such a paper is
  // missing from refs.bib, and keeps whatever title the search hit gave it.
  const arxivKnown = new Map<string, ArxivRecord | null>();
  const arxivRecordsFor = async (items: RawSource[]): Promise<string | undefined> => {
    const want = items
      .filter((it) => !it.meta?.arxivId)
      .map((it) => arxivIdFromUrl(it.url))
      .filter((id): id is string => !!id && !arxivKnown.has(id));
    if (!want.length) return undefined;
    const { records, note } = await readArxivRecords(want);
    // A failed lookup is not memoised: the gap round may try again.
    if (!note) for (const id of new Set(want)) arxivKnown.set(id, records.get(id) ?? null);
    return note;
  };
  // The record of an item, applied: the paper's own title wins over a search
  // hit's (a hit title is often a paraphrase), the bibliographic fields fill the
  // meta, and an /abs/ page — the abstract wrapped in arXiv's site chrome — is
  // read as the record itself. A PDF or /html/ page keeps its full-text read.
  const applyArxivRecord = (it: RawSource): void => {
    if (it.meta?.arxivId) return;
    const id = arxivIdFromUrl(it.url);
    const rec = id ? arxivKnown.get(id) : undefined;
    if (!rec) return;
    it.title = rec.title;
    it.meta = { ...arxivMeta(rec), ...it.meta };
    if (/\/abs\//.test(new URL(it.url).pathname) && !it.text?.trim()) {
      it.text = arxivText(rec);
      it.meta = { ...it.meta, textVia: `https://export.arxiv.org/api/query?id_list=${rec.arxivId}` };
    }
  };

  // Fuse → exclude → hydrate a slightly-oversized pool → content-aware re-rank
  // (BM25F field-weighted, proximity-aware, blended with fusion rank, trust and
  // pool-relative recency) → collapse near-duplicate CONTENT → cap. Shared by
  // the main pass and the gap round so both score identically.
  async function assemble(rawLists: RawSource[][]) {
    const hydrateNotes: string[] = [];
    let merged = fuseSources(rawLists.map((l) => l.map(atNcbiPage)));
    const droppedDup = rawLists.reduce((n, l) => n + l.length, 0) - merged.length;
    if (options.excludeDomains.length) merged = merged.filter(excluded);
    // A results page is not a document: a web search hit pointing at PubMed's
    // own search, say, would bank PubMed's interface as a source.
    const searchPages = merged.filter((it) => searchPageOf(it.url));
    if (searchPages.length) {
      merged = merged.filter((it) => !searchPageOf(it.url));
      hydrateNotes.push(`Dropped ${searchPages.length} search results page(s) — not documents: ${searchPages.map((it) => it.url).join(", ")}.`);
    }

    const overshoot = OVERSHOOT[options.depth] ?? 10;
    // No budget ⇒ fetch everything discovery found. `--max-sources` is opt-in:
    // inheriting a bound that silently drops discovered pages is exactly the
    // failure this pipeline spends its notes avoiding.
    const budget = options.maxSources === undefined ? merged.length : Math.min(merged.length, options.maxSources + overshoot);
    const pool = merged.slice(0, budget);
    // Candidates discovery found but this run will never FETCH. The last silent
    // loss in the pipeline: every other way a source leaves is reported, and a
    // reader who is told "74 sources" deserves to know whether that was all the
    // web offered or all the budget allowed.
    const notFetched = merged.length - pool.length;

    const arxivNote = await arxivRecordsFor(pool);
    if (arxivNote) hydrateNotes.push(arxivNote);
    for (const it of pool) applyArxivRecord(it);

    await mapLimit(pool, options.concurrency ?? HYDRATE_CONCURRENCY, async (it) => {
      // A scholarly backend hands over "title + abstract" — or, with no
      // abstract, "title + (no abstract provided by Crossref)": a hundred
      // characters that used to be filed as the source's full text. Text that
      // thin is not a document; the page is read instead, and the backend's own
      // text survives only as the fallback snippet.
      let thinBackend = "";
      if (it.text?.trim() && ABSTRACT_BACKENDS.has(it.backend) && usefulChars(it.text.replace(NO_ABSTRACT_RE, "")) < MIN_USEFUL_CHARS) {
        thinBackend = it.text.replace(NO_ABSTRACT_RE, "").trim();
        it.text = "";
      }
      if (it.text?.trim()) {
        it.fullText = true; // a content backend already carried the real text
        const key = canonicalizeUrl(it.url);
        if (it.meta?.extractor && !prehydratedTallied.has(key)) {
          tallyExtractor({ extractor: it.meta.extractor }, it.url);
          prehydratedTallied.add(key);
        }
        return;
      }
      const key = canonicalizeUrl(it.url);
      // PubMed and PMC pages are walls to this reader ("Cookies must be
      // enabled", an anti-bot interstitial); their endpoints are not. So the
      // endpoint is read FIRST — E-utilities for an abstract, Europe PMC's
      // full-text XML for a PMC article — and the page is only fetched when the
      // endpoint has nothing. `it.url` stays the page: that is what gets cited.
      const ncbi = ncbiDocument(it.url);
      if (ncbi) {
        const got = await readNcbi(ncbi);
        if (got.ok) {
          it.text = got.text;
          // A record without an abstract is real, and still not a text to cite.
          it.fullText = !got.thin;
          it.meta = { ...it.meta, textVia: got.via };
          if (!it.snippet) it.snippet = bestExcerpt(got.text, options.question);
          if ((!it.title || it.title === it.url) && got.title) it.title = got.title;
          ncbiServed.add(ncbi.id);
          return;
        }
      }
      const fromCache = hydrateCache.has(key); // asked BEFORE hydrate() fills it
      const res = await hydrate(it.url, key);
      // A deep link answered by the site's home page is a dead link that
      // returned 200: the home page is not the document, and is never cited.
      const home = redirectedHome(it.url, res.finalUrl) ? res.finalUrl : undefined;
      // A read the host parked on an anti-bot challenge (fda.gov's abuse-detection
      // apology, Apple's /verify-human/) never reached the page: the address is
      // the challenge's, and so is any text that came with it — whatever the
      // status, since Apple's is a 200. The engine has already asked again under
      // the other User-Agent; a read that still lands there is a wall.
      const challenge = res.finalUrl && res.finalUrl !== it.url && challengeUrl(res.finalUrl) ? res.finalUrl : undefined;
      if (home)
        hydrateNotes.push(
          `${it.url} redirected to the site's home page (${home}) — the document is gone; its search snippet stands in for it unless the archive has a copy.`,
        );
      // Follow redirects (provenance + exclude re-check) — but never onto a
      // challenge, nor onto a 404/410: that last hop is an error page, and the
      // archive is asked for the address the document had. A 401/403 is still
      // followed: a record behind a sign-in wall is still that record.
      else if (res.finalUrl && res.finalUrl !== it.url && !challenge && res.status !== 404 && res.status !== 410) it.url = res.finalUrl;
      if (res.note) hydrateNotes.push(res.note);
      else if (challenge) hydrateNotes.push(`Could not read ${it.url}: it was redirected to an anti-bot challenge (${challenge}).`);

      let text = res.text?.trim() && !home && !challenge ? res.text : "";
      let junk = text ? looksLikeWall(text) : challenge ? "anti-bot challenge page" : undefined;
      // A wall's <title> is boilerplate too ("Checking your browser - reCAPTCHA")
      // — drop it with the body so a rescued page isn't labelled by the wall.
      let title = junk ? undefined : res.title;

      // This page was rescued from the Wayback Machine earlier in the run (round
      // 1, or a worker that got here first). The text is already in hand — but
      // the `meta` and the note belong to the ITEM, and this item is a fresh copy
      // (`fuse` rebuilds every source per assemble pass), so re-apply them here.
      // Without this the gap round would silently drop the snapshot a re-rescue
      // used to record. Never on the first pass: the rescue block below writes
      // them there, and the guard keeps a re-hydrated item from saying it twice.
      if (fromCache && res.waybackSnapshot && it.meta?.waybackSnapshot !== res.waybackSnapshot) {
        it.meta = { ...it.meta, waybackSnapshot: res.waybackSnapshot };
        hydrateNotes.push(`Recovered ${it.url} from the Wayback Machine (snapshot ${res.waybackSnapshot}).`);
      }

      // The page gave us nothing usable (failed, empty, or a consent/anti-bot
      // wall). Try same-document alternates before giving up on full text: the
      // backend's own fallback URL — e.g. arXiv points `url` at /html/<id>,
      // which 404s for many papers, but carries meta.absUrl (the abstract page)
      // — then the provider's text endpoint (PubMed's HTML throttles to a
      // reCAPTCHA; E-utilities keeps serving the abstract). `it.url` never
      // changes: only where the TEXT came from does.
      if (!text || junk) {
        const absUrl = typeof it.meta?.absUrl === "string" ? it.meta.absUrl : undefined;
        const candidates = [absUrl, resolveProvider(it.url).textUrl, absUrl ? resolveProvider(absUrl).textUrl : undefined];
        for (const cand of [...new Set(candidates)]) {
          if (!cand || cand === it.url) continue;
          // A candidate that is itself a PubMed / PMC document is read through
          // its endpoint — a PMC page is an interstitial, its Europe PMC XML is
          // the article — before the generic read of the page.
          const doc = ncbiDocument(cand);
          const viaNcbi = doc ? await readNcbi(doc) : undefined;
          if (doc && viaNcbi?.ok) {
            text = viaNcbi.text;
            junk = undefined;
            title = title || viaNcbi.title;
            it.meta = { ...it.meta, textVia: viaNcbi.via };
            ncbiServed.add(doc.id);
            hydrateNotes.push(`Primary page for ${it.url} was unusable — hydrated the fallback ${cand} instead.`);
            break;
          }
          const alt = await hydrate(cand, canonicalizeUrl(cand));
          if (alt.text?.trim() && !looksLikeWall(alt.text)) {
            text = alt.text;
            junk = undefined;
            title = title || alt.title;
            it.meta = { ...it.meta, textVia: cand };
            hydrateNotes.push(`Primary page for ${it.url} was unusable — hydrated the fallback ${cand} instead.`);
            // The fallback canonicalised onto a key some OTHER item already
            // rescued from the archive this run, so the text we just took is an
            // archived copy. Same re-apply as the primary hydrate above: the
            // snapshot and the note belong to the item, and this item never ran
            // a rescue of its own. Pushed AFTER the fallback note so the pair
            // reads in the order it happened (fell back, and the fallback was
            // itself a recovery); the alt path fires in no other test, so the
            // existing dossier snapshots are untouched either way.
            if (alt.waybackSnapshot) {
              it.meta = { ...it.meta, waybackSnapshot: alt.waybackSnapshot };
              hydrateNotes.push(`Recovered ${it.url} from the Wayback Machine (snapshot ${alt.waybackSnapshot}).`);
            }
            break;
          }
        }
      }

      // Dead-link rescue: the origin is gone/blocked (404/410/451/403) and we
      // got nothing — try the Wayback Machine's closest snapshot before dropping
      // to the snippet. Capped per run; the ORIGINAL url stays the source url.
      if (!text && (DEAD_LINK_STATUS.has(res.status) || home || challenge) && waybackUsed < WAYBACK_CAP && !process.env.ULTRASEARCH_NO_WAYBACK) {
        waybackUsed++; // reserve the slot synchronously (before any await) so the cap holds under concurrency
        const wb = await rescueViaWayback(redactUrl(it.url), extractOpts);
        // An archived wall is still a wall: the archive keeps whatever the
        // crawler was served, challenge and apology pages included.
        if (wb && !looksLikeWall(wb.text)) {
          text = wb.text;
          junk = undefined;
          title = title || wb.title;
          it.meta = { ...it.meta, waybackSnapshot: wb.timestamp };
          hydrateNotes.push(`Recovered ${it.url} from the Wayback Machine (snapshot ${wb.timestamp}).`);
          // Fold the rescue into the hydrate cache (as the Firecrawl rescue below
          // does), so the gap round reuses the snapshot instead of spending a
          // second archive.org round-trip — and a second cap slot — on it. The
          // status stays as fetched: the origin is still dead, and the non-empty
          // `text` is what keeps a cache hit out of this block.
          //
          // The address is NOT kept as fetched when it was the home page or a
          // challenge: a cache hit re-reads `finalUrl`, would judge "redirected
          // home" again and throw this very text away. The rescued text belongs
          // to the address that was asked for.
          const rescuedAt = home || challenge ? { finalUrl: it.url } : {};
          hydrateCache.set(key, Promise.resolve({ ...res, ...rescuedAt, text, title, waybackSnapshot: wb.timestamp }));
        }
      }

      // Junk rescue via Firecrawl. A consent wall, an "enable JavaScript" shell
      // or an anti-bot interstitial extracts to boilerplate the regex reader
      // cannot see past, and those pages currently contribute NOTHING but a
      // snippet. A real browser can get past most of them, so re-extract through
      // Firecrawl before settling for the snippet. Skipped when this text ALREADY
      // came from Firecrawl (re-asking would return the same wall), and when the
      // read already offered the page to Firecrawl Local — its rescue rung inside
      // the engine's read, for a read that fell short (firecrawlLocalTried).
      if (text && junk && res.extractor !== "firecrawl" && !(await firecrawlLocalTried(res, options.firecrawl))) {
        const wall = junk;
        const fc = await scrapeViaFirecrawl(it.url, { firecrawl: options.firecrawl });
        // In the built-in reader's text shape, as the engine's own Firecrawl reads are.
        const fcText = fc.data?.markdown ? firecrawlText(fc.data.markdown, undefined) : "";
        if (fcText.trim() && !looksLikeWall(fcText)) {
          text = fcText;
          junk = undefined;
          title = title || fc.data?.title;
          tallyExtractor({ extractor: "firecrawl" });
          // Fold the rescue back into the in-process hydrate cache, so a second
          // assemble pass (the --rounds 2 gap round) reuses it rather than
          // re-scraping — and so the run counts this page exactly once.
          hydrateCache.set(key, Promise.resolve({ ...res, text: fcText, title, extractor: "firecrawl" }));
          hydrateNotes.push(`Extraction from ${it.url} looked like a ${wall} — re-extracted it with Firecrawl.`);
        }
      }

      // Empty-read rescue via the browser rung. Walls and JS shells are NOT
      // handled here: the engine's own fallback renders those during the read
      // above, and a page it could not get is not worth a second browser read.
      // What it skips is an EMPTY 402 — a paywall gate (Le Monde) that hands a
      // browser the article's opening — so that one read is rendered here. Once
      // per page per run (the gap round re-assembles the same pages) and capped
      // like Wayback: each render is a serialized browser read of up to 30 s.
      // The browser reads what the page shows; it never accepts a consent wall
      // for the user and never solves a challenge.
      if (!text && rescuesEmptyRead(res.status, browser) && !browserTried.has(key) && browserRescues < BROWSER_RESCUE_CAP) {
        browserTried.add(key); // reserved before the await, so the cap holds under concurrency
        browserRescues++;
        const rendered = await cachedFetchAndExtract(it.url, { ...extractOpts, browser: "always" }, !!options.cache);
        if (rendered.extractor === "browser" && rendered.text?.trim() && !looksLikeWall(rendered.text)) {
          text = rendered.text;
          junk = undefined;
          title = title || rendered.title;
          tallyExtractor({ extractor: "browser" });
          // Folded back like the Firecrawl rescue: the gap round reuses it, and
          // the run counts this page once.
          hydrateCache.set(key, Promise.resolve({ ...res, text: rendered.text, title, extractor: "browser" }));
          hydrateNotes.push(`Recovered ${it.url} in a real browser — the built-in read was an empty HTTP ${res.status} answer.`);
        } else if (rendered.note) {
          // The browser's own account (a challenge to hand to the human), without
          // the plain read's note it ends with — that one is already in the run.
          const own = res.note ? rendered.note.replace(res.note, "").trim() : rendered.note;
          if (own) hydrateNotes.push(own);
        }
      }

      // The other readers, once the built-in one, Firecrawl and the browser were
      // all refused (issue #79): first the text the agent's OWN reader supplied
      // with its hit, then each --harnesses CLI in turn. Both are marked — the
      // agent's text and a harness's retelling went through a model.
      let via = res.harnessVia;
      if (!text || junk) {
        const supplied = typeof it.meta?.agentText === "string" ? it.meta.agentText : "";
        const readAs = it.meta?.agentReadAs === "verbatim" ? "verbatim" : "digest";
        if (it.meta && "agentText" in it.meta) {
          // Read once, never persisted: sources.json is no place for a page copy.
          const { agentText: _page, agentReadAs: _as, ...rest } = it.meta;
          it.meta = rest;
        }
        if (supplied.trim() && usefulChars(supplied) >= MIN_USEFUL_CHARS && !looksLikeWall(supplied)) {
          text = supplied;
          junk = undefined;
          via = hostMeta(readAs);
          hydrateNotes.push(`Used the page text the agent's own reader supplied for ${it.url}: the built-in read was refused.`);
        } else if (harnessUse.length && worthAHarness(res.status, !!junk || !!challenge) && !harnessTried.has(key) && harnessRescues < harnessMaxReads()) {
          harnessTried.add(key); // reserved before the await, like the browser rung
          harnessRescues++;
          for (const h of harnessUse) {
            const got = await readVia(h, redactUrl(it.url));
            hydrateNotes.push(got.note);
            if (got.status !== "read" || !got.text || usefulChars(got.text) < MIN_USEFUL_CHARS || looksLikeWall(got.text)) continue;
            text = got.text;
            junk = undefined;
            title = title || got.title;
            via = { textVia: `harness:${h}`, ...(got.relayed ? { relayed: true } : {}) };
            tallyExtractor({ extractor: `harness:${h}` });
            hydrateCache.set(key, Promise.resolve({ ...res, text: got.text, title, harnessVia: via }));
            break;
          }
        }
      }

      if (text && !junk) {
        if (via) it.meta = { ...it.meta, ...via };
        const banner = shopBanner(it.url, res.html);
        it.text = banner && !text.includes(banner.split("\n")[0]!) ? `Site banner:\n${banner}\n\n${text}` : text;
        it.fullText = true;
        if (!it.snippet) it.snippet = bestExcerpt(text, options.question);
        if ((!it.title || it.title === it.url) && title) it.title = title;
      } else {
        // Page fetch failed, empty, or looked like a consent/anti-bot wall — fall
        // back to the search snippet so boilerplate can't masquerade as real
        // content. A snippet-only source has only a short body, so the BM25
        // content score already down-ranks it; the flag makes it visible.
        // Said as what happened to the TEXT: whether the item itself survives
        // the relevance floor and the near-duplicate pass is decided later.
        if (junk && text) hydrateNotes.push(`Extraction from ${it.url} looks like a ${junk} — its search snippet stands in for the page.`);
        it.text = thinBackend || it.snippet || "";
        it.fullText = false;
        // A wall by its WORDING is recorded as one, so `check` can refuse a claim
        // resting on it and `drop --where wall` can find it. A merely thin page
        // is only snippet-only: it may be a real (short) document. Nor is an
        // item whose backend already gave its abstract: the wall was the page,
        // and the snippet it falls back to is that abstract, not the wall.
        if ((text || challenge) && isWordedWall(junk) && !thinBackend) it.wall = true;
      }
    });

    let withContent = pool.filter((it) => it.text?.trim() || it.snippet.trim());
    // Re-apply --exclude-domains AFTER hydration: a followed redirect can land a
    // kept source on an excluded host the pre-fetch URL didn't reveal.
    if (options.excludeDomains.length) withContent = withContent.filter(excluded);
    // One paper, several addresses: its DOI, its PubMed page, the publisher's
    // page. Hydration has now read every one of them, so the identifiers each
    // carries (URL, the backend's DOI, the labelled ids of an E-utilities
    // record) say which are the same record — and the best-read copy stays.
    const sameRecord = mergeSameRecord(withContent);
    withContent = sameRecord.kept;
    if (sameRecord.merged)
      hydrateNotes.push(
        `Merged ${sameRecord.merged} source(s) that were the same paper under another address (same DOI, PMID, PMCID or arXiv id, same title, or the same page).`,
      );

    const docs: Bm25Doc[] = withContent.map((it) => ({
      id: it.url,
      title: it.title || "",
      headings: headingLines(it.text || ""),
      body: it.text || it.snippet || "",
    }));
    const bm25 = buildBm25Index(options.question, docs);
    const rawContent = docs.map((d) => bm25Score(bm25, d));
    const matchedByUrl = new Map(docs.map((d) => [d.id, bm25MatchedTerms(bm25, d)]));
    // The question's NAMED terms — "Carlevale", "IOL": a source that mentions
    // none of them is about the general topic at best. Seen on a thesis run: a
    // review of lens implantation in infants ranked with the Carlevale papers
    // because it shared "intraocular", "lens", "outcomes" and "complications".
    const named = namedTerms(options.question);
    // A deals run is about ONE shop, and the shop's name is spelt every way
    // there is: the question says "jwpei.fr", coupons.com says "jw-pei", the
    // pages say "JW PEI". No term of the question matches the last two, so a
    // JW PEI coupon page was flagged off-topic and cleared by `drop --where
    // offtopic` (issue #77). A page that names the merchant, spacing and case
    // aside, is on topic.
    const namesTheMerchant = new Set(
      dealsMerchant
        ? withContent.filter((it) => namesMerchant(`${it.title ?? ""} ${it.url} ${it.text || it.snippet || ""}`, dealsMerchant)).map((it) => it.url)
        : [],
    );
    const contentMax = Math.max(1e-9, ...rawContent);
    const rrfMax = Math.max(1e-9, ...withContent.map((it) => it.score));
    const years = withContent.map((it) => it.meta?.year).filter((y): y is number => typeof y === "number");
    const minYear = years.length ? Math.min(...years) : 0;
    const maxYear = years.length ? Math.max(...years) : 0;
    withContent.forEach((it, i) => {
      const content = rawContent[i]! / contentMax;
      const rrfN = it.score / rrfMax;
      // A seeded primary domain is ranked as primary (≥0.95) regardless of the
      // route it arrived by — the agent named that host explicitly, which is a
      // judgment from someone who can read, unlike anything the engine has.
      const trust = Math.max(trustScore(it.url, it.backend), isSeed(it.url) ? 0.95 : 0);
      const recency = recencyScore(it.meta, minYear, maxYear);
      const missesNamed = named.length > 0 && !namesTheMerchant.has(it.url) && !(matchedByUrl.get(it.url) ?? []).some((t) => named.includes(t));
      it.score = Number(((0.45 * rrfN + 0.35 * content + 0.15 * trust + 0.05 * recency) * (missesNamed ? NAMED_MISS_FACTOR : 1)).toFixed(6));
      // Keep the COMPONENTS, not just the blend. Without them a weighting can
      // only be evaluated by re-running, and two runs never return the same
      // pool — so "is 0.15 the right weight for trust?" was unanswerable. With
      // them, any blend replays exactly against a dossier already on disk.
      it.meta = {
        ...it.meta,
        rank: {
          rrf: round4(rrfN),
          content: round4(content),
          trust: round4(trust),
          recency: round4(recency),
          ...(missesNamed ? { namedMiss: NAMED_MISS_FACTOR } : {}),
        },
      };
    });
    withContent.sort((a, b) => b.score - a.score || a.url.localeCompare(b.url));

    // Relevance floor: drop off-topic noise before the near-dup pass and slice.
    // A candidate is off-topic when it has no query-term overlap (or matched only
    // on a numeric false-friend), or when its hydrated text is a Wikipedia-style
    // disambiguation stub ("… may refer to:"). Forced into the off-topic bucket
    // by returning no matched terms — the floor's safety valve keeps a thin pool
    // from emptying itself.
    const isDisambiguation = (it: RawSource): boolean => /^.{0,80}?\bmay (also )?refer to\b/i.test((it.text || "").trim());
    const floor = Math.min(RECALL_FLOORS[options.depth], options.maxSources ?? Number.POSITIVE_INFINITY);
    const matchedOf = (it: RawSource): string[] =>
      isDisambiguation(it) ? [] : namesTheMerchant.has(it.url) ? [dealsMerchant!, ...(matchedByUrl.get(it.url) ?? [])] : (matchedByUrl.get(it.url) ?? []);
    const { kept, dropped } = applyRelevanceFloor(withContent, matchedOf, bm25.queryTerms, floor);
    const floorDropped = dropped.length;
    // What survives the floor can still be off-topic: an item the floor's
    // safety valve put back, or one matching only a stray term of a longer
    // question (a clinical question pulling arXiv papers that share one word
    // with it). Those are FLAGGED, never dropped — the reader decides, and
    // `drop --where offtopic` acts on the decision in one call.
    const alphaTerms = bm25.queryTerms.filter((t) => /\p{L}/u.test(t));
    // The share is weighed over the terms SOME source in the pool contains. A
    // word of the question no source uses ("best", "nowadays") has the highest
    // IDF there is, and tells no two sources apart: counted, it outweighed the
    // topic's own words in every share, and a secret-detection dataset paper was
    // flagged off-topic for a question about secret detection.
    const pooled = new Set([...matchedByUrl.values()].flat());
    const shareTerms = alphaTerms.filter((t) => pooled.has(t));
    if (alphaTerms.length >= 2) {
      for (const it of kept) {
        const matched = (matchedByUrl.get(it.url) ?? []).filter((t) => /\p{L}/u.test(t));
        const content = it.meta?.rank?.content ?? 0;
        // A title that names the subject settles it: one term on a page the agent
        // chose itself after reading its search result, two on any other. A real
        // run on vitamin D flagged the NHS and NIH pages called "Vitamin D", and
        // `drop --where offtopic` offered to delete four sources the report cites.
        const titled = new Set(bm25Tokenize(it.title ?? ""));
        const inTitle = alphaTerms.filter((t) => titled.has(t)).length;
        const names = inTitle >= (it.backend === "host" ? 1 : 2);
        const off =
          !namesTheMerchant.has(it.url) &&
          (isDisambiguation(it) ||
            matched.length === 0 ||
            (!names && alphaTerms.length >= 3 && idfShare(matched, shareTerms, bm25.idf) < OFF_TOPIC_TERM_SHARE && content < OFF_TOPIC_CONTENT));
        if (off) it.offTopic = true;
        else delete it.offTopic;
      }
    }
    // The clinical indexes are asked with a loosened query (`relaxedQuery`), and
    // their tail is off the question: a run on vitamin D and colds kept trials on
    // hepatitis C and preeclampsia, and cited none of them. A page the agent
    // picked is never touched, and the recall floor holds.
    const barely = options.mode === "clinical" ? barelyMatching(kept, options.question, floor) : [];
    if (barely.length) kept.splice(0, kept.length, ...kept.filter((it) => !barely.includes(it)));
    const near = dedupeNearDuplicates(kept);
    // Break up topical monopolies before handing the list over. Measured on a
    // real `topic` pool: eight content-marketing pages rewriting each other held
    // ranks 6-20; this takes that to five and lifts a primary source into the
    // top 20. A `research` pool is left byte-identical — there was nothing
    // redundant to demote. Reorders only, never drops.
    const ordered = diversify(near.items, (it) => new Set(bm25Tokenize((it.text || it.snippet || "").slice(0, 20000))));
    // No final cut. Everything that was fetched, cleaned, found on-topic and
    // de-duplicated is KEPT. `--max-sources` bounds how many candidates get
    // HYDRATED (the network cost, applied at `pool` above) — it is a retrieval
    // budget, not a quota on the dossier. Throwing away a page already fetched
    // and judged relevant is pure waste, and it was silent: the run reported
    // duplicates, near-duplicates and off-topic drops but never the cap.
    //
    // This also retires the lane-retention rule that used to live here: when
    // nothing is displaced, nothing needs protecting from displacement.
    return {
      merged: ordered,
      withContent: kept,
      hydrateNotes,
      droppedDup,
      notFetched,
      nearDropped: near.dropped,
      floorDropped,
      barely,
      queryTerms: bm25.queryTerms,
    };
  }

  const homonymNote = dropHomonyms(results, options.question);
  const lists = results.map((r) => [...r.items].sort((a, b) => b.score - a.score));
  let r = await assemble(lists);

  // Optional gap round (--rounds ≥ 2, web discovery active): if some of the
  // question's terms are under-covered by the top sources, issue ONE focused web
  // cascade for them and re-assemble the union — recall insurance for the long
  // tail the first pass missed.
  let gapNote: string | undefined;
  if ((options.rounds ?? 1) >= 2 && webBackends.length > 0 && !explicit) {
    // Same computation the coverage map reports (same top-10 pool, same floor),
    // so the gap round and the reported worklist can never disagree.
    const gaps = underCovered(termCoverage(r.withContent, r.queryTerms));
    if (gaps.length) {
      const seenTerm = new Set<string>();
      const gapQuery = [...rankedKeywords(options.question).slice(0, 2), ...gaps]
        .filter((t) => {
          const k = t.toLowerCase();
          if (seenTerm.has(k)) return false;
          seenTerm.add(k);
          return true;
        })
        .join(" ");
      const cascade = options.webEngine === "auto" ? [...DISCOVERY] : DISCOVERY.filter((d) => webBackends.includes(d));
      // The gap round is cheap targeted recall insurance: a single page, first
      // engine that satisfies perSource (breadth 1).
      const gapCtx = { ...ctx, question: gapQuery, variants: [gapQuery], options: { ...options, pages: 1 } };
      const gapResults = await runWebCascade(cascade, gapCtx, 1);
      results = [...results, ...gapResults];
      const gapLists = gapResults.map((rr) => [...rr.items].sort((a, b) => b.score - a.score));
      r = await assemble([...lists, ...gapLists]);
      gapNote = `Gap round searched "${gapQuery}" for under-covered term(s): ${gaps.join(", ")}.`;
    }
  }

  const merged = r.merged;
  // `results` holds one entry per RUN of a backend: the seed-domain searches and
  // the gap round run the same engines again. Everything below is per backend,
  // so each is named once, its runs' times add up, and its hits are counted
  // across all of them.
  const backendsUsed = [...new Set(results.filter((res) => res.items.length > 0).map((res) => res.backend))];
  // Both lanes that find pages without being in the DISCOVERY cascade belong in
  // the "engines" line: the web-search lane, and Firecrawl's /search once
  // `--search max` puts it to work. Reporting 10 Firecrawl hits under a line
  // that names only marginalia is how a lane goes unnoticed.
  const silent = unanswered(results);
  const partial = partlyAnswered(results);
  const enginesFused = [...new Set(backendsUsed.filter((b) => DISCOVERY.includes(b) || b === "host" || b === "firecrawl"))];
  const timings: Record<string, number> = {};
  for (const res of results) if (res.ms !== undefined) timings[res.backend] = (timings[res.backend] ?? 0) + res.ms;
  timings.total = Date.now() - t0;

  // Thin-dossier signal: the recall floor is the depth's target, clamped to what
  // the run could keep (--max-sources). A run below it is flagged so the agent
  // enriches before writing rather than reasoning over too little evidence.
  const floor = Math.min(RECALL_FLOORS[options.depth], options.maxSources ?? Number.POSITIVE_INFINITY);
  const thin = merged.length < floor;

  // Which of the question's own terms the kept sources barely mention. Free (the
  // extracts are already in memory) and far more actionable than a bare count:
  // it tells the agent WHICH angle to enrich, not just that something is missing.
  const coverageTerms = termCoverage(r.withContent, r.queryTerms);
  const under = underCovered(coverageTerms);
  const ignoredFlags = ignoredByExplicitBackends(options);

  // What the harness web-search lane actually contributed. `supplied: 0` is the
  // interesting case: a run that had no lane at all, which is worth SAYING in a
  // tool whose best engine is the agent's own web search.
  const supplied = options.webResults?.length ?? 0;
  const laneKept = merged.filter((it) => it.backend === "host").length;
  const webSearch = { supplied, rejected: options.webResultsRejected ?? 0, kept: laneKept };

  // `ingest` needs a dossier on disk, so under --stdout the way back into the
  // evidence is the agent reading the pages itself.
  const bridge = options.stdout ? "and read those pages directly before answering" : "and fold the round in with `ingest --web-results` before writing";

  // What the optional helpers actually contributed this run — the answer to
  // "the container is up, is anything using it?".
  const searxngHits = results.filter((res) => res.backend === "searxng").reduce((n, res) => n + res.items.length, 0);
  // Firecrawl Local only rescues what the built-in reader could not read, so
  // its zero is not a self-hosted Firecrawl's zero: the notes tell them apart.
  const firecrawlLocal = await firecrawlLocalStandingBy({ firecrawl: options.firecrawl });
  const services: ManifestServices = {
    searxng: { requested: backends.includes("searxng"), sources: searxngHits },
    firecrawl: { pages: extractorUse.get("firecrawl") ?? 0, ...(firecrawlLocal ? { local: true as const } : {}) },
    // `anydoc` is counted under whichever ladder actually ran it: the PDF bucket
    // gets what it read as a PDF, the doc bucket what it read as an office file.
    pdf: Object.fromEntries(
      [...extractorUse]
        .filter(([k]) => k === "pdf-inspector" || k === "pdftotext" || k === "anydoc" || k === "ocr")
        .map(([k, n]) => [k, n - (docExtractorUse.get(k) ?? 0)] as const)
        .filter(([, n]) => n > 0),
    ),
    ...(docExtractorUse.size ? { doc: Object.fromEntries(docExtractorUse) } : {}),
    // Absent when the rung was off: nothing could have been rendered.
    ...(browser !== "off" || extractorUse.has("browser") ? { browser: { mode: browser, pages: extractorUse.get("browser") ?? 0 } } : {}),
  };
  const notes = [
    ...(staleReports.length ? [staleReportNote(staleReports)] : []),
    ...results.flatMap((res) => res.notes),
    // Deduped: every per-page hydrate note names its URL and so is unique, but
    // the instance-level ones (an explicitly-configured Firecrawl that is down)
    // would otherwise repeat once per page in the pool.
    ...new Set(r.hydrateNotes),
    ...(r.droppedDup > 0 ? [`Dropped ${r.droppedDup} duplicate result(s) across backends.`] : []),
    ...(r.nearDropped > 0 ? [`Collapsed ${r.nearDropped} near-duplicate (syndicated) page(s).`] : []),
    ...(homonymNote ? [homonymNote] : []),
    ...(r.floorDropped > 0 ? [`Relevance floor dropped ${r.floorDropped} off-topic result(s) with no meaningful query-term overlap.`] : []),
    ...(r.barely.length > 0
      ? [
          `Left out ${r.barely.length} record(s) from the medical indexes that barely match the question, such as ` +
            `${r.barely
              .slice(0, 4)
              .map((it) => `"${it.title.slice(0, 60)}"`)
              .join(", ")}.`,
        ]
      : []),
    ...(r.notFetched > 0
      ? [
          `Discovery found ${r.notFetched} more candidate(s) than this run fetched — \`--max-sources ${options.maxSources}\` is the FETCH budget ` +
            `(+${OVERSHOOT[options.depth] ?? 10} overshoot). They were never retrieved, so they are not in this dossier: raise --max-sources or --depth to reach them.`,
        ]
      : []),
    ...harnessNotes,
    ...(harnessUse.length
      ? [
          `--harnesses: searched and read walled pages with ${harnessUse.join(", ")}` +
            (currentHarness && !harnessUse.includes(currentHarness as HarnessName)
              ? ` (the current harness, ${currentHarness}, searched through --web-results)`
              : "") +
            `. A page one of them read is marked \`textVia: harness:<name>\`; when the text came through its model it is \`relayed\` — confirm what you cite.`,
        ]
      : []),
    ...(seedRan
      ? [
          `Ran a targeted site: search for seed domain(s): ${seedDomains.join(", ")}` +
            (webBackends.length === 0 ? ` — on the keyless engines, which --search light otherwise leaves off: --seed-domains asked for it.` : "."),
        ]
      : []),
    ...(gapNote ? [gapNote] : []),
    ...(explicit
      ? [
          `--backends pinned retrieval to ${backends.join(", ")}: the resilient web cascade is OFF` +
            (ignoredFlags.length ? `, and ${ignoredFlags.join(" / ")} ${ignoredFlags.length > 1 ? "were" : "was"} ignored` : "") +
            `. Drop --backends to get the auto cascade, seed-domain and gap rounds back.`,
        ]
      : []),
    // The web-search lane, said out loud in every direction. Silence here is
    // exactly the failure this whole layer exists to fix: the best engine
    // available to the caller going unused, and nothing recording the fact.
    ...(webSearch.rejected > 0
      ? [`--web-results: ignored ${webSearch.rejected} entr${webSearch.rejected === 1 ? "y" : "ies"} with no usable http(s) URL.`]
      : []),
    ...(supplied > 0
      ? [`Web-search lane: ${supplied} agent-supplied hit(s), ${laneKept} kept after fusion, hydration and the relevance floor.`]
      : explicit
        ? []
        : [
            `No web-search lane this run: discovery fell back to the keyless engines, which are best-effort. ` +
              `If you have a web search tool, run it and pass the hits with --web-results <file.json> — it is the strongest engine available here.`,
          ]),
    // `max` is a promise of the ceiling, and the ceiling includes ~3 GB of
    // containers the engine cannot start for you. A run that asked for max and
    // silently got full-minus-the-stack is the worst outcome here: it LOOKS
    // exhaustive. So say exactly which part was missing.
    ...(profile === "max"
      ? [
          `--search max: every lane at its ceiling (pages ${options.pages}, breadth ${options.webBreadth}, ${options.rounds} round(s), ${options.perSource} per backend, Firecrawl /search in discovery).`,
          ...(ignoredByMaxProfile(options).length
            ? [`--search max supersedes ${ignoredByMaxProfile(options).join(" / ")}: max means every engine and every recall knob at its ceiling.`]
            : []),
          // Do NOT guess why. A running SearXNG whose upstreams are throttling
          // (brave 429, duckduckgo CAPTCHA) contributes nothing and reports
          // exactly that in its own note — telling the reader "the container is
          // down" would contradict a more accurate note in the same dossier and
          // send them to restart something that is already healthy.
          ...(services.searxng.sources === 0
            ? [
                `⚠ max asked for SearXNG and it contributed nothing. Its own note above says why (a stopped container, or its upstream engines throttling). \`ultrasearch doctor\` tells the two apart.`,
              ]
            : []),
          // Firecrawl Local standing by is not a stack that is down: it reads only
          // the pages the built-in reader could not, and has no /search of its own.
          ...(services.firecrawl.local
            ? [
                `--search max with Firecrawl Local: it rescues only the pages the built-in reader could not read (${services.firecrawl.pages} this run) and has no /search, ` +
                  `so discovery ran without Firecrawl's. The Docker stack (\`ULTRASEARCH_FIRECRAWL_ENGINE=docker ultrasearch firecrawl up\`) is what reads every page and searches.`,
              ]
            : services.firecrawl.pages === 0
              ? [
                  `⚠ max asked for Firecrawl and no page came back through it — the stack is down. The user can start it: \`ultrasearch firecrawl up\`. ` +
                    `Without it you lose Firecrawl's extraction and its consent-wall rescue, so this run is max-minus-the-stack. ` +
                    (browser !== "off"
                      ? `The browser rung (${browser}) was on, so walled and JS-rendered pages still went through a real browser — the keyless alternative to the stack.`
                      : `The keyless alternative is the browser rung: \`--browser fallback\` renders walled and JS-rendered pages in a real Chrome or Brave, no container needed.`),
                ]
              : []),
        ]
      : []),
    ...(profile === "light" && !explicit
      ? [
          `--search light: the keyless scraped cascade and SearXNG are OFF (the web-search lane is the discovery). ` +
            `Firecrawl, when one answers, still reads pages. Use --search full to fuse the keyless engines in as well.`,
          ...(seedDomains.length && !seedRan
            ? [
                `--seed-domains was NOT searched: --search light (as typed) runs no discovery engine for its site: queries. Use --search full, or pass those pages in --web-results.`,
              ]
            : []),
          ...((options.rounds ?? 1) >= 2 ? [`--rounds 2 needs a discovery engine for its gap search; --search light has none. Use --search full.`] : []),
        ]
      : []),
    ...(ncbiServed.size
      ? [
          `Read ${ncbiServed.size} PubMed/PMC record(s) through their endpoints (E-utilities abstracts, Europe PMC full text) — ` +
            `their pages are cookie/anti-bot walls to this reader; each still cites its PubMed or PMC page.`,
        ]
      : []),
    ...(cacheHits > 0 ? [`Fetch cache served ${cacheHits} page(s) from disk (up to 24h old). Use --no-cache for an all-live run.`] : []),
    ...(services.firecrawl.pages > 0
      ? [
          services.firecrawl.local
            ? `Firecrawl Local rescued ${services.firecrawl.pages} page(s) the built-in reader could not read (refused, walled or a JavaScript shell).`
            : `Firecrawl cleaned ${services.firecrawl.pages} page(s) (self-hosted, browser-rendered main-content markdown instead of the built-in HTML stripper).`,
        ]
      : []),
    ...(services.browser?.pages
      ? [
          `Rendered ${services.browser.pages} page(s) in a real browser (the keyless browser rung, --browser ${browser}): JS shells and walls the built-in reader could not see past.`,
        ]
      : []),
    // The optional helpers are silent by design when absent, so ONE line per run
    // says what they actually did. Without it a container can be up for weeks,
    // never be queried, and leave no trace of the fact anywhere.
    `Helpers: ${describeServices(services)}`,
    ...(thin
      ? [`Thin dossier: only ${merged.length} on-topic source(s) (recall floor ${floor}). Enrich the thin areas with your own web search ${bridge}.`]
      : []),
    ...(under.length
      ? [
          `Under-covered term(s): ${under.join(", ")} — fewer than ${UNDER_COVERED_MIN} of the top sources mention them. ` +
            `Search these yourself ${bridge}, or say so under "Open questions".`,
        ]
      : []),
    options.stdout ? ENRICH_NUDGE_NO_WRITE : ENRICH_NUDGE,
  ];

  const manifest: Manifest = {
    version: VERSION,
    question: options.question,
    mode: options.mode,
    ...(options.template && options.template !== options.mode ? { template: options.template } : {}),
    depth: options.depth,
    lang: options.lang,
    ...(options.region ? { region: options.region } : {}),
    pages: effPages,
    backends,
    backendsUsed,
    ...(silent.length ? { unanswered: silent } : {}),
    ...(partial.length ? { partial } : {}),
    ...(enginesFused.length ? { enginesFused } : {}),
    webSearch,
    searchProfile: profile,
    sourceCount: merged.length,
    maxSources: options.maxSources,
    builtAt: new Date().toISOString(),
    slug: `${options.mode}-${slugify(options.question, RUN_SLUG)}`,
    tiers: ["SUMMARY.md", "REPORT.md"],
    extras: mode.extras,
    notes,
    timings,
    ...(thin ? { recallFloor: { count: merged.length, floor } } : {}),
    ...(coverageTerms.length ? { coverage: { terms: coverageTerms, under } } : {}),
    cache: { enabled: !!options.cache, hits: cacheHits },
    services,
  };

  const dir = options.out ?? newRunDir(options.mode, options.question);
  const { sources, kept } = writeDossier(dir, merged, manifest, templateFor(manifest));
  return { dir, sources, manifest: redactDeep({ ...manifest, sourceCount: sources.length }), ...(kept ? { kept } : {}) };
}
