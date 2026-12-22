// What a cited claim asserts verbatim — figures, dates, quotations, addresses —
// and whether the text it cites carries it. Shared by `check` (the gate) and
// `verify` (the worklist), so the two never disagree on what a source states.
import { CELL_BREAK, extractNumerals, hasNumeral, normalizeNumeralText, stripInlineCode, TOKEN_RE, trimDecimalZeros } from "./claims.js";
import { sourceTextWithoutPassageLabels } from "./passages.js";
import type { Source } from "./types.js";

const MONTH_NAMES: readonly (readonly string[])[] = [
  ["jan", "january", "janvier", "janv", "januar", "enero"],
  ["feb", "february", "fevrier", "fevr", "februar", "febrero"],
  ["mar", "march", "mars", "marz", "marzo"],
  ["apr", "april", "avril", "avr", "abril"],
  ["may", "mai", "mayo"],
  ["jun", "june", "juin", "juni", "junio"],
  ["jul", "july", "juillet", "juil", "juli", "julio"],
  ["aug", "august", "aout", "agosto"],
  ["sep", "sept", "september", "septembre", "septiembre"],
  ["oct", "october", "octobre", "oktober", "octubre"],
  ["nov", "november", "novembre", "noviembre"],
  ["dec", "december", "decembre", "dezember", "diciembre"],
];
const MONTHS = new Map(MONTH_NAMES.flatMap((names, i) => names.map((n) => [n, i + 1] as const)));
const monthOf = (word: string): number | undefined => MONTHS.get(word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase());

const ISO_DATE = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
// "10–16 February 2028", "16th of February, 2028", "le 1er mars 2027", "16 de febrero de 2028"
const DAY_FIRST =
  /(?<!\d)(?:(\d{1,2})\s*(?:[-–—]|to|and|et|au|bis|und|y|al)\s*)?(\d{1,2})(?:st|nd|rd|th|er|\.)?\s+(?:of\s+|de\s+)?(\p{L}{3,10})\.?(?:,?\s+(?:de\s+)?(\d{4})(?!\d))?/giu;
// "February 16, 2028", "Feb. 10-16, 2028"
const MONTH_FIRST =
  /(?<!\p{L})(\p{L}{3,10})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?!\d)(?:\s*(?:[-–—]|to|and)\s*(\d{1,2})(?:st|nd|rd|th)?(?!\d))?(?:,?\s+(\d{4})(?!\d))?/giu;
const NUMERIC_DATE = /(?<!\d)(\d{1,2})[./](\d{1,2})[./](\d{4})(?!\d)/g;

