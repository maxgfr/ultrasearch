import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isPartialExtract } from "./passages.js";
import type { BackendKind, BrowserMode, Manifest, RawSource, ReadAs, Source, SourceMeta, WebSearchHit } from "./types.js";
import { heldText, readDossier, readSourceText, buildSource, extendSourceExtract, writeSourceExtract, writeDossierIndex, maxSourceId } from "./dossier.js";
import { templateFor } from "./templates.js";
import { annotateExtras } from "./extras.js";
import { bestExcerpt, rescueViaWayback, looksLikePdfUrl, extractMainHtml, htmlToText, DEAD_LINK_STATUS } from "./backends/fetch.js";
import { extractPdf } from "./backends/pdf.js";
import { extractDocument, docFormatForUrl, DOC_EXTENSIONS } from "./backends/doc.js";
import { scrapeViaFirecrawl } from "./backends/firecrawl.js";
import { cachedFetchAndExtract } from "./cache.js";
import { redactRaw, redactUrl } from "./redact.js";
import { BROWSER_RESCUE_CAP, rescuesEmptyRead, resolveBrowserRung } from "./browser.js";
import { resolveProvider } from "./providers.js";
import { addressedIdCount, deriveCitableUrl, isCitableUrl } from "./citable.js";
import { arxivIdFromUrl, titleFromText, urlIdentity } from "./util.js";
import { arxivMeta, readArxivRecords, type ArxivRecord } from "./backends/arxiv.js";
import { firecrawlLocalTried, looksLikeWall, MIN_USEFUL_CHARS, readPastCachedWall, usefulChars, wallPattern } from "./walls.js";
import { type HarnessName, harnessMaxReads, readVia, worthAHarness } from "./harness.js";
import { ncbiDocument, readNcbiDocument } from "./providers/ncbi.js";
import { redirectedHome, searchPageOf } from "./listing.js";
import { identityKeys, readFromEutils, sameTitledPaper } from "./identity.js";
import { hostMeta, humanCheckIn, notedCheck, unusableHostText } from "./human-check.js";
import { type BrowserHumanHandoff, type BrowserHumanOutcome, firecrawlText } from "./engine.js";

export interface EnrichResult {
  id: string;
  added: boolean;
  /** An existing wall or snippet-only source got its text, under its own id. */
  repaired?: true;
  /** The source was held in part: how many passages on the new question its extract gained. */
  extended?: number;
  note?: string;
  /** Only on a read that handed its page to a human (`human`): how that went, when it did not end in a text. */
  handoff?: BrowserHumanOutcome;
}

export interface IngestOutcome extends EnrichResult {
  url: string;
}

export interface IngestResult {
  results: IngestOutcome[];
  added: number;
  skipped: number;
  /** Sources repaired in place (present only when some were). */
  repaired?: number;
}

// The dossier an ingest is appending to, held in memory for the whole batch.
//
// It exists because the index is O(sources) to write and the batch used to
// rewrite it once per URL: forty URLs meant forty reads of sources.json, forty
// re-renders of DOSSIER.md and forty writes of all three index files, for one
// dossier that only ever needed the last of them. `byCanon` is the same dedupe
// the two `sources.find` scans did, at O(1); `maxId` is the same [S#] the
// serial `nextSourceId` handed out, kept as a counter instead of re-derived.
interface IngestState {
  /** The dossier directory, for the extracts a repair has to read. */
  dir: string;
  sources: Source[];
  manifest: Manifest;
  byCanon: Map<string, Source>;
  /** The same dedupe by identifier: `doi:…`, `pmid:…`, `pmcid:…` (src/identity.ts). */
  byIdentity: Map<string, Source>;
  maxId: number;
  // Resolved with the dossier, not at flush time: an unknown `manifest.mode`
  // throws while the batch has written nothing, instead of after every extract
  // is already on disk with no index to name it.
  template: string;
}

// One prepared source: everything settled EXCEPT the id, which only exists once
// the source is committed. Refusals never reach commit, so they never burn one.
interface Prepared {
  ok: true;
  raw: RawSource;
  backend: BackendKind;
  text: string;
  question: string;
  /** Said on success too: how the text was had, when that is worth knowing (a browser rescue). */
  note?: string;
  /** The weak source (a wall, a snippet) this read repairs, in place, under its own id. */
  replaces?: Source;
  /** The partly held source this read adds passages to (`fetch --q` on another aspect). */
  extends?: Source;
}
type PrepareResult = Prepared | { ok: false; result: EnrichResult };

function loadState(dir: string): IngestState {
  const { sources, manifest } = readDossier(dir);
  const byCanon = new Map<string, Source>();
  // FIRST match wins, because `sources.find` returned the first match: a
  // dossier that somehow holds two sources on one canonical url has to keep
  // reporting the earlier [S#], or a re-ingest silently re-points at the other.
  // Under the stored canonical url AND the url's identity (urlIdentity): a
  // dossier written before the identity existed stored the engine's form, which
  // keeps a percent-encoded path as it was written.
  for (const s of sources) for (const k of urlKeys(s)) if (!byCanon.has(k)) byCanon.set(k, s);
  const byIdentity = new Map<string, Source>();
  for (const s of sources) for (const k of sourceKeys(dir, s)) if (!byIdentity.has(k)) byIdentity.set(k, s);
  return { dir, sources, manifest, byCanon, byIdentity, maxId: maxSourceId(sources, manifest.droppedIds), template: templateFor(manifest) };
}

/** The addresses a banked source is found under in `byCanon`. */
function urlKeys(s: Source): string[] {
  return [...new Set([s.canonicalUrl, urlIdentity(s.url)])];
}

