import { readAsOf } from "./human-check.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CheckResult, Manifest, Source, VerifyResult } from "./types.js";
import { DEEP_CAPS } from "./types.js";
import { maskedFile, unitsOfMasked, stripInlineCode, unitSourceTokens, stripHtmlComments, type Unit, TOKEN_RE, SOURCE_RE } from "./claims.js";
import { heldText, missingText, sourceIdentityError, upgradeLegacyManifest, upgradeLegacySources } from "./dossier.js";
import { isApiEndpoint } from "./citable.js";
import { bindToWorklist, pairKey, reduceVerdicts } from "./verify.js";
import { sourceTextWithoutPassageLabels } from "./passages.js";
import { ABSENCE_PAGES, answerForCheck, isAbsenceClaim, isPlainGap, isReportedAbsence, type Reading } from "./answer.js";
import {
  absentFigures,
  absentQuotes,
  carriesQuote,
  claimUrls,
  daysOf,
  type Evidence,
  evidenceOf,
  isLinkingSentence,
  recordTitle,
  sentencesOf,
  uncitedTail,
} from "./grounding.js";
import { canonicalizeUrl, shq } from "./util.js";
import { redactUrl } from "./redact.js";
import { MIN_USEFUL_CHARS, usefulChars, wallPattern } from "./walls.js";
import { hasOpenQuestions } from "./templates.js";

// Tiers + extra docs that may carry citations. REPORT is hard-checked for
// per-claim coverage; SUMMARY/glossary are warn-only (a digest needn't repeat a
// source on every line), but a dangling [S#] in ANY file fails.
const HARD_FILES = ["REPORT.md"];
const SOFT_FILES = ["SUMMARY.md", "glossary.md"];
/** What `--answer` checks: a text, not a file of the dossier. */
const ANSWER = "answer";

const MIN_CLAIM_WORDS = 6;

interface FileAnalysis {
  file: string;
  sourceTokens: string[]; // every [S#] occurrence (with duplicates)
  appendixSourceTokens: string[]; // [S#] inside a Sources/References appendix — dangling-checked only
  modelHints: number; // [M] markers + model-hint blockquote regions
  unknownTokens: string[];
  unsourcedClaims: string[]; // claim units lacking a source and not flagged
  units: Unit[]; // the claim units the accounting above ran on — reused by the numeral pass
}

// Count substantive words in a unit, ignoring citation/hint tokens, markdown
// link URLs, and pure punctuation — so a short heading-ish or link-only line
// isn't treated as a factual claim.
function claimWordCount(unit: string): number {
  const stripped = unit
    .replace(/\[[^\]\n]+\](?!\()/g, " ") // [S#] / [M] / [unknown]
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // markdown link → its text
    .replace(/[#>*`_~|]/g, " ");
  const words = stripped.split(/\s+/).filter((w) => /[\p{L}\p{N}]{2,}/u.test(w));
  return words.length;
}

function hasSourceToken(unit: string): boolean {
  TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN_RE.exec(unit))) if (SOURCE_RE.test(m[1]!.trim())) return true;
  return false;
}

function hasHintMarker(unit: string): boolean {
  TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN_RE.exec(unit))) if (m[1]!.trim() === "M") return true;
  return false;
}