const key = (y: number, m: number, d: number): string | undefined => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${m}-${d}` : undefined);

/** One source's text, prepared once for every claim that cites it. */
export interface Evidence {
  numerals: string;
  /** Full dates, as y-m-d. */
  dates: Set<string>;
  /** Dates given without a year, as m-d. */
  days: Set<string>;
  /** Letters and digits only: what survives a line break, a hyphenation or a change of quote marks. */
  words: string;
}

const lettersOnly = (s: string): string =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

// The unit that makes the two digits after "€" a count, not cents.
const COUNT_AFTER_PRICE =
  /(?<=\d)€(\d\d)(?=[^\S\n]*(?:%|(?:mois|months?|monate?n?|meses|mesi|jours?|days?|tagen?|tage|días|giorni|semaines?|weeks?|wochen|semanas|settimane|ans|années|years?|jahren?|jahre|años|anni|h|heures?|hours?|stunden|horas|min|minutes?|pièces|stück|go|gb|cm|mm|kg)(?![\p{L}\p{N}])))/giu;

/**
 * Medical journals print a decimal with a middle dot ("0·94") or without its
 * zero (".86"), and set thousands apart with a thin space: the same figures as
 * "0.94", "0.86" and "10 933". A run of dots ("3·5·7") is a product.
 */
const pointDecimals = (s: string): string =>
  s
    .replace(/(?<=\d)[\u2009\u2008\u2007](?=\d{3}(?!\d))/g, "\u202F")
    .replace(/(?<![\d·.,])(\d{1,4})·(\d+)(?![\d·])/g, "$1.$2")
    // "599€24 mois" is a price and a number of months, run together by the page.
    .replace(COUNT_AFTER_PRICE, " € $1")
    // "599€95", as French shops print a price.
    .replace(/(?<=\d)€(\d\d)(?![\d€]|[.,]\d)/g, ".$1 €")
    .replace(/(?<![\p{L}\p{N}.,/_)\]])\.(?=\d+(?![\p{L}\d.]))/gu, "0.");

/** What a source's record says of it: its title and, when known, the year it was published. */
export const recordTitle = (s: Pick<Source, "title" | "meta">): string => {
  const year = s.meta?.year;
  return year && !s.title.includes(String(year)) ? `${s.title} (${year})` : s.title;
};

export function evidenceOf(extract: string, title = ""): Evidence {
  const text = pointDecimals(sourceTextWithoutPassageLabels(extract));
  const dates = new Set<string>();
  const days = new Set<string>();
  const add = (y: string | undefined, m: number | undefined, ds: (string | undefined)[]) => {
    for (const d of ds) {
      if (!m || !d || !key(2000, m, Number(d))) continue;
      if (y) dates.add(key(Number(y), m, Number(d))!);
      else days.add(`${m}-${Number(d)}`);
    }
  };
  for (const m of text.matchAll(ISO_DATE)) add(m[1], Number(m[2]), [m[3]]);
  for (const m of text.matchAll(DAY_FIRST)) add(m[4], monthOf(m[3]!), [m[1], m[2]]);
  for (const m of text.matchAll(MONTH_FIRST)) add(m[4], monthOf(m[1]!), [m[2], m[3]]);
  for (const m of text.matchAll(NUMERIC_DATE)) {
    // 03/04/2027 is the third of April or the fourth of March: accept both readings.
    add(m[3], Number(m[2]), [m[1]]);
    add(m[3], Number(m[1]), [m[2]]);
  }
  return {
    // A report says "a 2025 meta-analysis"; the paper's own text rarely prints its year, its title or record does.
    numerals: trimDecimalZeros(normalizeNumeralText(`${pointDecimals(title)}\n${text}`)),
    dates,
    days,
    // Reference marks ("…efficient.[12]") are the page's furniture, not its words.
    words: lettersOnly(`${title}\n${text}`.replace(/\[\d{1,3}\]/g, "")),
  };
}

/**
 * A claim without the sentences and table cells that only `[M]` backs: "about
 * 515 € [M]" beside a cited price is the writer's own figure, declared as such,
 * and `check` asks for just that when it finds a figure in no source.
 */
const withoutFlagged = (claim: string): string =>
  claim
    .split(CELL_BREAK)
    .map((cell) =>
      sentencesOf(cell)
        .filter((s) => !/\[M\]/.test(s) || /\[S\d+\]/.test(s))
        // "12,02 € [S6], soit 4,1 % [M]": the flag covers what follows the source.
        .map((s) => s.replace(/(\[S\d+\])[^[\]]*\[M\]/g, "$1"))
        .join(" "),
    )
    .join(CELL_BREAK);

/** Said of the day the pages were read, which the dossier records and no page has to print. */
const TODAY = /(?<!\p{L})(?:today|read on|checked on|aujourd['’]hui|à ce jour|lue?s? le|consultée?s? le|relevée?s? le)(?!\p{L})/iu;

/**
 * The figures and full dates of a claim that none of its sources carries.
 *
 * A date is compared as a date. Its parts alone prove nothing: "March 16, 2028"
 * cited to a page that says "February 16, 2028" passed, because 16 and 2028 are
 * both there — and "2028-02-16" cited to that same page was called unattributed
 * over its "02".
 */
export function absentFigures(claim: string, evidence: Evidence[], readOn: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = [];
  const saysToday = TODAY.test(claim);
  const inOne = (y: string, m: number, d: string): boolean =>
    evidence.some((e) => e.dates.has(`${Number(y)}-${m}-${Number(d)}`) || (e.days.has(`${m}-${Number(d)}`) && hasNumeral(e.numerals, y)));
  const judge = (raw: string, y: string | undefined, m: number | undefined, ds: (string | undefined)[]): string => {
    const given = ds.filter((d): d is string => !!d);
    if (!y || !m || given.some((d) => !key(Number(y), m, Number(d)))) return raw;
    if (given.every((d) => inOne(y, m, d) || (saysToday && readOn.has(`${Number(y)}-${m}-${Number(d)}`)))) return " ";
    // The parts are looked up below, and name what is missing. Only when each
    // of them is somewhere in the text is the date itself the news — and only
    // against a source whose dates this reads: another notation is unknown.
    const partsThere = [...given, y].every((n) => n.length < 2 || evidence.some((e) => hasNumeral(e.numerals, n) || hasNumeral(e.numerals, String(Number(n)))));
    if (!partsThere || !evidence.some((e) => e.dates.size)) return raw;
    out.push(raw.trim());
    return " ";
  };
  const rest = pointDecimals(withoutFlagged(stripInlineCode(claim)))
    .replace(ISO_DATE, (raw, y, m, d) => judge(raw, y, Number(m), [d]))
    .replace(DAY_FIRST, (raw, d0, d, word, y) => judge(raw, y, monthOf(word), [d0, d]))
    .replace(MONTH_FIRST, (raw, word, d, d2, y) => judge(raw, y, monthOf(word), [d, d2]));
  // No cap: past the engine's default of eight, a dense claim's figures went unread.
  for (const n of extractNumerals(rest, Number.POSITIVE_INFINITY)) {
    if (!evidence.some((e) => hasNumeral(e.numerals, trimDecimalZeros(n)))) out.push(n);
  }
  return out;
}

const MIN_QUOTE_WORDS = 5;
const QUOTE = /“([^“”]+)”|«([^«»]+)»|„([^„“”]+)[“”]|"([^"]+)"/g;
const wordCount = (s: string): number => (s.match(/[\p{L}\p{N}]+/gu) ?? []).length;

/** Whether `text` carries a quotation: every part between its cuts ("…", "[…]", "[the]"), of three words or more. */
export function carriesQuote(e: Evidence, quote: string): boolean {
  const parts = quote.split(/\[[^\]]*\]|\(\s*(?:…|\.{3})\s*\)|…|\.{3}/).filter((p) => wordCount(p) >= 3);
  return parts.every((p) => e.words.includes(lettersOnly(p)));
}

/**
 * The quotations of a claim that none of its sources carries. Five words or
 * more: below that, quote marks are as often a term or a name as a quotation.
 * A gloss right after a quotation that was found — « … » ("…") — is the
 * reader's translation of it, and is left alone.
 */
export function absentQuotes(claim: string, evidence: Evidence[]): string[] {
  const text = stripInlineCode(claim)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[(?:S\d+|M)\]/g, "");
  // An odd straight quote is an inch mark or a typo: what it pairs with is a guess.
  const straight = (text.match(/"/g) ?? []).length % 2 === 0;
  const out: string[] = [];
  let foundUpTo = -1;
  for (const m of text.matchAll(QUOTE)) {
    const quote = (m[1] ?? m[2] ?? m[3] ?? m[4])!.trim();
    if (m[4] !== undefined && !straight) continue;
    const end = m.index + m[0].length;
    const gloss = foundUpTo >= 0 && !/[\p{L}\p{N}]/u.test(text.slice(foundUpTo, m.index));
    if (gloss || wordCount(quote) < MIN_QUOTE_WORDS) continue;
    if (evidence.some((e) => carriesQuote(e, quote))) foundUpTo = end;
    else out.push(quote);
  }
  return out;
}

/** The web addresses a claim prints, link targets included. */
export function claimUrls(claim: string): string[] {
  return [...new Set([...stripInlineCode(claim).matchAll(/https?:\/\/[^\s<>()[\]"'`|]+/gi)].map((m) => m[0].replace(/[.,;:!?*_]+$/, "")))];
}