// A banked source's identifier keys. Its extract is only read when its text
// came from E-utilities — the one text whose labelled ids can be trusted.
function sourceKeys(dir: string, s: Source): string[] {
  let text: string | undefined;
  if (readFromEutils(s.meta?.textVia)) {
    try {
      text = readSourceText(dir, s);
    } catch {
      text = undefined;
    }
  }
  return identityKeys(s.url, s.meta, text);
}

function remember(state: IngestState, s: Source, text: string): void {
  for (const k of identityKeys(s.url, s.meta, readFromEutils(s.meta?.textVia) ? text : undefined)) if (!state.byIdentity.has(k)) state.byIdentity.set(k, s);
}

// Bank a prepared source into the in-memory dossier. Synchronous and total: it
// allocates the id, writes the source's own extract, and folds the source into
// `sources`/`byCanon`/`manifest` exactly as the per-URL path did.
//
// The extract stays a PER-SOURCE write on purpose — it is what makes a crashed
// batch recoverable, and it is not the cost the batching removed.
function commit(dir: string, state: IngestState, prepared: Prepared): EnrichResult {
  const raw = redactRaw({ ...prepared.raw, text: prepared.text });
  const p: Prepared = { ...prepared, raw, text: raw.text ?? "" };
  if (p.replaces) return repair(dir, state, p, p.replaces);
  if (p.extends) return extend(dir, state, p, p.extends);
  const id = `S${++state.maxId}`; // shares the S<n> scheme the grounding contract depends on
  // Annotated now, while the full page text is in hand: the extract on disk is
  // capped, and the extras (src/extras.ts) re-aggregate from meta at flush.
  const s = annotateExtras(p.text, buildSource(p.raw, id, new Date().toISOString(), p.question), state.manifest);
  writeSourceExtract(dir, s, p.text, state.manifest.depth, p.question);
  state.sources.push(s);
  for (const k of urlKeys(s)) state.byCanon.set(k, s);
  remember(state, s, p.text);
  state.manifest = { ...state.manifest, sourceCount: state.sources.length, backendsUsed: [...new Set([...state.manifest.backendsUsed, p.backend])] };
  return { id, added: true, ...(p.note ? { note: p.note } : {}) };
}

// What a source's meta says about HOW its extract was read, not about the
// document: the endpoint the text came from, the extractor that rendered it, the
// Wayback snapshot it was recovered from. A repair writes a new extract, so the
// new read alone decides these — the old source's (if any) described a text that
// is gone.
const READ_META = ["textVia", "extractor", "waybackSnapshot", "relayed", "readAs"] as const;

/** A meta value that says nothing: absent, an empty string, an empty list. */
function blankMeta(v: unknown): boolean {
  return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
}

// The meta of a repaired source: the two records MERGED, never the new read's
// alone. Per field:
//   - identity and bibliography (doi, pmid, pmcid, arxivId, authors, year,
//     venue, alsoAt, foundBy, rank, codes, …): the OLD source wins. The repair
//     keeps its url, and these fields describe that cited document — often from
//     a bibliographic backend (Crossref, PubMed) that knows it better than a
//     page read of some other copy does. The new read only fills what the old
//     one lacked (an E-utilities record's PMID, an arXiv record's DOI).
//   - how the text was read (READ_META): the NEW read wins, and an old value it
//     does not repeat is dropped.
// Losing the old fields is what this prevents: a Crossref source repaired from
// an arXiv copy kept only `textVia`, dropped out of refs.bib, and was no longer
// found by its DOI.
export function mergeRepairMeta(old: SourceMeta | undefined, read: SourceMeta | undefined): SourceMeta | undefined {
  const merged: SourceMeta = {};
  for (const [k, v] of Object.entries(read ?? {})) if (!blankMeta(v)) merged[k] = v;
  for (const [k, v] of Object.entries(old ?? {})) {
    if ((READ_META as readonly string[]).includes(k) || blankMeta(v)) continue;
    merged[k] = v;
  }
  return Object.keys(merged).length ? merged : undefined;
}

// Replace a weak source with the text a re-read found, keeping its id, url,
// backend and score: the citation is the same document, only its text is new —
// and so is its meta only where the read adds to it (mergeRepairMeta).
function repair(dir: string, state: IngestState, p: Prepared, old: Source): EnrichResult {
  const raw: RawSource = {
    ...p.raw,
    url: old.url,
    backend: old.backend,
    score: old.score,
    title: p.raw.title && p.raw.title !== p.raw.url ? p.raw.title : old.title,
    meta: mergeRepairMeta(old.meta, p.raw.meta),
  };
  const s = annotateExtras(p.text, buildSource(raw, old.id, new Date().toISOString(), p.question), state.manifest);
  writeSourceExtract(dir, s, p.text, state.manifest.depth, p.question);
  const i = state.sources.findIndex((x) => x.id === old.id);
  state.sources[i] = s;
  for (const k of urlKeys(s)) state.byCanon.set(k, s);
  for (const [k, v] of state.byIdentity) if (v === old) state.byIdentity.set(k, s);
  remember(state, s, p.text);
  return { id: old.id, added: false, repaired: true, ...(p.note ? { note: p.note } : {}) };
}

// Add to a source cut to its passages the ones that answer another question.
// Its id, its record and what it already holds stay as they are.
function extend(dir: string, state: IngestState, p: Prepared, old: Source): EnrichResult {
  const n = extendSourceExtract(dir, old, p.text, state.manifest.depth, p.question);
  return n
    ? { id: old.id, added: false, extended: n, note: `${old.id}: added ${n} passage(s) of the page on "${p.question}" to its extract` }
    : { id: old.id, added: false, note: `${old.id} is already in the dossier, and its page has no other passage on "${p.question}"` };
}