function analyzeFile(file: string, text: string, needsNoSource: (unit: string) => boolean): FileAnalysis {
  // One masking pass for the whole file, shared with `unitsOfFile` (claims.ts):
  // HTML comments are blanked (characters replaced, line breaks preserved) so a
  // citation hidden in `<!-- [S1] -->` cannot ground a claim — the renderer
  // escapes comments to literal text, so they must not count here either.
  const mf = maskedFile(text);
  const { lines, code, regions, appendix } = mf;

  const sourceTokens: string[] = [];
  const appendixSourceTokens: string[] = [];
  const unknownTokens: string[] = [];
  let mMarkers = 0;

  // Tokenize over non-code lines (inline code stripped), excluding model-hint
  // regions from the [M]/source accounting is unnecessary — but a [S#] inside
  // backticks must not count (C1), hence stripInlineCode. A [S#] inside the
  // Sources/References appendix is the rendered listing, not a citation: it is
  // kept ONLY for dangling detection (the gate never relaxes), never for
  // coverage/cited-set accounting.
  for (let i = 0; i < lines.length; i++) {
    if (code[i]) continue;
    const masked = stripInlineCode(lines[i]!);
    TOKEN_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = TOKEN_RE.exec(masked))) {
      const tok = m[1]!.trim();
      if (SOURCE_RE.test(tok)) (appendix[i] ? appendixSourceTokens : sourceTokens).push(tok);
      else if (appendix[i])
        continue; // appendix boilerplate carries no [M]/unknown accounting
      else if (tok === "M") mMarkers++;
      else if (/^model-hint$/i.test(tok))
        continue; // the hint-region label, not a citation
      else unknownTokens.push(tok);
    }
  }

  const unsourcedClaims: string[] = [];
  const flag = (unit: string) => {
    if (claimWordCount(unit) < MIN_CLAIM_WORDS) return false;
    if (hasSourceToken(unit) || hasHintMarker(unit) || needsNoSource(unit)) return false;
    unsourcedClaims.push(unit.trim().slice(0, 120));
    return true;
  };

  // The units the numeral pass will re-read from `FileAnalysis.units` — parsed
  // once per file, not once per pass.
  const units = unitsOfMasked(mf);
  for (const u of units) {
    if (u.kind === "text") {
      flag(u.text);
    } else {
      // Each item is a claim unit; if none of them tripped (e.g. a claim
      // fragmented across sub-threshold bullets), check the joined group (C4).
      let any = false;
      for (const it of u.items) any = flag(it) || any;
      if (!any) {
        const joined = u.items.join(" ");
        const grouped = u.items.join("\n");
        if (claimWordCount(joined) >= MIN_CLAIM_WORDS && !hasSourceToken(grouped) && !hasHintMarker(grouped) && !u.items.every(needsNoSource)) {
          unsourcedClaims.push(joined.trim().slice(0, 120));
        }
      }
    }
  }

  return { file, sourceTokens, appendixSourceTokens, modelHints: mMarkers + regions, unknownTokens, unsourcedClaims, units };
}

