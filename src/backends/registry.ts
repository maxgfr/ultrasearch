import type { Backend, BackendKind, BackendResult, RawSource, RunContext, Unanswered } from "../types.js";
import { rrf, canonicalizeUrl } from "../util.js";
import { sleep, politeDelayMs } from "./fetch.js";
import { searxngBackend } from "./searxng.js";
import { firecrawlBackend } from "./firecrawl.js";
import { duckduckgoBackend } from "./duckduckgo.js";
import { ddgliteBackend } from "./ddglite.js";
import { mojeekBackend } from "./mojeek.js";
import { marginaliaBackend } from "./marginalia.js";
import { wikipediaBackend } from "./wikipedia.js";
import { genericBackend } from "./generic.js";
import { fixtureBackend } from "./fixture.js";
import { stackexchangeBackend } from "./stackexchange.js";
import { hackernewsBackend } from "./hackernews.js";
import { githubBackend } from "./github.js";
import { arxivBackend } from "./arxiv.js";
import { crossrefBackend } from "./crossref.js";
import { openalexBackend } from "./openalex.js";
import { semanticscholarBackend } from "./semanticscholar.js";
import { europepmcBackend } from "./europepmc.js";
import { pubmedBackend } from "./pubmed.js";
import { clinicaltrialsBackend } from "./clinicaltrials.js";
import { dblpBackend } from "./dblp.js";
import { zenodoBackend } from "./zenodo.js";
import { standardsBackend } from "./standards.js";
import { websearchBackend } from "./websearch.js";
import { redditBackend } from "./reddit.js";
import { pepperBackend } from "./pepper.js";
import { harnessBackend } from "./harness.js";

// Registry of retrieval backends. Each is independent, returns candidate
// sources + honest notes, and never throws (the runner wraps failures into
// notes). "host" is the harness web-search lane: it does not search — it reads
// the hits the agent supplies via --web-results — and it doubles as the
// provenance label for a source ingested through `fetch` / `ingest`.
const HANDLERS: Partial<Record<BackendKind, Backend>> = {
  host: websearchBackend,
  harness: harnessBackend,
  searxng: searxngBackend,
  firecrawl: firecrawlBackend,
  duckduckgo: duckduckgoBackend,
  ddglite: ddgliteBackend,
  mojeek: mojeekBackend,
  marginalia: marginaliaBackend,
  wikipedia: wikipediaBackend,
  generic: genericBackend,
  fixture: fixtureBackend,
  stackexchange: stackexchangeBackend,
  hackernews: hackernewsBackend,
  github: githubBackend,
  arxiv: arxivBackend,
  crossref: crossrefBackend,
  openalex: openalexBackend,
  semanticscholar: semanticscholarBackend,
  europepmc: europepmcBackend,
  pubmed: pubmedBackend,
  clinicaltrials: clinicaltrialsBackend,
  dblp: dblpBackend,
  zenodo: zenodoBackend,
  standards: standardsBackend,
  reddit: redditBackend,
  pepper: pepperBackend,
};

// Backends that should be queried only ONCE per run regardless of how many
// query variants are planned: rate-limited APIs (one shot to respect anon
// quotas) and query-independent backends (fixture/generic). The rest fan out
// across the variants and have their per-variant lists fused. pepper searches
// by merchant, which every variant shares; reddit only has a note to give.
const SINGLE_QUERY = new Set<BackendKind>([
  "github",
  "stackexchange",
  "semanticscholar",
  "pubmed",
  "standards",
  "fixture",
  "generic",
  "host",
  // One call per harness carries every variant: a harness is a whole agent
  // session, never one per query.
  "harness",
  "reddit",
  "pepper",
]);

// Backends that DO fan out across query variants but whose polite public APIs
// dislike a burst of concurrent requests (Crossref/OpenAlex/arXiv/Europe PMC
// throttle by IP; so does ClinicalTrials.gov, and Zenodo allows an anonymous
// client 30 requests a minute). For these, run the per-variant
// calls SEQUENTIALLY with a small gap instead of Promise.all-ing them, so we never open N connections to
// the same rate-limited host at once. They still run concurrently with OTHER
// backends — only the intra-backend variant fan-out serializes.
const POLITE_SEQUENTIAL = new Set<BackendKind>(["arxiv", "crossref", "openalex", "europepmc", "clinicaltrials", "dblp", "zenodo"]);

// Fan a backend across query variants, either concurrently (default) or
// sequentially with a polite delay (rate-limited scholarly APIs). Returns the
// per-variant result list; the caller fuses them via mergeVariants.
async function fanOutVariants(handler: Backend, ctx: RunContext, variants: string[], polite: boolean): Promise<BackendResult[]> {
  if (!polite) return Promise.all(variants.map((q) => handler({ ...ctx, question: q })));
  const out: BackendResult[] = [];
  for (let i = 0; i < variants.length; i++) {
    if (i > 0 && politeDelayMs()) await sleep(politeDelayMs());
    out.push(await handler({ ...ctx, question: variants[i]! }));
  }
  return out;
}