/** Whether `fetch --q` may look for more in a source: another question, and an extract that is only part of a page this can read again. */
function heldInPart(state: IngestState, s: Source, question: string, more: boolean | undefined): boolean {
  if (!more || s.meta?.relayed || question.trim() === state.manifest.question.trim()) return false;
  return isPartialExtract(readSourceText(state.dir, s));
}

// Persist the three index files — sources.json, manifest.json, DOSSIER.md —
// from the batch's final state. Called ONCE per batch that added anything.
function flushIndex(dir: string, state: IngestState): void {
  writeDossierIndex(dir, state.sources, state.manifest, state.template);
}

// A page refused for a human check leaves its mark in the run's notes: DOSSIER.md
// then says it was not read, and a text the host hands over for it later is
// taken without asking the site again. True when the note is new.
function noteCheck(state: IngestState, url: string, why: string | undefined): boolean {
  if (state.byCanon.has(urlIdentity(url)) || notedCheck(url, state.manifest.notes)) return false;
  const check = humanCheckIn({ note: why });
  if (!check) return false;
  state.manifest = { ...state.manifest, notes: [...(state.manifest.notes ?? []), `Not read: ${redactUrl(url)} — it answered with a human check (${check}).`] };
  return true;
}

// Ingest a BATCH of URLs into one dossier — the whole point being that a
// web search that returned twelve good pages costs ONE process, not twelve.
//
// Deliberately SEQUENTIAL. The batch picks the next free [S#] for each source
// in turn; two concurrent items both claim the same highest id, and one source
// silently overwrites the other — leaving a citation that still resolves, to
// the wrong page. Stable ids are what the whole grounding contract rests on, so
// they are not something to trade for wall-clock. The saving this command
// delivers is the N process spawns and the N agent round-trips, which is where
// the cost actually was.
//
// The dossier index, by contrast, is read once and written once: rewriting it
// per URL cost O(N²) for a file only its last version survives.
//
// Every URL gets an outcome, including the refusals: an ingest that quietly
// dropped half its input would be worse than one that failed.
export async function addSources(
  dir: string,
  hits: (string | WebSearchHit)[],
  opts: {
    question?: string;
    backend?: BackendKind;
    cache?: boolean;
    firecrawl?: string;
    browser?: BrowserMode;
    human?: BrowserHumanHandoff;
    /** `--harnesses`, resolved: other agent CLIs that may read a page every rung was refused. */
    harnessUse?: string[];
    /** `ingest --text`: the hits carry the text of pages a human check stopped. */
    hostRead?: boolean;
  } = {},
): Promise<IngestResult> {
  // Resolved once for the whole batch, not once per URL — and so is the browser
  // rescue's budget: each render is a serialized browser read of up to 30 s.
  opts = { ...opts, browser: opts.browser ?? resolveBrowserRung().mode };
  const rescues = { left: BROWSER_RESCUE_CAP };
  // The --harnesses rung's budget, shared the same way: each read is a whole agent session.
  const harnessBudget = { left: harnessMaxReads() };
  const results: IngestOutcome[] = [];
  let state: IngestState | undefined;
  const stateOf = (): IngestState => (state ??= loadState(dir));
  let committed = 0;
  let noted = false;
  // The arXiv papers of the batch: their records (title, authors, year, DOI) in
  // one request, so each lands in refs.bib under its own title rather than the
  // search hit's paraphrase. A failed lookup only costs those fields.
  const arxivIds = hits.map((h) => arxivIdFromUrl(typeof h === "string" ? h : (h.citeUrl ?? h.url))).filter((id): id is string => !!id);
  const arxiv = arxivIds.length ? (await readArxivRecords(arxivIds)).records : new Map<string, ArxivRecord>();
  try {
    for (const hit of hits) {
      const { url, title, citeUrl, text: agentText, readAs }: WebSearchHit = typeof hit === "string" ? { url: hit } : hit;
      // A hit's own citeUrl is `fetch --cite-url` for that hit: the text comes
      // from `url`, the citation is the page. Without one, the provider decides.
      const p = await prepareSource(stateOf, url, {
        ...opts,
        title,
        ...(citeUrl ? { citeUrl } : {}),
        ...(agentText ? { agentText, readAs: readAs ?? ("digest" as const) } : {}),
        rescues,
        harnessBudget,
      });
      if (p.ok) withArxivRecord(p, arxiv.get(arxivIdFromUrl(citeUrl ?? url) ?? ""));
      let r: EnrichResult;
      if (p.ok) {
        r = commit(dir, stateOf(), p);
        committed++;
      } else {
        r = p.result;
        noted = noteCheck(stateOf(), url, r.note) || noted;
      }
      results.push({ ...r, url });
    }
  } finally {
    // Whatever was committed before a throw is still flushed, so a batch that
    // dies halfway leaves a dossier that READS — index and extracts agreeing —
    // rather than extracts no index mentions. A batch that added nothing writes
    // nothing at all, which is how it behaved when each URL wrote its own index.
    // A throw from here would REPLACE the in-flight error — the reason the mode
    // lookup moved to `loadState`, leaving only the index write itself.
    if (state && (committed > 0 || noted)) flushIndex(dir, state);
  }
  return tally(results);
}

// Fold an arXiv record into a source about to be committed: its own title
// (unless the caller named one) and its bibliographic fields. A source that
// already carries an arXiv id came from the arXiv backend and has them.
function withArxivRecord(p: Extract<PrepareResult, { ok: true }>, rec: ArxivRecord | undefined, title?: string): void {
  if (!rec || p.raw.meta?.arxivId) return;
  if (!title) p.raw.title = rec.title;
  p.raw.meta = { ...arxivMeta(rec), ...p.raw.meta };
}

function tally(results: IngestOutcome[]): IngestResult {
  const repaired = results.filter((r) => r.repaired).length;
  return {
    results,
    added: results.filter((r) => r.added).length,
    skipped: results.filter((r) => !r.added && !r.repaired).length,
    ...(repaired ? { repaired } : {}),
  };
}