// Fold the semantic-verification record (VERIFY.json) into a check result when
// `--semantic` is requested. Strictly additive: it can only ADD failures on top
// of the mechanical gate, never relax it. Two integrity rules:
//   1. FAIL-CLOSED — a missing/unreadable/empty VERIFY.json is an error, not a
//      warning: a green `--semantic` exit must always mean the gate engaged.
//      The escape hatch is simply not passing `--semantic`.
//   2. NEVER TRUST THE STORED SUMMARY — the gate verdict is re-reduced from
//      `verdicts[]` at check time, so a hand-edited or stale `ok` flag cannot
//      flip the outcome (in either direction).
// `requireVerify` keeps its extra meaning for the deep exit gate (also fails on
// an unadjudicated record); its messages name the flag that tripped.
function applySemantic(dir: string, result: CheckResult, requireVerify: boolean): void {
  const flag = requireVerify ? "--require-verify" : "--semantic";
  const p = join(dir, "VERIFY.json");
  if (!existsSync(p)) {
    result.ok = false;
    result.errors.push(`${flag}: no VERIFY.json — run \`verify\` then \`verify --apply <verdicts.json>\` before the semantic gate.`);
    return;
  }
  let stored: VerifyResult;
  try {
    stored = JSON.parse(readFileSync(p, "utf8")) as VerifyResult;
  } catch (e) {
    result.ok = false;
    result.errors.push(`${flag}: VERIFY.json is unreadable (${(e as Error).message}) — re-run \`verify --apply <verdicts.json>\`.`);
    return;
  }
  const verdicts = Array.isArray(stored.verdicts) ? stored.verdicts : [];
  const binding = bindToWorklist(dir, verdicts, { strict: true });
  const reduced = reduceVerdicts(verdicts, binding.expected);
  result.semantic = { ...reduced, verdicts };
  // A record with nothing actually adjudicated hasn't verified anything — a
  // bare summary (no verdicts[]) or all-null verdicts must not quietly pass.
  if (!reduced.adjudicated) {
    result.ok = false;
    result.errors.push(`${flag}: VERIFY.json has 0 adjudicated claim(s) — fill the verdicts and \`verify --apply\` before the gate.`);
    return;
  }
  if (stored.ok !== reduced.ok) {
    result.warnings.push("VERIFY.json's stored gate disagrees with its verdicts[] — re-reduced from the verdicts at check time.");
  }
  if (!reduced.ok) {
    result.ok = false;
    result.errors.push(`Semantic verification failed: ${reduced.failures.length} claim(s) refuted or unsupported by their cited source (see VERIFY.json).`);
  }
  // BINDING, under either flag: a verdict given on other words says nothing about
  // the report as it stands, whatever it concluded.
  if (!binding.derivable) {
    result.ok = false;
    result.errors.push(
      `${flag}: the claims of REPORT.md could not be paired with their sources again (${binding.why}), so no verdict can be ` +
        `tied to the text it judged. Repair that, then re-run \`verify\` + \`verify --apply\`.`,
    );
  }
  const current = new Set(binding.expected.map(pairKey));
  const gone = binding.derivable ? verdicts.filter((v) => v.fingerprint && !current.has(pairKey(v))).map(pairKey) : [];
  const stale = [...binding.stale, ...gone];
  if (stale.length) {
    result.ok = false;
    result.errors.push(
      `${flag}: ${stale.length} adjudicated pair(s) no longer match the text they judged ` +
        `(${stale.slice(0, 6).join(", ")}${stale.length > 6 ? ", …" : ""}) — REPORT.md and/or the cited ` +
        `extract changed since \`verify\` generated the worklist. Re-run \`verify\`, re-adjudicate, then \`verify --apply\`.`,
    );
  }
  // Deep exit-gate COVERAGE (requireVerify only): `reduceVerdicts` sees ONLY the
  // pairs present in verdicts[], so a wholly-dropped verdict row — e.g. an agent
  // deleting the refuted claims before `verify --apply` — is invisible to the
  // fold and would let the gate pass on an unverified claim. Re-derive REPORT's
  // claim↔source pairs (same deterministic derivation `verify --run` used) and
  // fail closed on any pair without an adjudicated verdict. This also catches a
  // REPORT edited after verification (claim ids shift ⇒ re-verify).
  //
  // The binding above answers the other half: coverage is "is every pair
  // judged?", never "is the judgement still about THIS text?". Re-deriving the
  // worklist re-stamps each pair's content fingerprint (claim + full extract),
  // so a claim rewritten — or an extract swapped — after `verify --apply` leaves
  // the (claimId, sourceId) keys intact but the fingerprints apart. `strict`: a
  // verdict must ALREADY carry its fingerprint, so re-running `check` cannot
  // launder a stale ledger into a fresh one.
  if (requireVerify) {
    if (binding.unbound.length) {
      result.ok = false;
      result.errors.push(
        `${flag}: ${binding.unbound.length} verdict(s) in VERIFY.json are not bound to any adjudicated content ` +
          `(${binding.unbound.slice(0, 6).join(", ")}${binding.unbound.length > 6 ? ", …" : ""}) — the record predates or ` +
          `bypasses content binding. Re-run \`verify\` and \`verify --apply <verdicts.json>\` to bind each verdict to the ` +
          `claim + extract it judged.`,
      );
    }
    const expected = binding.derivable ? binding.expected : [];
    const adjudicatedKeys = new Set(verdicts.filter((v) => !!v.verdict).map((v) => `${v.claimId}\u0000${v.sourceId}`));
    const uncovered = expected.filter((p) => !adjudicatedKeys.has(`${p.claimId}\u0000${p.sourceId}`));
    if (uncovered.length) {
      result.ok = false;
      const claims = [...new Set(uncovered.map((p) => p.claimId))];
      result.errors.push(
        `${flag}: ${uncovered.length} claim↔source pair(s) in REPORT have no verdict in VERIFY.json ` +
          `(${claims.slice(0, 6).join(", ")}${claims.length > 6 ? ", …" : ""}) — re-run \`verify\` + \`verify --apply\` so ` +
          `every cited claim is adjudicated (the exit gate must not pass on dropped verdicts).` +
          // The likeliest cause on a long report: `verify` stopped at its cap.
          (expected.length > DEEP_CAPS.maxVerify
            ? ` REPORT has ${expected.length} pair(s) and \`verify\` emits ${DEEP_CAPS.maxVerify} by default — ` +
              `re-run it with \`--max-verify ${expected.length}\`.`
            : ""),
      );
    }
  }
  if (reduced.unadjudicated?.length) {
    result.warnings.push(`${reduced.unadjudicated.length} claim(s) not fully adjudicated by verify.`);
  }
  if (reduced.contradictions?.length) {
    result.warnings.push(
      `${reduced.contradictions.length} claim(s) have contradicting cited sources: ` +
        `${reduced.contradictions.map((c) => c.claimId).join(", ")} (see VERIFY.json).`,
    );
  }
}

// Validate that the report tiers are grounded in the dossier's sources. Fails
// on a dangling [S#], on an unmarked unsourced claim in REPORT, or when no
// source is cited at all. Flagged model-hints are tolerated; uncited sources
// and unknown tokens only warn. With `opts.semantic`, ALSO folds in the
// VERIFY.json verdicts (fails on a refuted/unsupported claim) — additive: plain
// `check` (no opts) is byte-for-byte unchanged.
function readManifestSafe(dir: string): Manifest | undefined {
  try {
    return upgradeLegacyManifest(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest);
  } catch {
    return undefined;
  }
}