// Merge one backend's per-variant result lists into a single ranked list via
// RRF over canonical URL, preferring the copy that carries text.
function mergeVariants(backend: BackendKind, lists: RawSource[][], notes: string[]): BackendResult {
  const ranked = lists.map((l) => [...l].sort((a, b) => b.score - a.score));
  const fused = rrf(ranked, (it) => canonicalizeUrl(it.url));
  const best = new Map<string, RawSource>();
  for (const list of ranked) {
    for (const it of list) {
      const key = canonicalizeUrl(it.url);
      const prev = best.get(key);
      if (!prev) best.set(key, { ...it });
      else if (!prev.text && it.text) best.set(key, { ...it, meta: { ...prev.meta, ...it.meta } });
      else if (it.meta) prev.meta = { ...it.meta, ...prev.meta };
    }
  }
  const items = [...best.values()];
  for (const it of items) it.score = fused.get(canonicalizeUrl(it.url)) ?? 0;
  items.sort((a, b) => b.score - a.score || a.url.localeCompare(b.url));
  return { backend, items, notes: [...new Set(notes)] };
}

// Run the given backends concurrently. Multi-query backends fan out across
// ctx.variants and fuse; single-query backends run once. A backend that throws
// or is unknown becomes an empty result + a note — a single failing source
// never sinks the run.
export async function runBackends(kinds: BackendKind[], ctx: RunContext): Promise<BackendResult[]> {
  const variants = ctx.variants.length ? ctx.variants : [ctx.question];
  const tasks = kinds.map(async (kind): Promise<BackendResult> => {
    const handler = HANDLERS[kind];
    if (!handler) {
      return { backend: kind, items: [], notes: [`No handler for backend "${kind}".`], ms: 0 };
    }
    const t0 = Date.now();
    try {
      if (SINGLE_QUERY.has(kind) || variants.length <= 1) {
        const res = await handler(ctx);
        return { ...res, ms: Date.now() - t0 };
      }
      const perVariant = await fanOutVariants(handler, ctx, variants, POLITE_SEQUENTIAL.has(kind));
      const merged = mergeVariants(
        kind,
        perVariant.map((r) => r.items),
        perVariant.flatMap((r) => r.notes),
      );
      return { ...merged, ms: Date.now() - t0 };
    } catch (e) {
      return { backend: kind, items: [], notes: [`${kind} backend failed: ${(e as Error).message}`], ms: Date.now() - t0 };
    }
  });
  return Promise.all(tasks);
}

// The ways this repo's own backends word a request that got no answer. Kept
// next to the handlers, and pinned by tests/unanswered.test.ts.
const NO_ANSWER =
  /rate-limited|unreachable|not reachable|\bfailed\b|blocked this client|refusing automated|throttling this instance|not return JSON|not its JSON|not a feed|challenge page|markup changed|\bwall\b/i;
// An optional helper that is off or not installed was not asked anything.
const NOT_ASKED = /not running at|disabled \(/i;

const refusal = (r: BackendResult): string | undefined =>
  r.notes.find((note) => {
    // A note may quote the query, whose words ("failed", "blocked") are not a verdict.
    const said = note.replace(/"[^"]*"|`[^`]*`/g, "");
    return NO_ANSWER.test(said) && !NOT_ASKED.test(said);
  });

/**
 * The backends of a run that did not answer. An engine that blocked the request
 * says nothing about the question, so a run must not present its silence as an
 * absence of results.
 */
export function unanswered(results: BackendResult[]): Unanswered[] {
  const answered = new Set(results.filter((r) => r.items.length).map((r) => r.backend));
  const out = new Map<BackendKind, string>();
  for (const r of results) {
    if (answered.has(r.backend) || out.has(r.backend)) continue;
    const why = refusal(r);
    if (why) out.set(r.backend, why);
  }
  return [...out].map(([backend, why]) => ({ backend, why }));
}

/**
 * The backends that gave results AND were refused some of them: page 2 blocked,
 * one wording of the question throttled, one of several sites down. What they
 * returned is good; that it is all they hold is not.
 */
export function partlyAnswered(results: BackendResult[]): Unanswered[] {
  const silent = new Set(unanswered(results).map((u) => u.backend));
  const out = new Map<BackendKind, string>();
  for (const r of results) {
    const why = silent.has(r.backend) || out.has(r.backend) ? undefined : refusal(r);
    if (why) out.set(r.backend, why);
  }
  return [...out].map(([backend, why]) => ({ backend, why }));
}