// Extensions read straight off disk as text, with no converter in between.
// Anything outside this set, the PDF sniffer and the office-document table is
// REFUSED rather than decoded hopefully: a .png read as UTF-8 is exactly the
// kind of plausible-looking garbage the document ladder exists to stop.
const TEXT_FILE_RE = /\.(txt|md|markdown|rst|adoc|org|html?|xml|json|ya?ml|tsv|log)$/i;

// Ingest local FILES into an existing dossier — the same batch contract as
// addSources (sequential, one outcome per input, refusals included, one index
// write at the end), for documents that never had a URL.
//
// A local file skips almost everything addSource does: there is no provider to
// resolve, no consent wall to see past, no dead origin to rescue from Wayback.
// What it does share is the part that matters — the same converters, the same
// quality gate, the same [S#] allocation, so a cited local document is checked
// exactly like a cited page.
export async function addFiles(dir: string, paths: string[], opts: { question?: string; cache?: boolean; firecrawl?: string } = {}): Promise<IngestResult> {
  const results: IngestOutcome[] = [];
  let state: IngestState | undefined;
  const stateOf = (): IngestState => (state ??= loadState(dir));
  let committed = 0;
  try {
    for (const p of paths) {
      const abs = resolve(p);
      const url = pathToFileURL(abs).href;
      const prep = await prepareFile(stateOf, abs, opts);
      let r: EnrichResult;
      if (prep.ok) {
        r = commit(dir, stateOf(), prep);
        committed++;
      } else {
        r = prep.result;
      }
      results.push({ ...r, url });
    }
  } finally {
    // Same contract as addSources — and the same caveat: a throw from here
    // would replace whatever error was already on its way out.
    if (state && committed > 0) flushIndex(dir, state);
  }
  return tally(results);
}

// Everything a local file needs settled before it can be committed: readable,
// not already in the dossier, and convertible to text worth citing.
//
// `stateOf` is a LAZY handle rather than the state itself: the unreadable-path
// refusal comes first, so `addFiles /nope.md` on a directory that is not a
// dossier still reports the path instead of throwing on a missing sources.json.
async function prepareFile(stateOf: () => IngestState, abs: string, opts: { question?: string; firecrawl?: string }): Promise<PrepareResult> {
  const url = pathToFileURL(abs).href;
  if (!existsSync(abs) || !statSync(abs).isFile()) {
    return { ok: false, result: { id: "", added: false, note: `${abs} is not a readable file` } };
  }

  const state = stateOf();
  const question = opts.question ?? state.manifest.question;

  const existing = state.byCanon.get(urlIdentity(url));
  const weak = existing && weakness(state.dir, existing);
  if (existing && !weak) return { ok: false, result: { id: existing.id, added: false, note: `already in dossier as ${existing.id}` } };

  const bytes = readFileSync(abs);
  const name = basename(abs);
  let text: string;
  let extractor: string | undefined;

  const docFmt = docFormatForUrl(url);
  if (looksLikePdfUrl(url)) {
    // No Firecrawl callback: the ladder's rung 3 scrapes a URL, and a container
    // cannot reach a path on this disk. Omitting it skips that rung, which is
    // exactly right — the npx rungs and the built-in reader still apply.
    const got = await extractPdf(bytes, {});
    if (!got.text) return { ok: false, result: { id: "", added: false, note: `could not extract text from ${name} — ${got.reason}.` } };
    text = got.text;
    extractor = got.via;
  } else if (docFmt) {
    const got = await extractDocument(bytes, docFmt, {});
    if (!got.text && docFmt.textFallback) text = bytes.toString("utf8");
    else if (!got.text) return { ok: false, result: { id: "", added: false, note: `could not extract text from ${name} — ${got.reason}.` } };
    else {
      text = got.text;
      extractor = got.via;
    }
  } else if (TEXT_FILE_RE.test(abs)) {
    const raw = bytes.toString("utf8");
    text = /\.html?$/i.test(abs) ? htmlToText(extractMainHtml(raw)) : raw;
  } else {
    return {
      ok: false,
      result: {
        id: "",
        added: false,
        note: `${name}: unsupported file type — ingest reads PDFs, office documents (${DOC_EXTENSIONS.join(", ")}) and plain text.`,
      },
    };
  }

  if (!text.trim()) return { ok: false, result: { id: "", added: false, note: `${name} is empty` } };

  const raw: RawSource = {
    url,
    title: titleFromText(text) || name,
    backend: "file",
    score: 0,
    snippet: bestExcerpt(text, question),
    text,
    ...(extractor ? { meta: { textVia: extractor } } : {}),
  };
  const repairs = existing ? { replaces: existing, note: `repaired ${existing.id}: it was ${weak}, it now holds the text of ${name}.` } : {};
  return { ok: true, raw, backend: "file", text, question, ...repairs };
}

