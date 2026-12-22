import type { Manifest, Source } from "./types.js";
import { readDossier, readSourceText, writeSourceExtract, writeDossierIndex } from "./dossier.js";
import { templateFor } from "./templates.js";
import { deriveCitableUrl, isCitableUrl } from "./citable.js";
import { redactUrl } from "./redact.js";
import { canonicalizeUrl, domainOf, titleFromText, trustScore } from "./util.js";
import { wallPattern } from "./walls.js";

// The repair pass, in three tiers of decreasing certainty.
//
//   1. The engine repairs what the evidence already proves. A source whose url
//      is a machine endpoint usually carries its own identity in the text it
//      returned — a DOI, an arXiv id, a PMID. That is a fact on disk, not a
//      guess, so `relink` rewrites it with no network and no help.
//   2. What the text does NOT prove becomes a worklist: the url, the reason, and
//      what would settle it. Finding the right page takes a search — the agent's
//      job, not a table's.
//   3. `relink --id S# --url <page>` folds the agent's answer back in.
//
// Same division of labour as `verify`: the engine decides what it can prove,
// refuses the rest out loud, and stays the only writer.

export interface RelinkIssue {
  id: string;
  url: string;
  reason: "not-citable" | "duplicate" | "wall";
  detail: string;
  /** The url the source's own text names, when it names one. Applied automatically. */
  derived?: string;
  /** What to search WITH when the engine can't derive it: the source's title and the head of its text. */
  evidence?: { title: string; excerpt: string };
  fix: string;
}

export interface RelinkResult {
  id: string;
  relinked: boolean;
  from?: string;
  to?: string;
  note?: string;
}

/** Everything wrong with a dossier's sources that the citation graph can't see. */
export function listIssues(dir: string): RelinkIssue[] {
  const { sources } = readDossier(dir);
  return listIssuesFrom(sources, (s) => safeText(dir, s));
}

/**
 * The same worklist, over sources ALREADY in hand and a reader for their text.
 *
 * `autoRelink` re-lists after every repair, and reading the whole dossier back
 * off disk each round was the entire cost of that. With the state passed in, a
 * round costs one scan and no I/O — and the repair loop can keep its text cache.
 */
/**
 * What scanning one source's text concluded — `null` for "scanned, found
 * nothing", `undefined` for "not scanned yet". Both scans read the whole
 * extract and depend on nothing else, so `autoRelink`, which re-lists the
 * dossier after every repair, keeps them across rounds: a round then scans only
 * the one extract the last repair rewrote, instead of every extract again.
 */
type TextScans = Map<string, { text: string; derived?: string | null; wall?: string | null }>;
function scanOf(scans: TextScans, id: string, text: string): { text: string; derived?: string | null; wall?: string | null } {
  const known = scans.get(id);
  if (known && known.text === text) return known;
  const fresh = { text };
  scans.set(id, fresh);
  return fresh;
}

function listIssuesFrom(sources: Source[], textOf: (s: Source) => string, scans: TextScans = new Map()): RelinkIssue[] {
  const issues: RelinkIssue[] = [];
  for (const s of sources) {
    const text = textOf(s);
    const scan = scanOf(scans, s.id, text);
    if (!isCitableUrl(s.url)) {
      if (scan.derived === undefined) scan.derived = (text && deriveCitableUrl(text)) || null;
      const derived = scan.derived ?? undefined;
      // The derived page can already be in the dossier — the same document
      // gathered once by a backend and pinned once through an endpoint. That is
      // a DUPLICATE, and merging two ids would silently orphan the claims citing
      // this one, so it goes to the agent with the twin named.
      const derivedCanon = derived ? canonicalizeUrl(derived) : undefined;
      const twin = derivedCanon ? sources.find((o) => o.id !== s.id && o.canonicalUrl === derivedCanon) : undefined;
      issues.push({
        id: s.id,
        url: s.url,
        reason: twin ? "duplicate" : "not-citable",
        // No derivation means the payload named nothing — so hand over what a
        // SEARCH can start from instead of a dead end. Reconstructing the page
        // from a title and an opening paragraph is the agent's job, not a
        // regex's.
        ...(derived ? {} : { evidence: { title: s.title === s.url ? titleFromText(text) : s.title, excerpt: text.replace(/\s+/g, " ").trim().slice(0, 400) } }),
        detail: twin
          ? `the url is a machine endpoint, and the document it names is already in the dossier as ${twin.id}`
          : "the url is a machine endpoint — a reader who clicks it gets a payload, not the document",
        ...(derived ? { derived } : {}),
        fix: twin
          ? `cite ${twin.id} instead and drop ${s.id}'s citations, or relink ${s.id} to a different page`
          : derived
            ? `its own text names ${derived} — \`relink --run <dir>\` applies that for you`
            : `its text names no document — search for it with the evidence below, then: relink --run <dir> --id ${s.id} --url "<page>"`,
      });
      continue;
    }
    // The recorded flag first (gather saw the page itself), then the wording of
    // the extract — which is all a dossier built before the flag existed has.
    if (!s.wall && scan.wall === undefined) scan.wall = (text && wallPattern(text)) || null;
    const wall = s.wall ? "consent/anti-bot wall" : (scan.wall ?? undefined);
    if (wall) {
      issues.push({
        id: s.id,
        url: s.url,
        reason: "wall",
        detail: `the extract is a ${wall}, not the document — the host was throttling when it was fetched`,
        fix: `the text is missing, not just the link: re-run \`fetch --url "${s.url}"\` into a dossier, or drop the claims resting on it`,
      });
    }
  }
  return issues;
}

