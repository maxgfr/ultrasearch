import { buildMatcher, capExtract } from "./engine.js";
import type { Manifest } from "./types.js";

const OMISSION_NOTICE = "[Other source text omitted; passages selected for the question. Character positions use UTF-16 offsets in the fetched extract.]";

// Positions and source lengths are engine metadata, not facts stated by the
// source. Keep the stored extract intact for fingerprints and relinking; only
// grounding consumers remove these annotations from the evidence they search.
export function sourceTextWithoutPassageLabels(text: string): string {
  return text
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return !/^\[Source passage: characters \d+-\d+ of \d+\]$/.test(trimmed) && trimmed !== OMISSION_NOTICE;
    })
    .join("\n");
}

/**
 * Where the window opening at `start` ends: 800 characters on, pulled back to
 * the last line break or sentence end in its second half when there is one.
 *
 * Only a boundary past `start + 400` is ever used, so only that stretch is
 * searched. `lastIndexOf(x, end)` over the whole text walks back to the start
 * of the EXTRACT when no boundary exists — on a page with no line break
 * (minified text, one long table) every window then cost the size of
 * everything before it: seconds on a 3 MB extract.
 */
export function windowEnd(text: string, start: number): number {
  const end = Math.min(text.length, start + 800);
  if (end >= text.length) return end;
  const from = start + 401;
  const paragraph = text.slice(from, end + 1).lastIndexOf("\n");
  const sentence = text.slice(from, end + 2).lastIndexOf(". ");
  const boundary = Math.max(paragraph, sentence);
  if (boundary >= 0) return from + boundary + 1;
  // Avoid splitting a UTF-16 surrogate pair at a window boundary.
  return /[\uD800-\uDBFF]/.test(text[end - 1]!) ? end - 1 : end;
}

/** Below this, what is left between two passages is a fragment. */
const MIN_PASSAGE = 120;

interface Passage {
  start: number;
  end: number;
}

const capOf = (depth: Manifest["depth"]): number => (depth === "deep" ? Infinity : depth === "standard" ? 8000 : 4000);

// Rank bounded, contiguous windows of the complete fetched text, clear of the
// ones in `held`. The source slices stay verbatim; offsets refer to the original
// extract, not this digest.
function rankPassages(text: string, question: string, depth: Manifest["depth"], held: Passage[] = []): Passage[] {
  const matcher = buildMatcher(question);
  const candidates: { start: number; end: number; score: number }[] = [];
  for (let start = 0; start < text.length; ) {
    const end = windowEnd(text, start);
    const score = matcher.matchLine(text.slice(start, end)).size;
    if (score) {
      let contextStart = Math.max(0, start - 160);
      let contextEnd = Math.min(text.length, end + 160);
      // Context padding creates new boundaries: preserve complete surrogate
      // pairs here too, or writing the verbatim slice as UTF-8 replaces them.
      if (contextStart > 0 && /[\uDC00-\uDFFF]/.test(text[contextStart]!) && /[\uD800-\uDBFF]/.test(text[contextStart - 1]!)) contextStart--;
      if (contextEnd < text.length && /[\uD800-\uDBFF]/.test(text[contextEnd - 1]!) && /[\uDC00-\uDFFF]/.test(text[contextEnd]!)) contextEnd++;
      candidates.push({ start: contextStart, end: contextEnd, score });
    }
    start = end;
  }
  candidates.sort((a, b) => b.score - a.score || a.start - b.start);
  const selected: Passage[] = [];
  const maxPassages = depth === "summary" ? 3 : 6;
  let remaining = capOf(depth) - 800; // source-position labels and the omission notice
  for (const { score: _, ...candidate } of candidates) {
    if (selected.length >= maxPassages) break;
    // The part of a held neighbour this window shares is dropped, not the window.
    for (const w of held) {
      if (candidate.start >= w.start && candidate.start < w.end) candidate.start = w.end;
      if (candidate.end > w.start && candidate.end <= w.end) candidate.end = w.start;
    }
    if (candidate.end - candidate.start < MIN_PASSAGE) continue;
    if ([...held, ...selected].some((w) => candidate.start < w.end && candidate.end > w.start)) continue;
    const length = candidate.end - candidate.start;
    if (length > remaining) continue;
    selected.push(candidate);
    remaining -= length;
  }
  return selected.sort((a, b) => a.start - b.start);
}

const printPassage = (text: string, w: Passage): string =>
  `[Source passage: characters ${w.start + 1}-${w.end} of ${text.length}]\n${text.slice(w.start, w.end)}`;

export function selectSourcePassages(text: string, question: string, depth: Manifest["depth"]): string {
  if (text.length <= capOf(depth) || !question.trim()) return capExtract(text, depth);
  const selected = rankPassages(text, question, depth);
  if (!selected.length) return capExtract(text, depth);
  return `${selected.map((w) => printPassage(text, w)).join("\n\n")}\n\n${OMISSION_NOTICE}`;
}

const CUT_MARK = /\n\n… \[truncated\]\s*$/;

/** Whether a stored extract holds only part of its page. */
export function isPartialExtract(extract: string): boolean {
  return extract.trimEnd().endsWith(OMISSION_NOTICE) || CUT_MARK.test(extract);
}

/**
 * A partial extract with the passages of `text` that answer another question
 * added after what it holds. Nothing held is removed: the report may already
 * quote it. Undefined when the page has no other passage on that question.
 */
export function addPassages(extract: string, text: string, question: string, depth: Manifest["depth"]): { extract: string; added: number } | undefined {
  const body = extract.trimEnd().endsWith(OMISSION_NOTICE) ? extract.trimEnd().slice(0, -OMISSION_NOTICE.length).trimEnd() : extract.replace(CUT_MARK, "");
  // Positions mean the same text only while the page has not changed.
  const held: Passage[] = [...body.matchAll(/^\[Source passage: characters (\d+)-(\d+) of (\d+)\]$/gm)]
    .filter((m) => Number(m[3]) === text.length)
    .map((m) => ({ start: Number(m[1]) - 1, end: Number(m[2]) }));
  if (!held.length && CUT_MARK.test(extract)) held.push({ start: 0, end: body.trim().length });
  const more = rankPassages(text, question, depth, held).filter((w) => !body.includes(text.slice(w.start, w.end).trim()));
  if (!more.length) return undefined;
  return { extract: `${[body, ...more.map((w) => printPassage(text, w))].join("\n\n")}\n\n${OMISSION_NOTICE}`, added: more.length };
}