// Ingest a single URL into an existing dossier — the bridge for the agent's own
// web search hits. Fetches + cleans the page, allocates the next S# id, appends
// to sources.json, writes sources/S#.md, and refreshes manifest + DOSSIER.md.
// If the URL is already in the dossier it returns the existing id (no dup).
//
// Runs the same rescue ladder `gather` hydrates with — provider text endpoint →
// Firecrawl → Wayback — and, like `gather`, REFUSES content that is really a
// consent/anti-bot wall. A pinned source is cited verbatim, so silently storing
// "Checking your browser…" as a source's full text is worse than not adding it.
export async function addSource(
  dir: string,
  url: string,
  opts: {
    question?: string;
    title?: string;
    citeUrl?: string;
    backend?: BackendKind;
    cache?: boolean;
    firecrawl?: string;
    browser?: BrowserMode;
    harnessUse?: string[];
  } = {},
): Promise<EnrichResult> {
  const state = loadState(dir);
  const p = await prepareSource(() => state, url, { ...opts, more: !!opts.question, harnessBudget: { left: 1 } });
  if (p.ok && p.extends) return commit(dir, state, p);
  if (!p.ok) {
    if (noteCheck(state, url, p.result.note)) flushIndex(dir, state);
    return p.result;
  }
  // An arXiv paper gets its record (title, authors, year, DOI) as it does in a
  // batch ingest — without it the source has no authors or year and is left
  // out of refs.bib. Asked only once the page is known to be new to the
  // dossier: one arXiv API call, and none for a duplicate.
  const arxivId = arxivIdFromUrl(opts.citeUrl ?? url);
  if (arxivId && !p.raw.meta?.arxivId) withArxivRecord(p, (await readArxivRecords([arxivId])).records.get(arxivId.toLowerCase()), opts.title);
  const r = commit(dir, state, p);
  flushIndex(dir, state);
  return r;
}

// Everything `addSource` settles before an id is spent: the refusals, the
// dedupe, the fetch, and the whole rescue ladder. It reads the dossier first
// (through `stateOf`) exactly as the single-URL path always did, so a refusal
// on a directory that is not a dossier still throws there rather than here.
async function prepareSource(
  stateOf: () => IngestState,
  url: string,
  opts: {
    question?: string;
    title?: string;
    citeUrl?: string;
    backend?: BackendKind;
    cache?: boolean;
    firecrawl?: string;
    browser?: BrowserMode;
    /** Hand a walled page to the human at the browser window (`ultrasearch human`). */
    human?: BrowserHumanHandoff;
    /** The batch's browser-rescue budget, shared across its URLs. */
    rescues?: { left: number };
    /** The page's text as the agent's own reader got it — used only when every rung is refused. */
    agentText?: string;
    readAs?: ReadAs;
    /** `ingest --text`: the text of a page a human check stopped, not a hit's fallback. */
    hostRead?: boolean;
    harnessUse?: string[];
    harnessBudget?: { left: number };
    /** A page held in part may be read again for `question` (`fetch --q`). */
    more?: boolean;
  },
): Promise<PrepareResult> {
  const state = stateOf();
  const question = opts.question ?? state.manifest.question;

  // An API endpoint and its landing page are the same document: fetch wherever
  // the text is, but record the page a reader can open. A batch/query endpoint
  // is not a document at all and is refused with a note saying what to do.
  // A URL that addresses several records is not a source, whoever serves it —
  // one `S#` per document is what citation checking rests on.
  const addressed = addressedIdCount(url);
  if (addressed > 1) {
    return { ok: false, result: { id: "", added: false, note: `${url} addresses ${addressed} records — a source is ONE document. Fetch them one at a time.` } };
  }
  // An endpoint is a legitimate way to READ a walled document; it is never a
  // legitimate thing to cite. When you already know the page — you searched for
  // it, or reconstructed it from the record — hand it over and the engine reads
  // the text from `url` while recording yours.
  const search = searchPageOf(url) ?? (opts.citeUrl ? searchPageOf(opts.citeUrl) : undefined);
  if (search) return { ok: false, result: { id: "", added: false, note: search } };
  const supplied = opts.citeUrl?.trim();
  if (supplied && !isCitableUrl(supplied)) {
    return { ok: false, result: { id: "", added: false, note: `citeUrl ${supplied} is not a page a reader can open — pass the document's own page.` } };
  }
  const provider = resolveProvider(url);
  if (provider.reject && !supplied) return { ok: false, result: { id: "", added: false, note: provider.reject } };
  // PubMed and PMC have a native reader (src/providers/ncbi.ts): their pages are
  // walls to anything but a browser, their text endpoints are not.
  const ncbi = ncbiDocument(url);
  const citeUrl = supplied || ncbi?.citeUrl || provider.citeUrl;

  // Dedupe on the CITE url so the same paper can't enter twice — once as its
  // page and once as the endpoint that carries its text. Against the batch's
  // in-memory index, so a URL repeated INSIDE one batch is caught by the id the
  // earlier occurrence just took.
  const canon = urlIdentity(citeUrl);
  const existing =
    state.byCanon.get(canon) ??
    identityKeys(citeUrl)
      .map((k) => state.byIdentity.get(k))
      .find(Boolean);
  // A source already on file is left alone — unless it never held its text (a
  // wall, a snippet): then this read is the repair `check` asks for ("re-fetch
  // the page"), and a good text replaces the weak one under the SAME id, so
  // every [S#] already written keeps pointing at the same document.
  // The page's own words replace a digest of it, under the same id.
  const weak = existing
    ? (weakness(state.dir, existing) ?? (existing.meta?.relayed && opts.agentText && opts.readAs === "verbatim" ? "a digest" : undefined))
    : undefined;
  if (existing && !weak) {
    if (heldInPart(state, existing, question, opts.more)) {
      const p = await readSource(state, url, citeUrl, supplied, provider, ncbi, question, { ...opts, repairs: existing.id });
      return p.ok
        ? { ...p, extends: existing }
        : { ok: false, result: { ...p.result, id: existing.id, note: `${existing.id} is in the dossier; reading its page again failed: ${p.result.note}` } };
    }
    return { ok: false, result: { id: existing.id, added: false, note: `already in dossier as ${existing.id}` } };
  }
  // A page a human check is known to have stopped, or one held as a digest: the
  // text is in hand, and asking the site again could only meet the check again.
  const known =
    notedCheck(url, state.manifest.notes) ?? (existing && notedCheck(existing.url, state.manifest.notes)) ?? (weak === "a digest" ? weak : undefined);
  let p =
    opts.agentText && known
      ? hostRead(citeUrl, opts, question)
      : await readSource(state, url, citeUrl, supplied, provider, ncbi, question, { ...opts, repairs: existing?.id });
  // The text read may name the paper (an E-utilities record's DOI and PMID):
  // the same paper banked under another address is the same source.
  if (p.ok && !existing) {
    const keys = identityKeys(p.raw.url, p.raw.meta, readFromEutils(p.raw.meta?.textVia) ? p.text : undefined);
    const read = { title: p.raw.title, keys, year: p.raw.meta?.year };
    const twin =
      keys.map((k) => state.byIdentity.get(k)).find(Boolean) ??
      state.sources.find((s) => sameTitledPaper({ title: s.title, keys: sourceKeys(state.dir, s), year: s.meta?.year }, read));
    if (twin) {
      const twinWeak = weakness(state.dir, twin);
      if (!twinWeak)
        return {
          ok: false,
          result: {
            id: twin.id,
            added: false,
            note: `already in dossier as ${twin.id} (the same paper${keys.length ? `: ${keys.join(", ")}` : ", by its title"})`,
          },
        };
      p = {
        ...p,
        replaces: twin,
        note: `repaired ${twin.id}: it was ${twinWeak}, it now holds the text${p.raw.meta?.textVia ? ` read from ${p.raw.meta.textVia}` : ""}.`,
      };
    }
  }
  if (!existing || !weak) return p;
  if (!p.ok) {
    return {
      ok: false,
      result: {
        id: existing.id,
        added: false,
        note: `already in dossier as ${existing.id} (${weak}) — re-read it, still no text: ${p.result.note}`,
        ...(p.result.handoff ? { handoff: p.result.handoff } : {}),
      },
    };
  }
  return {
    ...p,
    replaces: existing,
    note: `repaired ${existing.id}: it was ${weak}, it now holds the text${p.raw.meta?.textVia ? ` read from ${p.raw.meta.textVia}` : ""}.`,
  };
}

