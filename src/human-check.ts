// Pages that answered with a human check (a CAPTCHA, "verify you are human"),
// read by the HOST agent's own tools and folded back in.
//
// The engine never solves a check. But the agent driving it often has a reader
// the site does serve — its web fetch tool, or a browser already connected to
// the user's — so gather, ingest and fetch name the few of these pages worth the
// trouble, each with the one `ingest --text` command that takes the text back.
// Each page is offered once: the command that met the check lists it, a later
// one does not, so nothing here can turn into a loop.
//
// How the text was obtained travels with it. Many fetch tools answer with a
// small model's summary of the page: a DIGEST, which can support a claim but
// holds none of the page's words, so `check` refuses a quotation resting on one.

import { challengePage, looksLikeWall, usefulChars } from "./engine.js";
import { readSourceText } from "./dossier.js";
import type { Manifest, ReadAs, Source, SourceMeta } from "./types.js";
import { redactUrl } from "./redact.js";
import { shq } from "./util.js";

// What the engine's notes and wall labels call a check. Not a sign-in wall, nor
// a consent wall, nor a paywall: those are not the reader's to get past.
const CHECK = /\bchallenge\b|\b(?:re|h)?captcha\b|\banti-bot\b|\bbot check\b|\bverify(?:ing)? (?:that )?you(?:'re| are) (?:a )?human\b/i;
/** Above this, a text that names a check is an article about one. */
const CHECK_TEXT_MAX = 1500;

/**
 * The human check a read was stopped by, or undefined.
 *
 * The ONE place that decides it, from the engine's prose. A structured outcome
 * is coming in webindex; when it lands, this function reads it and nothing else
 * changes.
 */
export function humanCheckIn(read: { note?: string; text?: string }): string | undefined {
  const noted = read.note ? CHECK.exec(read.note)?.[0] : undefined;
  if (noted) return noted;
  const text = read.text?.trim();
  if (!text) return undefined;
  return challengePage(text) ?? (text.length <= CHECK_TEXT_MAX ? CHECK.exec(text)?.[0] : undefined);
}

/** True when `note` names `url` itself — not a longer URL it is the start of. */
export function mentions(note: string, url: string): boolean {
  for (let i = note.indexOf(url); i >= 0; i = note.indexOf(url, i + 1)) {
    const next = note.slice(i + url.length, i + url.length + 2);
    if (next === "" || /^[\s`'"),;]/.test(next) || /^\.(?:\s|$)/.test(next)) return true;
  }
  return false;
}

/** The check the run's notes say stopped `url`, or undefined. */
export function notedCheck(url: string, notes: readonly string[] | undefined): string | undefined {
  const kept = redactUrl(url); // as the notes on disk name it
  for (const n of notes ?? []) if (mentions(n, url) || mentions(n, kept)) return humanCheckIn({ note: n }) ?? undefined;
  return undefined;
}

/** The check that keeps a banked source from holding its page, or undefined. */
export function checkBehind(dir: string, s: Source, notes: readonly string[] | undefined): string | undefined {
  if (!s.wall && s.fullText !== false) return undefined;
  const all = (notes ?? []).filter((n) => mentions(n, s.url));
  for (const n of all) {
    const found = humanCheckIn({ note: n });
    if (found) return found;
  }
  if (!s.wall) return undefined;
  try {
    return humanCheckIn({ note: looksLikeWall(readSourceText(dir, s)) });
  } catch {
    return undefined;
  }
}

/** Why a text handed over for a page is not its content, or undefined. */
export function unusableHostText(text: string): string | undefined {
  const check = humanCheckIn({ text });
  if (check) return `it is the human check itself (${check}) — the page stays unread; do not try again`;
  return looksLikeWall(text) ? `it is a ${looksLikeWall(text)}, not the page (${usefulChars(text)} useful characters)` : undefined;
}

/** How a text the host handed over is recorded: a digest unless it was said to be the page's own words. */
export function hostMeta(readAs: ReadAs | undefined): SourceMeta {
  return readAs === "verbatim" ? { textVia: "agent", readAs } : { textVia: "agent", readAs: "digest", relayed: true };
}

/** Where the text of a page came from, said wherever sources are listed. */
export function readAsOf(s: Pick<Source, "meta">): ReadAs | undefined {
  return s.meta?.relayed ? "digest" : s.meta?.readAs;
}

export interface PageToRead {
  /** The source it repairs, or undefined for a page that is not in the dossier. */
  id?: string;
  url: string;
  title?: string;
  check: string;
}

/** A few key pages matter, not every blocked link. */
export const HOST_READ_CAP = 3;

/**
 * The pages worth the host's own reader: stopped by a human check, on topic, at
 * most HOST_READ_CAP — those the agent picked itself first (it read their search
 * result; a backend only matched words), then by rank.
 */
export function pagesToReadYourself(dir: string, sources: Source[], manifest: Pick<Manifest, "notes">): PageToRead[] {
  const picked = (s: Source): number => (s.backend === "host" ? 1 : 0);
  return sources
    .filter((s) => !s.offTopic)
    .flatMap((s) => {
      const check = checkBehind(dir, s, manifest.notes);
      return check ? [{ s, check }] : [];
    })
    .sort((a, b) => picked(b.s) - picked(a.s) || (b.s.score ?? 0) - (a.s.score ?? 0))
    .slice(0, HOST_READ_CAP)
    .map(({ s, check }) => ({ id: s.id, url: s.url, ...(s.title && s.title !== s.url ? { title: s.title } : {}), check }));
}

/** The lines that hand those pages over; empty when there is none. The caller indents them. */
export function hostReadLines(dir: string, pages: PageToRead[], opts: { stdout?: boolean } = {}): string[] {
  if (!pages.length) return [];
  const lines = [`${pages.length} page(s) answered with a human check — read the ones the answer needs yourself, most useful first:`];
  pages.forEach((p, i) => {
    const title = p.title ? `"${p.title.length > 100 ? `${p.title.slice(0, 99)}…` : p.title}"` : undefined;
    lines.push([p.id ?? "not in the dossier", title, p.check, p.url].filter(Boolean).join(" · "));
    if (!opts.stdout) {
      // Paths and addresses are quoted: the line is run as printed.
      const file = `${dir}/host-read-${p.id ?? `new${i + 1}`}.txt`;
      lines.push(`  ultrasearch ingest --run ${shq(dir)} --url ${shq(p.url)} --text ${shq(file)} --as digest`);
    }
  });
  lines.push(
    "→ your own web fetch tool first, then a browser tool already connected to the user's browser. " +
      (opts.stdout
        ? "Cite the page by its address; a fetch tool's summary supports a claim, never a quotation. "
        : "Save the text to that file and run the command; say --as verbatim only for the page's own words (browser page text, raw content), never for a fetch tool's summary. ") +
      "If the check shows there too, stop: never click through it, never retry. Then look for another copy with your web search" +
      (opts.stdout
        ? "."
        : ` (\`ingest --web-results\`, the hit carrying "citeUrl": the page's address), or let the user pass the check: ultrasearch human --run ${shq(dir)}. Otherwise the page stays unread.`),
  );
  return lines;
}
