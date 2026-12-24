import type { Depth, Manifest, ModeName, Provenance, RawSource, Source } from "./types.js";
import { ALL_DEPTHS, VERSION } from "./types.js";
import { heldText, type KeptDossier, readDossier, RENUMBERS, reportsOverwritten, staleReportNote, writeDossier } from "./dossier.js";
import { fuseSources, newRunDir } from "./gather.js";
import { dedupeNearDuplicates, identityKey, slugify, RUN_SLUG } from "./util.js";
import { templateFor } from "./templates.js";
import { getMode } from "./modes/registry.js";

export interface MergeOptions {
  runs: string[]; // sub-dossier run dirs (one per sub-question fan-out)
  master?: string; // output dir (default: per mode + question)
  question?: string; // the original (umbrella) question
  mode?: ModeName;
  /** Merge into a master that already holds a report (see `reportsOverwritten`). */
  force?: boolean;
}

export interface MergeResult {
  dir: string;
  sources: Source[];
  manifest: Manifest;
  /** The sub-dossiers held no page: the master already in `dir` was left as it was. */
  kept?: KeptDossier;
}

function toRawSource(s: Source, held: string | undefined): RawSource {
  // An extract that is gone leaves the snippet, and must not come out as a page that was read.
  const text = held ?? s.snippet ?? "";
  return {
    url: s.url,
    title: s.title,
    backend: s.backend,
    score: s.score,
    snippet: s.snippet,
    text,
    lang: s.lang,
    meta: s.meta,
    // Carry the snippet-only quality flag into the master dossier so the
    // deep-research report (written against the master) still sees it. Only when
    // false, so full-text sources keep a byte-identical merged sources.json.
    ...(s.fullText === false || held === undefined ? { fullText: false } : {}),
    ...(s.wall ? { wall: true } : {}),
    ...(s.offTopic ? { offTopic: true } : {}),
  };
}

function refusals(kind: "unanswered" | "partial", dossiers: { manifest: Manifest }[]): Pick<Manifest, "unanswered" | "partial"> {
  const byBackend = new Map(dossiers.flatMap((d) => (d.manifest[kind] ?? []).map((u) => [u.backend, u] as const)));
  return byBackend.size ? { [kind]: [...byBackend.values()] } : {};
}