// The text of a page the HOST agent read itself (`ingest --text`), as a source.
// It gets no more trust than a fetched page: the same wall check and the same
// limits, and its markup, scripts and hidden parts go the way a page's do.
function hostRead(citeUrl: string, opts: { agentText?: string; readAs?: ReadAs; title?: string; backend?: BackendKind }, question: string): PrepareResult {
  const given = opts.agentText ?? "";
  const html = /^\s*(?:<!doctype html|<html[\s>])/i.test(given);
  const text = (html ? htmlToText(extractMainHtml(given)) : given).trim();
  const unusable = unusableHostText(text);
  if (unusable) return { ok: false, result: { id: "", added: false, note: `the text given for ${citeUrl} was refused: ${unusable}` } };
  const backend: BackendKind = opts.backend ?? "host";
  const raw: RawSource = {
    url: citeUrl,
    title: givenTitle(opts.title) || titleFromText(text) || citeUrl,
    backend,
    score: 0,
    snippet: bestExcerpt(text, question),
    text,
    meta: hostMeta(opts.readAs),
  };
  return { ok: true, raw, backend, text, question };
}

/**
 * A caller's title, unless it is no title at all: empty, a URL, or a bare host
 * name ("pmc.ncbi.nlm.nih.gov" — what a web search hit often carries). Then the
 * page's own title is better.
 */