export const sentencesOf = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}"“«*_])/u)
    .map((s) => s.trim())
    .filter(Boolean);

/** A timestamp's day, in UTC and on this machine's clock, in the form `Evidence.dates` uses. */
export function daysOf(iso: string | undefined): string[] {
  const at = new Date(iso ?? "");
  if (Number.isNaN(at.getTime())) return [];
  const local = [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  return [...evidenceOf(`${at.toISOString().slice(0, 10)} ${local}`).dates];
}

// The words a sentence may be made of when it only points at the text around it.
// Closed on purpose: a sentence that says anything of the subject needs a word
// that is not here. No negation, no "all", no verb that compares sources.
const LINKING = new Set(
  (
    "a an the this that these those here there is are was were be it they we i you in on of for from to by with and or as at each both " +
    "two three four five six seven eight nine ten first second third next last following below above point points reason reasons table list row rows line lines " +
    "section sections part parts paragraph question questions answer answers order turn detail details summary conclusion conclusions result results " +
    "follow follows come comes see listed given summarised summarized read page pages source sources " +
    "le la les l un une des du de d ce cet cette ces voici ici est sont ont ete il elle ils elles on nous en dans sur pour par avec et ou a au aux chaque " +
    "deux trois quatre cinq sept huit neuf dix premier premiere suivant suivante suivants suivantes ci dessous dessus raison raisons tableau liste ligne lignes " +
    "partie parties paragraphe reponse reponses ordre resume resultat resultats decoule decoulent suit suivent ressort ressortent lu lue lus lues"
  ).split(" "),
);

/**
 * "Three points follow from that table.", "Pages lues le 22 décembre 2026.": a
 * sentence that states nothing of the subject. Judged by its vocabulary alone,
 * plus one date the dossier itself records, the day its pages were read.
 */
export function isLinkingSentence(unit: string, readOn: ReadonlySet<string>): boolean {
  if (/["“”«»`]/.test(unit)) return false;
  const text = [ISO_DATE, DAY_FIRST, MONTH_FIRST].reduce(
    (t, re) => t.replace(re, (raw) => ([...evidenceOf(raw).dates].some((d) => readOn.has(d)) ? " " : raw)),
    unit,
  );
  const words =
    text
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.length > 0 && words.every((w) => LINKING.has(w));
}

/**
 * The sentences that follow a claim's last citation or `[M]`: covered by its paragraph's `[S#]`, backed by nobody in particular.
 * `linked`: the citation is a link on words of the sentence, so the rest of that same sentence is its own, and so
 * is the rest of a table row that links one page only.
 */
export function uncitedTail(claim: string, isClaim: (sentence: string) => boolean, linked = false): string[] {
  const text = stripInlineCode(claim);
  let last = -1;
  for (const m of text.matchAll(new RegExp(TOKEN_RE.source, TOKEN_RE.flags))) if (/^(?:S\d+|M)$/.test(m[1]!.trim())) last = m.index + m[0].length;
  if (last < 0) return [];
  // The first cell of a table row says whose figures the row holds: its source backs the other cells.
  if (/\[S\d+\]/.test(text.slice(0, Math.max(0, text.indexOf(CELL_BREAK))))) return [];
  if (linked && text.includes(CELL_BREAK) && new Set(text.match(/\[(?:S\d+|M)\]/g)).size === 1) return [];
  const after = text.slice(last);
  const goesOn = linked && !/^\s*[.!?]/.test(after) && !/^[\s"“«]*\p{Lu}[\p{Ll}'’]+\s/u.test(after);
  return sentencesOf(after.replace(/^[\s.,;:!?)»”"*_]+/, ""))
    .slice(goesOn ? 1 : 0)
    .filter(isClaim);
}