// Union N sub-dossiers (one per deep-research sub-question) into a single master
// dossier. Re-fuses the combined pool by identity (DOI / arXiv / canonical URL —
// so the same work found by several sub-questions collapses), drops near-
// duplicate CONTENT (SimHash), records which sub-question(s) surfaced each source
// (provenance), then re-assigns stable S# ids by final fused rank. Deterministic
// given the same inputs — builtAt is derived from them — so the master renders
// and checks reproducibly. The agent writes the report against THESE master ids,
// never the sub-run ids (which all restart at S1 and would collide).
export function runMerge(options: MergeOptions): MergeResult {
  if (!options.runs.length) throw new Error("merge needs at least one --runs dossier");
  // Before anything is read: a master that holds a report is not merged over.
  const stale = options.master ? reportsOverwritten(options.master, options.force, RENUMBERS("merge")) : [];
  const dossiers = options.runs.map((dir) => ({ dir, ...readDossier(dir) }));

  // Per-sub-dossier ranked RawSource lists + a provenance index keyed by identity
  // (so a source surfaced by several sub-questions carries all of them).
  const lists: RawSource[][] = [];
  const provByKey = new Map<string, Provenance[]>();
  for (const d of dossiers) {
    const subQuestion = d.manifest.question;
    const list: RawSource[] = [];
    for (const s of d.sources) {
      const raw = toRawSource(s, heldText(d.dir, s));
      list.push(raw);
      const key = identityKey(raw);
      const prov = provByKey.get(key) ?? [];
      if (!prov.some((pv) => pv.runDir === d.dir && pv.subQuestion === subQuestion)) {
        prov.push({ subQuestion, runDir: d.dir });
      }
      provByKey.set(key, prov);
    }
    lists.push(list);
  }

  // A page one sub-question read stands in for the snippet or the wall that
  // another was left with: the fusion keeps the first copy that has any text.
  const wasRead = (r: RawSource): boolean => r.fullText !== false && !r.wall;
  const read = new Map<string, RawSource>();
  for (const r of lists.flat()) if (wasRead(r) && !read.has(identityKey(r))) read.set(identityKey(r), r);
  const best = (r: RawSource): RawSource => {
    const full = wasRead(r) ? undefined : read.get(identityKey(r));
    return full ? { ...full, score: r.score, meta: { ...r.meta, ...full.meta } } : r;
  };

  // Fuse across the combined pool (RRF over identity), then collapse near-dup
  // content. Both are deterministic and preserve a best-first order, which
  // writeDossier turns into S1..Sn.
  const fused = fuseSources(lists.map((list) => list.map(best)));
  const deduped = dedupeNearDuplicates(fused);
  const merged = deduped.items;
  for (const it of merged) {
    const prov = (provByKey.get(identityKey(it)) ?? []).slice().sort((a, b) => a.runDir.localeCompare(b.runDir) || a.subQuestion.localeCompare(b.subQuestion));
    it.meta = { ...it.meta, provenance: prov };
  }

  const question = options.question ?? dossiers[0]!.manifest.question;
  const modeName: ModeName = options.mode ?? dossiers[0]!.manifest.mode;
  const mode = getMode(modeName);
  // Pin the timestamp to the latest input dossier so the merge is byte-reproducible.
  const builtAt =
    dossiers
      .map((d) => d.manifest.builtAt)
      .sort()
      .at(-1) ?? dossiers[0]!.manifest.builtAt;
  const subQuestions = dossiers.map((d, i) => ({ id: `Q${i + 1}`, question: d.manifest.question }));
  // Stamp the master with the sub-dossiers' ACTUAL depth (the deepest, when
  // they differ) — a standard-tier fan-out merged into a master stays standard.
  // A pre-field input manifest (no depth) falls back to deep, the only tier
  // that existed then.
  const rank = (d: Depth): number => ALL_DEPTHS.indexOf(d);
  const depth: Depth =
    dossiers
      .map((d) => d.manifest.depth)
      .filter((d): d is Depth => d !== undefined)
      .sort((a, b) => rank(a) - rank(b))
      .at(-1) ?? "deep";

  const manifest: Manifest = {
    version: VERSION,
    question,
    mode: modeName,
    depth,
    lang: dossiers[0]!.manifest.lang ?? "en",
    backends: [...new Set(dossiers.flatMap((d) => d.manifest.backends))],
    backendsUsed: [...new Set(dossiers.flatMap((d) => d.manifest.backendsUsed))],
    // An engine that refused one sub-question left a hole in the master too.
    ...refusals("unanswered", dossiers),
    ...refusals("partial", dossiers),
    sourceCount: merged.length,
    maxSources: merged.length,
    builtAt,
    slug: `${modeName}-${slugify(question, RUN_SLUG)}`,
    tiers: ["SUMMARY.md", "REPORT.md"],
    extras: mode.extras,
    notes: [
      `Merged ${dossiers.length} sub-dossier(s) → ${merged.length} source(s) ` + `(${deduped.dropped} near-duplicate(s) collapsed).`,
      // Route D's gate on a deep master; route S's on a standard one, where
      // `--semantic` can only fail closed (no adjudicated VERIFY.json).
      depth === "deep"
        ? "agent: write the report against THIS master dossier's [S#] ids; then verify + check --semantic --require-verify."
        : "agent: write the report against THIS master dossier's [S#] ids; then render + check.",
      ...(stale.length ? [staleReportNote(stale)] : []),
    ],
    timings: {},
    mergedFrom: options.runs.slice(),
    subQuestions,
  };

  const dir = options.master ?? newRunDir(modeName, question);
  const { sources, kept } = writeDossier(dir, merged, manifest, templateFor(manifest));
  return { dir, sources, manifest: { ...manifest, sourceCount: sources.length }, ...(kept ? { kept } : {}) };
}