/**
 * Repair every source whose own text proves where it lives, and report what is
 * left. No network: this reads the extracts already on disk.
 */
export function autoRelink(dir: string): { repaired: RelinkResult[]; remaining: RelinkIssue[] } {
  const { sources, manifest } = readDossier(dir);
  // Resolved with the dossier, not at index-write time: an unknown
  // `manifest.mode` throws before the loop has rewritten a single extract.
  const template = templateFor(manifest);
  const state = newState(sources);
  // One read per extract for the whole pass. The loop used to re-read every
  // source's text on every round; the text of a source only ever changes when
  // that source is itself repaired, and the repair below refreshes its entry.
  const cache = new Map<string, string>();
  const textOf = (s: Source): string => {
    const hit = cache.get(s.id);
    if (hit !== undefined) return hit;
    const text = safeText(dir, s);
    cache.set(s.id, text);
    return text;
  };

  const repaired: RelinkResult[] = [];
  // Re-listed each round against the IN-MEMORY state, which the repair mutates:
  // a repair can turn a LATER source into a duplicate of the one just fixed, and
  // the twin lookup has to see that. It does — `state.sources` and its canonical
  // index carry the new url the moment it is applied, so the next round decides
  // on the repaired dossier exactly as re-reading it from disk used to. `tried`
  // makes the loop terminate: a candidate the writer refuses is never re-offered.
  const tried = new Set<string>();
  // What each extract's text was found to hold, kept across rounds: a round
  // re-decides on the repaired dossier, but re-SCANS only the extract the last
  // repair rewrote (its text changed, so its entry no longer matches).
  const scans: TextScans = new Map();
  for (;;) {
    const next = listIssuesFrom(state.sources, textOf, scans).find((i) => i.reason === "not-citable" && i.derived && !tried.has(i.id));
    if (!next) break;
    tried.add(next.id);
    const { result, relinked, text } = applyRelink(state, next.id, next.derived!, textOf);
    if (!result.relinked || !relinked) continue; // a refusal just stays in the worklist
    // The extract's header carries the url and title, so each repair rewrites
    // its own extract as it happens. Its text is then re-read rather than
    // assumed: the writer caps what it stores, and `remaining` is computed from
    // exactly what a later reader would find on disk.
    writeSourceExtract(dir, relinked, text ?? "", manifest.depth);
    cache.set(relinked.id, safeText(dir, relinked));
    repaired.push(result);
  }
  // The three index files describe the FINAL state, so they are written once —
  // and not at all when nothing was repaired, which leaves an unrepairable
  // dossier bit-for-bit untouched.
  if (repaired.length) writeDossierIndex(dir, state.sources, refreshed(manifest, state.sources), template);
  return { repaired, remaining: listIssuesFrom(state.sources, textOf, scans) };
}

/**
 * A dossier's sources plus a canonical-url index, for a caller applying several
 * repairs in a row. The map answers the "does anything already cite this page?"
 * question the clash check asks, and is kept a faithful stand-in for a scan of
 * `sources`: first entry wins, exactly like the `find` it replaces.
 */