const ABSENCE_HINT =
  ` "I did not find any evidence …" tells the reader there is none, which needs a page that says so. Speak of your own reading instead: ` +
  `"… in the 5 pages I read" passes when the dossier holds that many read in full, ${ABSENCE_PAGES} at least, and no search engine refused the run.`;

/** Why `--answer` is not combined with the semantic gate, and the two commands that do the job. */
export function answerHasNoVerdicts(dir: string): string {
  const run = shq(dir);
  return (
    `the verdicts of \`verify\` were given on REPORT.md, not on this answer: --semantic and --require-verify cannot vouch for --answer. ` +
    `Run them apart: \`ultrasearch check --run ${run} --semantic --require-verify\` for the report, then \`ultrasearch check --run ${run} --answer <file|->\` for the answer.`
  );
}

export function runCheck(
  dir: string,
  opts: {
    semantic?: boolean;
    requireVerify?: boolean;
    minSources?: number;
    strictNumerals?: boolean;
    failOnWall?: boolean;
    /** The answer to check instead of the report files: its links to held pages are its citations. */
    answer?: string;
  } = {},
): CheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const sourcesPath = join(dir, "sources.json");
  if (!existsSync(sourcesPath)) {
    return blank(false, [`No sources.json in ${dir} — run \`ultrasearch gather\` first.`]);
  }
  let sources: Source[];
  try {
    sources = upgradeLegacySources(JSON.parse(readFileSync(sourcesPath, "utf8")) as Source[]);
  } catch (e) {
    return blank(false, [`sources.json is unreadable: ${(e as Error).message}`]);
  }
  const identityError = sourceIdentityError(sources);
  if (identityError) return blank(false, [`sources.json in ${dir} ${identityError} — re-run \`ultrasearch gather\`.`]);
  const ids = new Set(sources.map((s) => s.id));

  const answering = opts.answer !== undefined;
  if (answering && (opts.semantic || opts.requireVerify)) return blank(false, [answerHasNoVerdicts(dir)]);
  const present = answering ? [ANSWER] : [...HARD_FILES, ...SOFT_FILES].filter((f) => existsSync(join(dir, f)));
  const isHard = (f: string): boolean => f === ANSWER || HARD_FILES.includes(f);
  if (!present.some(isHard)) {
    return blank(false, [`No REPORT.md in ${dir} — write the report tier, then re-run check.`]);
  }

  const manifest = readManifestSafe(dir);
  // What stands behind "I did not find any evidence … in the pages I read".
  const reading: Reading = {
    pages: answering ? sources.filter((s) => !s.wall && !s.offTopic && s.fullText !== false && heldText(dir, s)).length : 0,
    complete: !!manifest && !manifest.unanswered?.length && !manifest.partial?.length && !manifest.recallFloor,
  };
  const readOn = new Set(sources.flatMap((s) => daysOf(s.fetchedAt)));
  const needsNoSource = (unit: string): boolean =>
    isLinkingSentence(unit, readOn) ||
    (answering && sentencesOf(unit).every((s) => isPlainGap(s) || isReportedAbsence(s, reading) || isLinkingSentence(s, readOn)));
  const analyses = answering
    ? [analyzeFile(ANSWER, answerForCheck(opts.answer!, sources), needsNoSource)]
    : present.map((f) => analyzeFile(f, readFileSync(join(dir, f), "utf8"), needsNoSource));

  const danglingSet = new Set<string>();
  const citedIds = new Set<string>();
  let sourceCitations = 0;
  let modelHints = 0;
  const unknown = new Set<string>();
  const unmarkedUnsourced: { file: string; text: string }[] = [];

  for (const a of analyses) {
    modelHints += a.modelHints;
    for (const tok of a.sourceTokens) {
      if (ids.has(tok)) {
        sourceCitations++;
        citedIds.add(tok);
      } else {
        danglingSet.add(tok);
      }
    }
    for (const tok of a.appendixSourceTokens) {
      if (!ids.has(tok)) danglingSet.add(tok);
    }
    for (const u of a.unknownTokens) unknown.add(u);
    if (isHard(a.file)) {
      for (const c of a.unsourcedClaims) unmarkedUnsourced.push({ file: a.file, text: c });
    }
  }

  const dangling = [...danglingSet];
  const uncitedSources = sources.map((s) => s.id).filter((id) => !citedIds.has(id));

  if (sourceCitations === 0) {
    errors.push(
      answering
        ? "No source cited — link each fact to the page it comes from, one this dossier holds."
        : "No source citations found — a grounded report must cite sources like [S1].",
    );
  }
  if (dangling.length) {
    errors.push(`Dangling citation(s) not in sources.json: ${dangling.join(", ")}`);
  }
  if (unmarkedUnsourced.length) {
    const absent = unmarkedUnsourced.some((u) => sentencesOf(u.text).some(isAbsenceClaim));
    errors.push(
      answering
        ? `${unmarkedUnsourced.length} paragraph(s) or list item(s) with no link to a page of this dossier. ` +
            `Link the page (on the line that introduces a list, it covers the list), say "(unverified)" or "(my calculation)" after it, or cut it. "I could not …" in one short clause needs none.${absent ? ABSENCE_HINT : ""}`
        : `${unmarkedUnsourced.length} unsourced claim(s) in REPORT with no [S#] and no model-hint flag. ` + `Cite a source or flag as [M] / > [model-hint].`,
    );
  }
  if (unknown.size) {
    warnings.push(`${unknown.size} bracketed non-citation token(s) ignored: ${[...unknown].slice(0, 5).join(", ")}.`);
  }
  if (uncitedSources.length && !answering) {
    warnings.push(`${uncitedSources.length} source(s) were never cited (informational).`);
  }

  // Source hygiene, on the CITED sources only — an uncited dud costs the report
  // nothing. Three failure modes the citation graph alone cannot see:
  //   • the extract is a WALL (consent, cookie, anti-bot, JS shell), so the claim
  //     rests on boilerplate ("Cookies must be enabled…") rather than on the
  //     document. That is an ERROR: every [S#] resolves, and the report is still
  //     grounded in nothing — the green check this gate exists to prevent. Read
  //     from the source's `wall` flag, and re-detected from the extract's wording
  //     for a dossier gathered before the flag existed;
  //   • the source holds only a snippet (the page fetch failed) or a near-empty
  //     extract — a warning, an error under `--fail-on-wall`: a snippet can carry
  //     a claim, but nobody can check the claim against the page;
  //   • the URL is a machine endpoint, so a reader who clicks the citation gets
  //     JSON/XML instead of the page — the tell that a rescue path leaked its
  //     fetch URL into the citation. A warning: the text is still the document's.
  //
  // One read per cited extract, shared by the wall scan below and the numeral
  // pass further down — both want the same files, and an 80-source dossier
  // shouldn't pay for them twice. `null` is UNKNOWN, which is what a missing OR
  // unreadable extract means to BOTH consumers: the wall scan won't call it a
  // wall, the numeral pass won't call a figure unattributed. A CITED one is an
  // error of its own (`missingCited`), so what they skip never passes. Lazy and
  // keyed by id: an uncited source is never opened.
  // Map-from-entries: nothing enforces id uniqueness in a hand-edited
  // sources.json, and a duplicate id resolves here to the LAST entry carrying it.
  const bySourceId = new Map(sources.map((s) => [s.id, s] as const));
  const textCache = new Map<string, string | null>();
  const textOf = (id: string): string | null => {
    let t = textCache.get(id);
    if (t === undefined) {
      const s = bySourceId.get(id);
      t = (s && heldText(dir, s)) ?? null;
      textCache.set(id, t);
    }
    return t;
  };

  const walledCited: { id: string; wall: string }[] = [];
  const snippetCited: { id: string; why: string }[] = [];
  const missingCited: Source[] = [];
  const apiCited: string[] = [];
  for (const s of sources) {
    if (!citedIds.has(s.id)) continue;
    if (isApiEndpoint(s.url)) apiCited.push(s.id);
    const text = textOf(s.id);
    const worded = text === null ? undefined : wallPattern(text);
    if (s.wall || worded) {
      walledCited.push({ id: s.id, wall: worded ?? "consent/anti-bot wall" });
      continue;
    }
    if (text === null) {
      missingCited.push(s);
      continue;
    }
    if (s.fullText === false) {
      snippetCited.push({ id: s.id, why: "snippet only — the page fetch failed" });
      continue;
    }
    const n = usefulChars(sourceTextWithoutPassageLabels(text));
    if (n < MIN_USEFUL_CHARS) snippetCited.push({ id: s.id, why: `near-empty extract (${n} useful characters)` });
  }
  if (walledCited.length) {
    errors.push(
      `${walledCited.length} cited source(s) are a wall, not content: ${walledCited
        .slice(0, 5)
        .map((w) => `${w.id} (${w.wall})`)
        .join(", ")}${walledCited.length > 5 ? ", …" : ""}. ` +
        `A claim resting on one rests on nothing — re-\`fetch --url\` the page (or its text endpoint), cite another source, or \`drop --where wall\`.`,
    );
  }
  if (missingCited.length) errors.push(missingText(dir, missingCited));
  if (snippetCited.length) {
    const msg =
      `${snippetCited.length} cited source(s) hold no readable page: ${snippetCited
        .slice(0, 5)
        .map((w) => `${w.id} (${w.why})`)
        .join(", ")}${snippetCited.length > 5 ? ", …" : ""}. ` +
      `Nobody can check a claim against them — re-\`fetch --url\` the page or cite a source that carries the text.`;
    if (opts.failOnWall) errors.push(`--fail-on-wall: ${msg}`);
    else warnings.push(msg);
  }
  // A page another reader got past a wall, its text retold by a model (issue
  // #79): citable, but a paraphrase or an invented figure would pass every gate
  // above. Said once, so the writer confirms what rests on them.
  const relayedCited = sources.filter((s) => citedIds.has(s.id) && s.meta?.relayed).map((s) => s.id);
  if (relayedCited.length) {
    warnings.push(
      `${relayedCited.length} cited source(s) hold text relayed by a model, not fetched: ${relayedCited.slice(0, 5).join(", ")}${relayedCited.length > 5 ? ", …" : ""}. ` +
        `Confirm each claim resting on them against another source, or say in the report that it rests on a relayed read.`,
    );
  }
  if (apiCited.length) {
    warnings.push(
      `${apiCited.length} cited source(s) point at an API endpoint, not a page a reader can open: ${apiCited.slice(0, 5).join(", ")}. ` +
        `Re-\`fetch --url\` them — the endpoint is where the text lives, the landing page is what gets cited.`,
    );
  }

  // Numeral grounding (advisory; `--strict-numerals` fails): a specific figure
  // asserted by a cited claim should appear in at least ONE of its cited
  // extracts — the "correct number, wrong source" class that mechanical
  // citation-presence can't see. Containment is tested on normalized text
  // (group separators stripped). An unreadable extract means UNKNOWN here, not
  // absent: it already failed the check above. Extracts come from the shared `textOf`
  // cache (read at most once each, above) and are normalized at most once each
  // here, and the claim units are the ones `analyzeFile` already parsed — so an
  // 80-source dossier stays cheap and REPORT is never parsed twice.
  const numeralIssues: NonNullable<CheckResult["numeralIssues"]> = [];
  const quoteIssues: NonNullable<CheckResult["quoteIssues"]> = [];
  const foreignUrls = new Set<string>();
  const tails: string[] = [];
  const evidence = new Map<string, Evidence | null>();
  const evidenceFor = (id: string): Evidence | null => {
    let e = evidence.get(id);
    if (e === undefined) {
      const raw = textOf(id);
      const source = bySourceId.get(id);
      e = raw === null ? null : evidenceOf(raw, source && recordTitle(source));
      evidence.set(id, e);
    }
    return e;
  };
  // An address is known when a source lives there or some extract prints it.
  const known = new Set(sources.flatMap((s) => [s.url, s.canonicalUrl, s.meta?.textVia].filter((u) => typeof u === "string").map(canonicalizeUrl)));
  const knownUrl = (url: string): boolean => {
    if (known.has(canonicalizeUrl(redactUrl(url)))) return true;
    if (!sources.some((s) => textOf(s.id)?.includes(url))) return false;
    known.add(canonicalizeUrl(redactUrl(url)));
    return true;
  };
  // A digest holds a model's words, not the page's: it carries no quotation.
  const isDigest = (id: string): boolean => readAsOf(bySourceId.get(id) ?? {}) === "digest";
  for (const a of analyses) {
    if (!isHard(a.file)) {
      // The other tiers are checked leniently, but the reader opens SUMMARY
      // first: quotation marks resting on a digest are refused there too.
      for (const u of a.units) {
        for (const claim of u.kind === "text" ? [u.text] : u.items) {
          const cited = unitSourceTokens(claim).filter((id) => ids.has(id));
          if (u.noNumerals || !cited.some(isDigest)) continue;
          const pages = cited.filter((id) => !isDigest(id)).map(evidenceFor);
          if (pages.includes(null)) continue; // an unreadable extract is unknown, not absent
          for (const quote of absentQuotes(claim, pages as Evidence[]))
            quoteIssues.push({ file: a.file, claim: claim.trim().slice(0, 120), sourceIds: cited, quote: quote.slice(0, 200), digest: true });
        }
      }
      continue;
    }
    for (const u of a.units) {
      for (const claim of u.kind === "text" ? [u.text] : u.items) {
        const cited = unitSourceTokens(claim).filter((id) => ids.has(id));
        if (!cited.length) continue;
        // A flight report links prefilled searches, which no source has to print.
        if (manifest?.mode !== "flights") for (const url of claimUrls(claim)) if (!knownUrl(url)) foreignUrls.add(url);
        tails.push(...uncitedTail(claim, (s) => claimWordCount(s) >= MIN_CLAIM_WORDS, answering));
        // `<!-- ultrasearch:no-numerals -->` exempts the block after it: its
        // figures are labels (a reference table's numbers), and its quotations
        // are the checked document's own words, not claims.
        if (u.noNumerals) continue;
        const texts = cited.map(evidenceFor).filter((t): t is Evidence => t !== null);
        if (!texts.length) continue;
        const at = { file: a.file, claim: claim.trim().slice(0, 120), sourceIds: cited };
        for (const numeral of absentFigures(claim, texts, readOn)) numeralIssues.push({ ...at, numeral });
        const pages = cited.filter((id) => !isDigest(id)).map(evidenceFor);
        for (const quote of absentQuotes(
          claim,
          pages.filter((t): t is Evidence => t !== null),
        )) {
          // Only digests are left to carry it, unless a cited page could not be read (unknown, not absent).
          const digest = cited.some(isDigest) && !pages.includes(null);
          if (!digest && !absentQuotes(claim, texts).includes(quote)) continue;
          const foundIn = sources
            .filter((s) => {
              const e = cited.includes(s.id) || isDigest(s.id) ? null : evidenceFor(s.id);
              return e !== null && carriesQuote(e, quote);
            })
            .map((s) => s.id);
          quoteIssues.push({ ...at, quote: quote.slice(0, 200), ...(foundIn.length ? { foundIn } : {}), ...(digest ? { digest: true } : {}) });
        }
      }
    }
  }
  if (numeralIssues.length) {
    const eg = numeralIssues[0]!;
    const msg =
      `${numeralIssues.length} numeral(s) in cited claim(s) not found in any cited source extract ` +
      `(e.g. "${eg.numeral}" cited to ${eg.sourceIds.join(", ")}). ` +
      `Verify the attribution, \`fetch --url\` the page that carries the figure, or flag it [M].`;
    if (opts.strictNumerals) errors.push(`--strict-numerals: ${msg}`);
    else warnings.push(msg);
  }
  // A figure can be rounded or derived, so it warns. Quote marks claim the words
  // themselves: a quotation its source does not carry was invented, reworded, or
  // belongs to someone else. A verification report quotes the document it
  // checks, which is not a source, so there it warns.
  if (quoteIssues.length) {
    const eg = quoteIssues[0]!;
    const msg =
      `${quoteIssues.length} quotation(s) not found in the source(s) cited for them ` +
      `(e.g. "${eg.quote.slice(0, 80)}" cited to ${eg.sourceIds.join(", ")}${eg.foundIn ? `, but it is in ${eg.foundIn.join(", ")}` : ""}). ` +
      (quoteIssues.some((q) => q.digest)
        ? `${[...new Set(quoteIssues.filter((q) => q.digest).flatMap((q) => q.sourceIds.filter(isDigest)))].join(", ")} was read as a digest, a model's summary of the page: ` +
          `it supports a claim, never a quotation. Paraphrase without quote marks, or ingest the page's own words (\`ingest --text … --as verbatim\`). `
        : "") +
      `Copy the words from the extract, cite the source that carries them, or paraphrase without quote marks.`;
    if (manifest?.template === "verification") warnings.push(msg);
    else errors.push(msg);
  }
  if (foreignUrls.size) {
    warnings.push(
      `${foreignUrls.size} address(es) in cited claim(s) that no source has or prints: ${[...foreignUrls].slice(0, 5).join(", ")}. ` +
        `Open each one before presenting it, or \`fetch --url\` it into the dossier.`,
    );
  }
  if (tails.length) {
    warnings.push(
      `${tails.length} sentence(s) come after the last citation of their paragraph (e.g. "${tails[0]!.slice(0, 80)}"): ` +
        `one [S#] passes the whole paragraph, so nothing says who backs them. Cite each, or flag it [M].`,
    );
  }

  // Recall: a thin dossier (flagged by `gather`) warns; `--min-sources N` makes
  // a hard floor that fails the gate, so a high-stakes run can require coverage.
  if (manifest?.recallFloor && !answering) {
    warnings.push(
      `Thin dossier: ${manifest.recallFloor.count} source(s) retrieved (recall floor ${manifest.recallFloor.floor}) — ` +
        `run another web search round and fold it in with \`ingest --run <dir> --web-results <f.json>\` before relying on it.`,
    );
  }
  if (manifest?.coverage?.under.length && !answering) {
    warnings.push(
      `Under-covered question term(s): ${manifest.coverage.under.slice(0, 6).join(", ")} — ` +
        `the dossier may not support claims about them; enrich with \`fetch --url\` or say so under "Open questions".`,
    );
  }
  // The one structural expectation. Templates are guidance — a report may
  // rename, merge or drop their headings — but every one of them closes on what
  // the sources leave open, and a report without that section reads as more
  // certain than its evidence.
  if (!answering && !hasOpenQuestions(stripHtmlComments(readFileSync(join(dir, "REPORT.md"), "utf8")))) {
    warnings.push(`REPORT.md has no "Open questions" section — section titles are free, but say what the sources leave open.`);
  }
  if (opts.minSources !== undefined && sources.length < opts.minSources) {
    errors.push(
      `Only ${sources.length} source(s) in the dossier (--min-sources ${opts.minSources}). ` +
        `Enrich with \`fetch --url\` or broaden the gather before relying on this report.`,
    );
  }

  const result: CheckResult = {
    ok: errors.length === 0,
    ...(numeralIssues.length ? { numeralIssues } : {}),
    ...(quoteIssues.length ? { quoteIssues } : {}),
    ...(walledCited.length ? { walledCited } : {}),
    ...(snippetCited.length ? { snippetCited } : {}),
    ...(missingCited.length ? { missingCited: missingCited.map((s) => s.id) } : {}),
    filesChecked: present,
    sourceCitations,
    modelHints,
    dangling,
    unmarkedUnsourced,
    uncitedSources,
    unknownTokens: [...unknown],
    errors,
    warnings,
  };
  if (opts.semantic || opts.requireVerify) applySemantic(dir, result, opts.requireVerify === true);
  return result;
}