function givenTitle(t: string | undefined): string | undefined {
  const v = t?.trim();
  if (!v || /^[a-z][\w+.-]*:\/\//i.test(v) || /^(www\.)?[\w-]+(\.[\w-]+)+\/?$/i.test(v)) return undefined;
  return v;
}

/** Why a source on file holds no text worth citing, or undefined when it does. */
function weakness(dir: string, s: Source): string | undefined {
  if (s.wall) return "a wall";
  if (s.fullText === false) return "snippet-only";
  const text = heldText(dir, s);
  if (text === undefined) return "without its text";
  // A dossier built before the wall flag existed: the extract's own wording.
  const worded = wallPattern(text);
  return worded ? `a ${worded}` : undefined;
}

// Read a source's text, wherever it is: the NCBI endpoint, the page, the
// provider's text URL, then the rescue ladder. `repairs` names the source this
// read would replace, so the cite URL it derives is not refused as a duplicate
// of the very source being repaired.
async function readSource(
  state: IngestState,
  url: string,
  citeUrlIn: string,
  supplied: string | undefined,
  provider: ReturnType<typeof resolveProvider>,
  ncbi: ReturnType<typeof ncbiDocument>,
  question: string,
  opts: {
    title?: string;
    backend?: BackendKind;
    cache?: boolean;
    firecrawl?: string;
    browser?: BrowserMode;
    human?: BrowserHumanHandoff;
    rescues?: { left: number };
    repairs?: string;
    agentText?: string;
    readAs?: ReadAs;
    /** `ingest --text`: the text of a page a human check stopped, not a hit's fallback. */
    hostRead?: boolean;
    harnessUse?: string[];
    harnessBudget?: { left: number };
  },
): Promise<PrepareResult> {
  let citeUrl = citeUrlIn;
  // The endpoint first, for PubMed and PMC: E-utilities for an abstract, Europe
  // PMC's full-text XML for a PMC article. The landing page is only read when the
  // endpoint has nothing — and never read back OVER text the endpoint returned,
  // which is how 40 efetch URLs used to come out of `ingest` as 40 cookie walls.
  let ncbiMiss: string | undefined;
  if (ncbi) {
    const got = await readNcbiDocument(ncbi);
    if (got.ok) {
      const backend: BackendKind = opts.backend ?? "host";
      const raw: RawSource = {
        url: citeUrl,
        title: givenTitle(opts.title) || got.title || titleFromText(got.text) || citeUrl,
        backend,
        score: 0,
        snippet: bestExcerpt(got.text, question),
        text: got.text,
        meta: { textVia: got.via },
        // A real record with no abstract: kept, as what it is — its citation,
        // nothing a claim can rest on.
        ...(got.thin ? { fullText: false } : {}),
      };
      const note = got.thin
        ? `${ncbi.kind === "pmc" ? ncbi.id : `PMID ${ncbi.id}`} has no abstract — kept as a snippet-only record (citation and title only).`
        : undefined;
      return { ok: true, raw, backend, text: got.text, question, ...(note ? { note } : {}) };
    }
    ncbiMiss = got.why;
  }

  // Where the TEXT comes from. Normally the citation page, but a provider that
  // marks its textUrl as the real content (arXiv: /abs/ is an abstract, the PDF
  // is the paper) is read there first — otherwise the landing page always
  // "succeeds" and the full text is never fetched at all. And a URL that IS a
  // machine endpoint the provider maps onto a page (an efetch, say) is read
  // where it points: the caller handed over the text's address on purpose, and
  // re-reading the page it resolves to would throw that text away.
  const preferred = provider.preferText && provider.textUrl ? provider.textUrl : citeUrl;
  const readsEndpoint = !isCitableUrl(url) && citeUrl !== url;
  const readUrl = supplied || readsEndpoint ? url : preferred;
  const browser = opts.browser ?? resolveBrowserRung().mode;
  const readOpts = { firecrawl: opts.firecrawl, browser };
  // A page handed to a human is the page's own read, and its pair's: never the rescues further down.
  const pageOpts = opts.human ? { ...readOpts, human: opts.human } : readOpts;
  const fetched = await readPastCachedWall(readUrl, pageOpts, !!opts.cache);
  const handoff = fetched.handoff ? { handoff: fetched.handoff } : {};
  let { text, title } = fetched;
  // A deep link answered by the site's home page: a dead link that said 200.
  // Its text is the home page's, never the document's — treated as gone, so the
  // archive is still asked for the page that was there.
  const home = redirectedHome(readUrl, fetched.finalUrl) ? fetched.finalUrl : undefined;
  if (home) {
    text = "";
    title = undefined;
  }
  // Whether the text in hand was rendered by the browser rung — recorded on the
  // source, as gather's backends record theirs, so a dossier says which pages a
  // real browser read.
  let rendered = fetched.extractor === "browser";
  let wall = text?.trim() ? looksLikeWall(text) : undefined;
  // A wall's <title> is boilerplate too ("Checking your browser - reCAPTCHA") —
  // drop it with the body, or a rescued source ends up labelled by the wall.
  if (wall) title = undefined;
  const meta: SourceMeta = {};
  let via: string | undefined;
  // Reading somewhere other than the citation page is provenance worth keeping,
  // whether it was the preferred text URL or a fallback below.
  if (readUrl !== citeUrl) {
    via = readUrl;
    meta.textVia = readUrl;
  }

  // Nothing usable (empty, or a wall the regex reader can't see past). Try the
  // OTHER url of the pair: the provider's text endpoint when we read the landing
  // page, or the landing page when we already preferred the text endpoint and it
  // came back empty (a paywalled or image-only PDF).
  const fallbackUrl = readUrl === citeUrl ? provider.textUrl : citeUrl;
  if ((!text?.trim() || wall) && fallbackUrl && fallbackUrl !== readUrl) {
    // The human is asked once per source: a pair whose first page already waited on them is read without.
    const alt = await readPastCachedWall(fallbackUrl, fetched.handoff ? readOpts : pageOpts, !!opts.cache);
    if (alt.text?.trim() && !looksLikeWall(alt.text)) {
      text = alt.text;
      title = title || alt.title;
      wall = undefined;
      rendered = alt.extractor === "browser";
      via = fallbackUrl === citeUrl ? undefined : fallbackUrl;
      if (via) meta.textVia = via;
      else delete meta.textVia;
    }
  }
  // A real browser gets past most consent walls and JS shells the stripper can't.
  // Skipped when this text ALREADY came from Firecrawl — re-asking returns the
  // same wall — and when the read already offered the page to Firecrawl Local,
  // the engine's rescue rung for a read that fell short (firecrawlLocalTried).
  if (text?.trim() && wall && fetched.extractor !== "firecrawl" && !(await firecrawlLocalTried(fetched, opts.firecrawl))) {
    const fc = await scrapeViaFirecrawl(readUrl, { firecrawl: opts.firecrawl });
    // In the built-in reader's text shape, as the engine's own Firecrawl reads are.
    const fcText = fc.data?.markdown ? firecrawlText(fc.data.markdown, undefined) : "";
    if (fcText.trim() && !looksLikeWall(fcText)) {
      text = fcText;
      title = title || fc.data?.title;
      wall = undefined;
      rendered = false;
    }
  }
  // An EMPTY 402 — a paywall gate (Le Monde) that hands a browser the article's
  // opening — is the one read the engine's own fallback does not render, so it
  // is rendered here. Walls and JS shells are not: the engine's fallback already
  // rendered those during the read, and a page it could not get is not worth a
  // second browser read. The browser reads what the page shows: it never accepts
  // a consent wall for the user and never solves a challenge.
  let note: string | undefined;
  const rescues = opts.rescues ?? { left: BROWSER_RESCUE_CAP };
  if (!text?.trim() && rescuesEmptyRead(fetched.status, browser) && rescues.left > 0) {
    rescues.left--;
    const page = await cachedFetchAndExtract(readUrl, { ...readOpts, browser: "always" }, !!opts.cache);
    if (page.extractor === "browser" && page.text?.trim() && !looksLikeWall(page.text)) {
      note = `Recovered ${readUrl} in a real browser — the built-in read was an empty HTTP ${fetched.status} answer.`;
      text = page.text;
      title = title || page.title;
      wall = undefined;
      rendered = true;
    }
  }
  // A dead origin (404/410/451/403) → try the Wayback Machine's closest snapshot
  // before giving up, so an agent's own web search hit that has since rotted still
  // makes it into the dossier. The ORIGINAL url is kept as the source url.
  if (!text?.trim() && (DEAD_LINK_STATUS.has(fetched.status) || home)) {
    const wb = await rescueViaWayback(redactUrl(readUrl), readOpts);
    if (wb) {
      text = wb.text;
      title = title || wb.title;
      wall = undefined;
      rendered = false;
      meta.waybackSnapshot = wb.timestamp;
    }
  }
  // The other readers, once every rung above was refused (issue #79): the text
  // the agent's OWN reader supplied with its hit, then each --harnesses CLI in
  // turn. Marked either way: both went through a model unless the harness
  // handed back its fetch tool's raw output.
  if (!text?.trim() || wall) {
    const readable = (t: string | undefined): t is string => !!t?.trim() && usefulChars(t) >= MIN_USEFUL_CHARS && !looksLikeWall(t);
    // `ingest --text` is for a human check, never a way around a sign-in page, a
    // paywall or a dead link. A refusal the notes do not explain (a bare 403 with
    // no browser to say more) gets the benefit of the doubt.
    const refusal = `${fetched.note ?? ""} ${wall ?? ""}`;
    const notACheck =
      opts.hostRead &&
      !humanCheckIn({ note: refusal }) &&
      (![403, 429, 503].includes(fetched.status) || /\b(?:log-?in|sign-?in|subscri|paywall)/i.test(refusal));
    if (notACheck) note = `--text is only for a page a human check stopped; this one was not (HTTP ${fetched.status}).`;
    const handed = opts.hostRead && !notACheck ? hostRead(citeUrl, opts, question) : undefined;
    if (handed) return handed;
    if (!opts.hostRead && readable(opts.agentText)) {
      text = opts.agentText;
      wall = undefined;
      rendered = false;
      Object.assign(meta, hostMeta(opts.readAs));
      note = `Used the page text the agent's own reader supplied for ${readUrl}: the built-in read was refused.`;
    } else if (opts.harnessUse?.length && worthAHarness(fetched.status, !!wall) && (opts.harnessBudget?.left ?? 0) > 0) {
      opts.harnessBudget!.left--;
      const tried: string[] = [];
      for (const h of opts.harnessUse as HarnessName[]) {
        const got = await readVia(h, redactUrl(readUrl));
        tried.push(got.note);
        if (got.status !== "read" || !readable(got.text)) continue;
        text = got.text;
        title = title || got.title;
        wall = undefined;
        rendered = false;
        meta.textVia = `harness:${h}`;
        if (got.relayed) meta.relayed = true;
        break;
      }
      note = tried.join(" ");
    }
  }
  if (text?.trim() && wall) {
    return {
      ok: false,
      result: {
        id: "",
        added: false,
        note:
          `${readUrl} extracted to a ${wall}, not content — not added. Retry later, or pin a source that carries the text.` +
          (ncbiMiss ? ` (${ncbiMiss}.)` : ""),
        ...handoff,
      },
    };
  }
  if (!text?.trim()) {
    const why = home
      ? `${readUrl} redirected to the site's home page (${home}) — the document is gone, and the archive has no copy; not added`
      : (fetched.note ?? `no readable content at ${readUrl}`) + (note ? ` ${note}` : "");
    return { ok: false, result: { id: "", added: false, note: ncbiMiss ? `${why} (${ncbiMiss}.)` : why, ...handoff } };
  }

  // We have the text; now settle what gets CITED. If the url we read is a
  // machine endpoint, ask the document for its own address (canonical link,
  // DOI, arXiv id, PMID) rather than pinning a URL no reader can open. When the
  // payload names no document, refuse — guessing a landing page would be worse
  // than saying so.
  //
  // A caller who named the page to cite has settled it already — and where the
  // text came from is on record above (`via`): the endpoint when it answered,
  // nothing when it was empty and the cited page itself was read instead.
  // Re-pinning `textVia` to the endpoint here credited an address that had
  // returned nothing.
  const citesGivenPage = !!supplied && supplied !== url;
  if (!citesGivenPage && !isCitableUrl(citeUrl)) {
    const derived = deriveCitableUrl(text, fetched.canonical);
    if (!derived) {
      return {
        ok: false,
        result: {
          id: "",
          added: false,
          note:
            `${citeUrl} is an API endpoint and its payload names no document (no canonical link, DOI, arXiv id or PMID). ` +
            `Find the page this record describes and pass it as citeUrl — the text still comes from the endpoint.`,
        },
      };
    }
    meta.textVia = citeUrl;
    via = citeUrl;
    citeUrl = derived;
    const dup = state.byCanon.get(urlIdentity(citeUrl));
    if (dup && dup.id !== opts.repairs) return { ok: false, result: { id: dup.id, added: false, note: `already in dossier as ${dup.id} (${citeUrl})` } };
  }

  if (rendered) meta.extractor = "browser";
  const backend: BackendKind = opts.backend ?? "host";
  const raw: RawSource = {
    url: citeUrl,
    // Never fall back to the URL as a title when the text came from an API
    // endpoint — a bare endpoint string is unreadable in a source list.
    title: givenTitle(opts.title) || title || (via ? titleFromText(text) : citeUrl),
    backend,
    score: 0,
    snippet: bestExcerpt(text, question),
    text,
    ...(Object.keys(meta).length ? { meta } : {}),
  };
  return { ok: true, raw, backend, text, question, ...(note ? { note } : {}) };
}