interface RelinkState {
  sources: Source[];
  byCanon: Map<string, Source>;
}

function newState(sources: Source[]): RelinkState {
  const byCanon = new Map<string, Source>();
  for (const s of sources) if (!byCanon.has(s.canonicalUrl)) byCanon.set(s.canonicalUrl, s);
  return { sources: [...sources], byCanon };
}

/**
 * The repair itself, on state alone: every refusal `relink` can return, and on
 * success the new Source plus the text its extract must be rewritten with. The
 * caller owns the writing — one repair writes both files, a batch of them writes
 * the index once.
 */
function applyRelink(
  state: RelinkState,
  rawId: string,
  url: string,
  textOf: (s: Source) => string,
  opts: { title?: string } = {},
): { result: RelinkResult; relinked?: Source; text?: string } {
  // Ids are "S<n>"; `drop --id` and `human --id` take them in either case, so does this.
  const id = rawId.trim().toUpperCase();
  const idx = state.sources.findIndex((s) => s.id === id);
  if (idx < 0) return { result: { id, relinked: false, note: `${id} is not in this dossier` } };
  const target = state.sources[idx]!;

  const next = redactUrl(url.trim());
  if (!isCitableUrl(next)) {
    return { result: { id, relinked: false, note: `${next} is not a citable page url — a citation must open in a browser` } };
  }
  const canon = canonicalizeUrl(next);
  if (canon === target.canonicalUrl) return { result: { id, relinked: false, note: `${id} already points at ${next}` } };
  // The target cannot be its own clash: its canonical url is not `canon` — the
  // line above just proved it — so a hit here is another source, as the
  // `s.id !== id` scan this replaces required.
  const clash = state.byCanon.get(canon);
  if (clash) {
    return { result: { id, relinked: false, note: `${clash.id} already cites ${next} — merge the claims onto it instead of duplicating the source` } };
  }

  const from = target.url;
  const text = textOf(target);
  // A url standing in as a title is part of the same symptom — swapping in the
  // NEW url would just relabel it. The document's own text is the better name.
  const titled = target.title && target.title !== from ? target.title : titleFromText(text) || next;
  const relinked: Source = {
    ...target,
    url: next,
    canonicalUrl: canon,
    domain: domainOf(next),
    trust: trustScore(next, target.backend),
    title: opts.title || titled,
    // Where the text came from stays on the record: the claim is grounded in
    // that payload, and a reader auditing the source deserves to know.
    meta: { ...target.meta, textVia: target.meta?.textVia ?? from },
  };

  state.sources[idx] = relinked;
  // The old canonical url is only forgotten if it was THIS source's claim on it:
  // a dossier that somehow holds two sources on one canonical url must keep the
  // other one findable, the way a scan of `sources` still would.
  if (state.byCanon.get(target.canonicalUrl) === target) state.byCanon.delete(target.canonicalUrl);
  state.byCanon.set(canon, relinked);
  return { result: { id, relinked: true, from, to: next }, relinked, text };
}

function safeText(dir: string, s: Source): string {
  try {
    return readSourceText(dir, s);
  } catch {
    return ""; // an unreadable extract is UNKNOWN — never a verdict
  }
}

/**
 * Point a source at the page it should have cited all along. The extract is NOT
 * re-fetched: relink repairs the CITATION, and the text already on disk is
 * whatever the endpoint legitimately returned. (A source whose text is a wall
 * needs a re-`fetch`, which is why `listIssues` says so for that class.)
 */
export function relink(dir: string, id: string, url: string, opts: { title?: string } = {}): RelinkResult {
  const { sources, manifest } = readDossier(dir);
  const state = newState(sources);
  const { result, relinked, text } = applyRelink(state, id, url, (s) => safeText(dir, s), opts);
  if (!result.relinked || !relinked) return result; // a refusal writes nothing
  // The extract's header carries the url and title, so it has to be rewritten.
  writeSourceExtract(dir, relinked, text ?? "", manifest.depth);
  writeDossierIndex(dir, state.sources, refreshed(manifest, state.sources), templateFor(manifest));
  return result;
}

function refreshed(manifest: Manifest, sources: Source[]): Manifest {
  return { ...manifest, sourceCount: sources.length };
}