function blank(ok: boolean, errors: string[]): CheckResult {
  return {
    ok,
    filesChecked: [],
    sourceCitations: 0,
    modelHints: 0,
    dangling: [],
    unmarkedUnsourced: [],
    uncitedSources: [],
    unknownTokens: [],
    errors,
    warnings: [],
  };
}

export function formatCheckReport(r: CheckResult, dir: string): string {
  const lines: string[] = [];
  lines.push(`ultrasearch check: ${dir}`);
  lines.push(`  files: ${r.filesChecked.join(", ") || "none"}`);
  lines.push(`  citations: ${r.sourceCitations} · model-hints: ${r.modelHints} · dangling: ${r.dangling.length} · unsourced: ${r.unmarkedUnsourced.length}`);
  for (const u of r.unmarkedUnsourced.slice(0, 8)) lines.push(`  ✗ [${u.file}] unsourced: "${u.text}…"`);
  for (const w of (r.walledCited ?? []).slice(0, 8)) lines.push(`  ✗ ${w.id} is a ${w.wall}, not content`);
  for (const n of (r.numeralIssues ?? []).slice(0, 5))
    lines.push(`  ⚠ [${n.file}] numeral "${n.numeral}" not in ${n.sourceIds.join("/")}: "${n.claim.slice(0, 80)}…"`);
  for (const q of (r.quoteIssues ?? []).slice(0, 5))
    lines.push(`  ✗ [${q.file}] quotation not in ${q.sourceIds.join("/")}${q.foundIn ? ` (it is in ${q.foundIn.join("/")})` : ""}: "${q.quote.slice(0, 80)}"`);
  if (r.semantic) {
    const s = r.semantic;
    lines.push(`  semantic: supported ${s.supported} · partial ${s.partial} · refuted ${s.refuted} · unsupported ${s.unsupported}`);
    for (const f of s.failures.slice(0, 8)) lines.push(`  ✗ semantic ${f.claimId} (${f.sourceId}): ${f.verdict}`);
  }
  for (const e of r.errors) lines.push(`  ✗ ${e}`);
  for (const w of r.warnings) lines.push(`  ⚠ ${w}`);
  const figures = r.numeralIssues?.length ?? 0;
  const what = r.filesChecked.includes(ANSWER) ? "answer" : "report";
  if (!r.ok) lines.push(`  ✗ ${what} is NOT grounded`);
  else if (figures) lines.push(`  ⚠ every claim cites a source, but ${figures} figure(s) or date(s) above are in none of them — settle each before presenting`);
  else lines.push(`  ✓ ${what} is grounded — every claim cites a source or is a flagged hint`);
  return lines.join("\n");
}
